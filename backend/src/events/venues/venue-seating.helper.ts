export interface VenuePartitionConfig {
  id: string;
  partitionNumber: number;
  name?: string;
  order: number;
}

export interface VenueRowConfig {
  rowNumber: number;
  seatsByPartition?: Record<string | number, number>;
  gapsByPartition?: Record<string | number, number[]>;
}

export interface VenueLayoutData {
  partitionCount: number;
  seatsPerPartitionRow: number;
  rowCount: number;
  isIrregular?: boolean;
  partitions: VenuePartitionConfig[];
  rows?: VenueRowConfig[];
}

export interface VenuePhysicalSeat {
  seatNumber: string; // e.g. "1101", "2701"
  partitionNumber: number;
  rowNumber: number;
  seatIndex: number;
}

export interface GenderSeatRange {
  partition: number;
  minSeat?: number;
  maxSeat?: number;
  minRow?: number;
  maxRow?: number;
}

export interface GenderSeatingConfig {
  malePartitions?: number[];
  maleSeatRanges?: GenderSeatRange[];
  femalePartitions?: number[];
  femaleSeatRanges?: GenderSeatRange[];
  unassignedPolicy?: "unused" | "fallback";
}

/**
 * Format seat number as partition digit + seat position + two-digit row:
 * e.g. Partition 1, Seat 1, Row 1 -> "1101"
 *      Partition 2, Seat 7, Row 1 -> "2701"
 *      Partition 2, Seat 1, Row 2 -> "2102"
 *      Partition 3, Seat 1, Row 2 -> "3102"
 */
export function formatSeatNumber(partitionNumber: number, seatIndex: number, rowNumber: number): string {
  const pStr = String(partitionNumber);
  const sStr = String(seatIndex);
  const rStr = String(rowNumber).padStart(2, "0");
  return `${pStr}${sStr}${rStr}`;
}

/**
 * Generate all physical seats defined in a venue layout.
 */
export function generateVenueSeats(layout: VenueLayoutData): VenuePhysicalSeat[] {
  const seats: VenuePhysicalSeat[] = [];
  const partitions = [...(layout.partitions || [])].sort((a, b) => a.order - b.order);

  // If no explicit partitions provided, synthesize based on partitionCount
  if (partitions.length === 0) {
    for (let p = 1; p <= (layout.partitionCount || 1); p++) {
      partitions.push({
        id: String(p),
        partitionNumber: p,
        name: `Partition ${p}`,
        order: p - 1,
      });
    }
  }

  const rowConfigMap = new Map<number, VenueRowConfig>();
  if (Array.isArray(layout.rows)) {
    for (const r of layout.rows) {
      rowConfigMap.set(r.rowNumber, r);
    }
  }

  for (let r = 1; r <= layout.rowCount; r++) {
    const rowCfg = rowConfigMap.get(r);

    for (const part of partitions) {
      let seatCount = layout.seatsPerPartitionRow;
      if (layout.isIrregular && rowCfg?.seatsByPartition) {
        const customCount =
          rowCfg.seatsByPartition[part.partitionNumber] ??
          rowCfg.seatsByPartition[String(part.partitionNumber)];
        if (typeof customCount === "number") {
          seatCount = customCount;
        }
      }

      const gaps = new Set<number>(
        (rowCfg?.gapsByPartition?.[part.partitionNumber] ??
          rowCfg?.gapsByPartition?.[String(part.partitionNumber)] ??
          []) as number[],
      );

      for (let s = 1; s <= seatCount; s++) {
        if (gaps.has(s)) continue; // skip aisle / gap

        const seatNum = formatSeatNumber(part.partitionNumber, s, r);
        seats.push({
          seatNumber: seatNum,
          partitionNumber: part.partitionNumber,
          rowNumber: r,
          seatIndex: s,
        });
      }
    }
  }

  return seats;
}

/**
 * Validate venue layout data and ensure all generated seat numbers are unique.
 */
export function validateVenueLayout(layout: VenueLayoutData): { valid: boolean; error?: string; totalSeats: number } {
  if (!layout) return { valid: false, error: "Venue layout data is missing.", totalSeats: 0 };
  if (!layout.partitionCount || layout.partitionCount < 1) {
    return { valid: false, error: "Partition count must be at least 1.", totalSeats: 0 };
  }
  if (!layout.rowCount || layout.rowCount < 1) {
    return { valid: false, error: "Row count must be at least 1.", totalSeats: 0 };
  }
  if (!layout.seatsPerPartitionRow || layout.seatsPerPartitionRow < 1) {
    return { valid: false, error: "Seats per partition row must be at least 1.", totalSeats: 0 };
  }

  const seats = generateVenueSeats(layout);
  if (seats.length === 0) {
    return { valid: false, error: "Venue layout generates 0 seats.", totalSeats: 0 };
  }

  const seen = new Set<string>();
  for (const s of seats) {
    if (seen.has(s.seatNumber)) {
      return {
        valid: false,
        error: `Duplicate seat code detected: "${s.seatNumber}" (Partition ${s.partitionNumber}, Row ${s.rowNumber}, Seat ${s.seatIndex}).`,
        totalSeats: seats.length,
      };
    }
    seen.add(s.seatNumber);
  }

  return { valid: true, totalSeats: seats.length };
}

