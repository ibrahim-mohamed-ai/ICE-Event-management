import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  GenderSeatingConfig,
  generateVenueSeats,
  isSeatPermittedForGender,
  orderSeats,
  VenueLayoutData,
  VenuePhysicalSeat,
} from "./venue-seating.helper";

@Injectable()
export class SeatAllocationService {
  private readonly logger = new Logger(SeatAllocationService.name);

  /**
   * Allocate next available seat atomically within an active database transaction.
   *
   * @param tx Prisma transaction client
   * @param eventId Target event ID
   * @param ticketId Ticket ID to associate with the reserved seat
   * @param participantGender "Male" | "Female" | null
   */
  async allocateSeatInTx(
    tx: Prisma.TransactionClient,
    eventId: string,
    ticketId: string,
    participantGender?: string | null,
  ): Promise<{ seatNumber: string; partitionId: string; rowNumber: number; seatIndex: number } | null> {
    const event = await tx.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        seatingMode: true,
        seatOrderingMode: true,
        venueSnapshot: true,
        genderSeatingConfig: true,
      },
    });

    if (!event || event.seatingMode === "NONE" || !event.venueSnapshot) {
      // Event does not use assigned seating
      return null;
    }

    const snapshot = event.venueSnapshot as any;
    // New event snapshots wrap venue metadata and layoutData; normalize older
    // events whose snapshot was stored as the layout object itself.
    const layout = (snapshot?.layoutData && typeof snapshot.layoutData === "object"
      ? snapshot.layoutData
      : snapshot) as VenueLayoutData;
    if (!layout) {
      throw new BadRequestException("Event seating snapshot is corrupted or missing layout data.");
    }

    // 1. Generate all physical seats in this venue
    const allPhysicalSeats = generateVenueSeats(layout);
    if (allPhysicalSeats.length === 0) {
      throw new BadRequestException("Venue layout defines 0 seats.");
    }

    const partitionNumbers = (layout.partitions || []).map((p) => p.partitionNumber);
    if (partitionNumbers.length === 0) {
      for (let i = 1; i <= layout.partitionCount; i++) partitionNumbers.push(i);
    }

    // 2. Filter by gender if GENDER_SEPARATED
    let eligibleSeats = allPhysicalSeats;
    const normalizedGender = String(participantGender || "").trim().toUpperCase();
    const gender = normalizedGender === "FEMALE" ? "Female" : normalizedGender === "MALE" ? "Male" : null;

    if (event.seatingMode === "GENDER_SEPARATED") {
      if (!gender) {
        throw new BadRequestException(
          "Participant gender (Male or Female) is required for events with gender-separated seating.",
        );
      }
      const genderConfig = event.genderSeatingConfig as GenderSeatingConfig | null;
      eligibleSeats = allPhysicalSeats.filter((s) => isSeatPermittedForGender(s, gender, genderConfig));

      if (eligibleSeats.length === 0) {
        throw new BadRequestException(
          `No seating capacity or partitions designated for ${gender} participants in this event.`,
        );
      }
    }

    // 3. Order eligible seats deterministically (LEFT_TO_RIGHT or CENTER_OUT)
    const orderedSeats = orderSeats(
      eligibleSeats,
      event.seatOrderingMode as "LEFT_TO_RIGHT" | "CENTER_OUT",
      partitionNumbers,
    );

    // 4. Fetch all currently reserved seat numbers for this event
    const currentReservations = await tx.eventSeatReservation.findMany({
      where: { eventId },
      select: { seatNumber: true },
    });
    const reservedSet = new Set(currentReservations.map((r) => r.seatNumber));

    // 5. Select first unreserved seat
    const candidate = orderedSeats.find((s) => !reservedSet.has(s.seatNumber));
    if (!candidate) {
      throw new BadRequestException(
        event.seatingMode === "GENDER_SEPARATED"
          ? `All designated seats for ${gender} attendees have been exhausted.`
          : "All seats for this event have been exhausted.",
      );
    }

    // 6. Atomically reserve seat in database
    try {
      await tx.eventSeatReservation.create({
        data: {
          eventId,
          ticketId,
          seatNumber: candidate.seatNumber,
          partitionId: String(candidate.partitionNumber),
          rowNumber: candidate.rowNumber,
          seatIndex: candidate.seatIndex,
          gender: gender || null,
        },
      });
    } catch (err: any) {
      if (err.code === "P2002") {
        throw new ConflictException(
          `Seat "${candidate.seatNumber}" was claimed concurrently by another participant. Please retry.`,
        );
      }
      throw err;
    }

    return {
      seatNumber: candidate.seatNumber,
      partitionId: String(candidate.partitionNumber),
      rowNumber: candidate.rowNumber,
      seatIndex: candidate.seatIndex,
    };
  }

  /**
   * Release seat reservation when a ticket is cancelled or revoked.
   */
  async releaseSeatInTx(tx: Prisma.TransactionClient, ticketId: string) {
    await tx.eventSeatReservation.deleteMany({
      where: { ticketId },
    });
  }
}
