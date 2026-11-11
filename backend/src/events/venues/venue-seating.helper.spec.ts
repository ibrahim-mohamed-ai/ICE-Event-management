import {
  formatSeatNumber,
  generateVenueSeats,
  validateVenueLayout,
  getCenterOutPartitionOrder,
  orderSeats,
  isSeatPermittedForGender,
  validateGenderSeatingConfig,
  VenueLayoutData,
} from "./venue-seating.helper";

describe("VenueSeatingHelper Unit Tests", () => {
  describe("formatSeatNumber", () => {
    it("formats seat numbers to PP RR CC pattern accurately", () => {
      expect(formatSeatNumber(1, 1, 1)).toBe("1101");
      expect(formatSeatNumber(1, 2, 1)).toBe("1201");
      expect(formatSeatNumber(2, 7, 1)).toBe("2701");
      expect(formatSeatNumber(2, 1, 2)).toBe("2102");
      expect(formatSeatNumber(3, 1, 2)).toBe("3102");
    });
  });

  describe("getCenterOutPartitionOrder", () => {
    it("orders 1 partition correctly", () => {
      expect(getCenterOutPartitionOrder([1])).toEqual([1]);
    });

    it("orders 2 partitions correctly (tie-break lowest first)", () => {
      expect(getCenterOutPartitionOrder([1, 2])).toEqual([1, 2]);
    });

    it("orders 3 partitions symmetrically starting with middle", () => {
      // Middle is 2, then 1, then 3
      expect(getCenterOutPartitionOrder([1, 2, 3])).toEqual([2, 1, 3]);
    });

    it("orders 4 partitions starting with two center partitions", () => {
      // Partitions [1, 2, 3, 4] -> middle two [2, 3], then outer [1, 4]
      expect(getCenterOutPartitionOrder([1, 2, 3, 4])).toEqual([2, 3, 1, 4]);
    });

    it("orders 5 partitions symmetrically starting with center", () => {
      // Partitions [1, 2, 3, 4, 5] -> center is 3, then [2, 4], then [1, 5]
      expect(getCenterOutPartitionOrder([1, 2, 3, 4, 5])).toEqual([3, 2, 4, 1, 5]);
    });

    it("is deterministic for unsorted partition IDs", () => {
      expect(getCenterOutPartitionOrder([6, 2, 5, 1, 3, 4])).toEqual([3, 4, 2, 5, 1, 6]);
    });
  });

  describe("generateVenueSeats & validateVenueLayout", () => {
    it("generates regular seats and validates unique seat codes", () => {
      const layout: VenueLayoutData = {
        partitionCount: 4,
        seatsPerPartitionRow: 7,
        rowCount: 2,
        partitions: [
          { id: "1", partitionNumber: 1, order: 0 },
          { id: "2", partitionNumber: 2, order: 1 },
          { id: "3", partitionNumber: 3, order: 2 },
          { id: "4", partitionNumber: 4, order: 3 },
        ],
      };

      const result = validateVenueLayout(layout);
      expect(result.valid).toBe(true);
      expect(result.totalSeats).toBe(4 * 7 * 2); // 56 seats

      const seats = generateVenueSeats(layout);
      expect(seats[0].seatNumber).toBe("1101");
      expect(seats.find((s) => s.partitionNumber === 2 && s.rowNumber === 1 && s.seatIndex === 7)?.seatNumber).toBe(
        "2701",
      );
      expect(seats.find((s) => s.partitionNumber === 3 && s.rowNumber === 2 && s.seatIndex === 1)?.seatNumber).toBe(
        "3102",
      );
    });

    it("supports irregular staggered rows and gaps correctly", () => {
      const layout: VenueLayoutData = {
        partitionCount: 2,
        seatsPerPartitionRow: 7,
        rowCount: 3,
        isIrregular: true,
        partitions: [
          { id: "1", partitionNumber: 1, order: 0 },
          { id: "2", partitionNumber: 2, order: 1 },
        ],
        rows: [
          // Row 1: partition 1 has 7 seats, partition 2 has 7 seats
          { rowNumber: 1, seatsByPartition: { 1: 7, 2: 7 } },
          // Row 2: partition 1 has 6 seats, partition 2 has 6 seats
          { rowNumber: 2, seatsByPartition: { 1: 6, 2: 6 } },
          // Row 3: partition 1 has gap at seat 3
          { rowNumber: 3, seatsByPartition: { 1: 5, 2: 5 }, gapsByPartition: { 1: [3] } },
        ],
      };

      const seats = generateVenueSeats(layout);
      // Row 1: 14 seats, Row 2: 12 seats, Row 3: 4 + 5 = 9 seats. Total = 35 seats
      expect(seats.length).toBe(35);

      // Verify gap at seat 3 in partition 1 of row 3 is skipped
      const gapSeat = seats.find((s) => s.partitionNumber === 1 && s.rowNumber === 3 && s.seatIndex === 3);
      expect(gapSeat).toBeUndefined();
    });
  });

  describe("orderSeats (LEFT_TO_RIGHT vs CENTER_OUT)", () => {
    const layout4: VenueLayoutData = {
      partitionCount: 4,
      seatsPerPartitionRow: 2,
      rowCount: 2,
      partitions: [
        { id: "1", partitionNumber: 1, order: 0 },
        { id: "2", partitionNumber: 2, order: 1 },
        { id: "3", partitionNumber: 3, order: 2 },
        { id: "4", partitionNumber: 4, order: 3 },
      ],
    };
    const seats = generateVenueSeats(layout4);

    it("orders LEFT_TO_RIGHT row by row from leftmost partition", () => {
      const ordered = orderSeats(seats, "LEFT_TO_RIGHT", [1, 2, 3, 4]);
      // First row: P1, P2, P3, P4
      expect(ordered.slice(0, 8).map((s) => s.partitionNumber)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
      // Second row: P1, P2, P3, P4
      expect(ordered.slice(8, 16).map((s) => s.partitionNumber)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    });

    it("orders CENTER_OUT for 4 partitions (middle partitions [2, 3], then [1, 4])", () => {
      const ordered = orderSeats(seats, "CENTER_OUT", [1, 2, 3, 4]);
      // First row: P2, P3, P1, P4
      expect(ordered.slice(0, 8).map((s) => s.partitionNumber)).toEqual([2, 2, 3, 3, 1, 1, 4, 4]);
      // Second row: P2, P3, P1, P4
      expect(ordered.slice(8, 16).map((s) => s.partitionNumber)).toEqual([2, 2, 3, 3, 1, 1, 4, 4]);
    });

    it("orders CENTER_OUT for 3 partitions (middle partition 2 first, then [1, 3])", () => {
      const layout3: VenueLayoutData = {
        partitionCount: 3,
        seatsPerPartitionRow: 2,
        rowCount: 1,
        partitions: [
          { id: "1", partitionNumber: 1, order: 0 },
          { id: "2", partitionNumber: 2, order: 1 },
          { id: "3", partitionNumber: 3, order: 2 },
        ],
      };
      const seats3 = generateVenueSeats(layout3);
      const ordered = orderSeats(seats3, "CENTER_OUT", [1, 2, 3]);
      expect(ordered.map((s) => s.partitionNumber)).toEqual([2, 2, 1, 1, 3, 3]);
    });

    it("orders CENTER_OUT for 5 partitions (center 3, then [2, 4], then [1, 5])", () => {
      const layout5: VenueLayoutData = {
        partitionCount: 5,
        seatsPerPartitionRow: 1,
        rowCount: 1,
        partitions: [
          { id: "1", partitionNumber: 1, order: 0 },
          { id: "2", partitionNumber: 2, order: 1 },
          { id: "3", partitionNumber: 3, order: 2 },
          { id: "4", partitionNumber: 4, order: 3 },
          { id: "5", partitionNumber: 5, order: 4 },
        ],
      };
      const seats5 = generateVenueSeats(layout5);
      const ordered = orderSeats(seats5, "CENTER_OUT", [1, 2, 3, 4, 5]);
      expect(ordered.map((s) => s.partitionNumber)).toEqual([3, 2, 4, 1, 5]);
    });
  });

  describe("Gender Seating Configuration & Validation", () => {
    const layout: VenueLayoutData = {
      partitionCount: 4,
      seatsPerPartitionRow: 5,
      rowCount: 2,
      partitions: [
        { id: "1", partitionNumber: 1, order: 0 },
        { id: "2", partitionNumber: 2, order: 1 },
        { id: "3", partitionNumber: 3, order: 2 },
        { id: "4", partitionNumber: 4, order: 3 },
      ],
    };

    it("accepts valid non-overlapping partitions", () => {
      const config = {
        malePartitions: [1, 2],
        femalePartitions: [3, 4],
      };
      const check = validateGenderSeatingConfig(layout, config);
      expect(check.valid).toBe(true);

      const seatP1 = { seatNumber: "1101", partitionNumber: 1, rowNumber: 1, seatIndex: 1 };
      const seatP3 = { seatNumber: "3101", partitionNumber: 3, rowNumber: 1, seatIndex: 1 };

      expect(isSeatPermittedForGender(seatP1, "Male", config)).toBe(true);
      expect(isSeatPermittedForGender(seatP1, "Female", config)).toBe(false);

      expect(isSeatPermittedForGender(seatP3, "Male", config)).toBe(false);
      expect(isSeatPermittedForGender(seatP3, "Female", config)).toBe(true);
    });

    it("detects and rejects overlapping partitions", () => {
      const config = {
        malePartitions: [1, 2],
        femalePartitions: [2, 3], // Partition 2 overlaps!
      };
      const check = validateGenderSeatingConfig(layout, config);
      expect(check.valid).toBe(false);
      expect(check.error).toMatch(/is assigned to both Male and Female/);
    });

    it("accepts valid non-overlapping seat ranges within the same partition", () => {
      const config = {
        maleSeatRanges: [{ partition: 1, minSeat: 1, maxSeat: 3 }],
        femaleSeatRanges: [{ partition: 1, minSeat: 4, maxSeat: 5 }],
      };
      const check = validateGenderSeatingConfig(layout, config);
      expect(check.valid).toBe(true);
    });
  });
});