/**
 * Compute the center-out ordering of partitions:
 * - Even partition count (e.g. 4): [2, 3, 1, 4] (middle two alternate, then outer)
 * - Odd partition count (e.g. 3): [2, 1, 3] (center partition first, then outer)
 * - Odd partition count (e.g. 5): [3, 2, 4, 1, 5]
 */
export function getCenterOutPartitionOrder(partitionNumbers: number[]): number[] {
  const sorted = [...new Set(partitionNumbers)].sort((a, b) => a - b);
  if (sorted.length <= 1) return sorted;

  const center = (sorted.length - 1) / 2;
  // Keep the original index stable while sorting. Using sorted.indexOf() inside
  // the comparator is unsafe because Array.sort mutates the array being compared.
  const originalIndex = new Map(sorted.map((partitionNumber, index) => [partitionNumber, index]));

  return sorted.sort((a, b) => {
    const distA = Math.abs((originalIndex.get(a) ?? 0) - center);
    const distB = Math.abs((originalIndex.get(b) ?? 0) - center);
    if (distA !== distB) return distA - distB;
    // Tie-break: prefer the lower partition number for determinism.
    return a - b;
  });
}

/**
 * Check if a physical seat belongs to a gender's permitted set.
 */
export function isSeatPermittedForGender(
  seat: VenuePhysicalSeat,
  gender: "Male" | "Female",
  config?: GenderSeatingConfig | null,
): boolean {
  if (!config) return true;

  const partitions = gender === "Male" ? config.malePartitions : config.femalePartitions;
  const ranges = gender === "Male" ? config.maleSeatRanges : config.femaleSeatRanges;

  // 1. Check whole partition assignment
  if (Array.isArray(partitions) && partitions.includes(seat.partitionNumber)) {
    return true;
  }

  // 2. Check custom range assignment
  if (Array.isArray(ranges)) {
    for (const r of ranges) {
      if (r.partition === seat.partitionNumber) {
        const minRow = r.minRow ?? 1;
        const maxRow = r.maxRow ?? 9999;
        const minSeat = r.minSeat ?? 1;
        const maxSeat = r.maxSeat ?? 9999;
        if (
          seat.rowNumber >= minRow &&
          seat.rowNumber <= maxRow &&
          seat.seatIndex >= minSeat &&
          seat.seatIndex <= maxSeat
        ) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Validate that male and female allocations do not overlap.
 */
export function validateGenderSeatingConfig(
  layout: VenueLayoutData,
  config: GenderSeatingConfig,
): { valid: boolean; error?: string } {
  const allSeats = generateVenueSeats(layout);

  for (const seat of allSeats) {
    const isMale = isSeatPermittedForGender(seat, "Male", config);
    const isFemale = isSeatPermittedForGender(seat, "Female", config);
    if (isMale && isFemale) {
      return {
        valid: false,
        error: `Seat ${seat.seatNumber} (Partition ${seat.partitionNumber}, Row ${seat.rowNumber}, Seat ${seat.seatIndex}) is assigned to both Male and Female.`,
      };
    }
  }

  return { valid: true };
}

/**
 * Deterministically order physical seats according to event mode:
 * - LEFT_TO_RIGHT: Row-by-row, from leftmost partition to rightmost partition.
 * - CENTER_OUT: Row-by-row, from central partitions expanding symmetrically outward.
 */
export function orderSeats(
  seats: VenuePhysicalSeat[],
  orderingMode: "LEFT_TO_RIGHT" | "CENTER_OUT",
  allPartitionNumbers: number[],
): VenuePhysicalSeat[] {
  if (seats.length === 0) return [];

  if (orderingMode === "LEFT_TO_RIGHT") {
    return [...seats].sort((a, b) => {
      if (a.rowNumber !== b.rowNumber) return a.rowNumber - b.rowNumber;
      if (a.partitionNumber !== b.partitionNumber) return a.partitionNumber - b.partitionNumber;
      return a.seatIndex - b.seatIndex;
    });
  }

  // CENTER_OUT
  const centerOrder = getCenterOutPartitionOrder(allPartitionNumbers);
  const partitionPriority = new Map<number, number>();
  centerOrder.forEach((p, idx) => partitionPriority.set(p, idx));

  return [...seats].sort((a, b) => {
    // 1. Fill row by row
    if (a.rowNumber !== b.rowNumber) return a.rowNumber - b.rowNumber;
    // 2. Within row, fill by center-out partition priority
    const prioA = partitionPriority.get(a.partitionNumber) ?? 999;
    const prioB = partitionPriority.get(b.partitionNumber) ?? 999;
    if (prioA !== prioB) return prioA - prioB;
    // 3. Within same partition, fill seatIndex ASC
    return a.seatIndex - b.seatIndex;
  });
}
