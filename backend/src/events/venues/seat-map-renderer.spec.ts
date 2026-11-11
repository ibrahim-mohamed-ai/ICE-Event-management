import { buildSeatMapData, getLayoutFromSnapshot, renderSeatMapHtml } from "./seat-map-renderer";
import { VenueLayoutData } from "./venue-seating.helper";

const layout: VenueLayoutData = {
  partitionCount: 2,
  seatsPerPartitionRow: 2,
  rowCount: 2,
  partitions: [
    { id: "1", partitionNumber: 1, name: "Left", order: 0 },
    { id: "2", partitionNumber: 2, name: "Right", order: 1 },
  ],
};

describe("Seat map renderer", () => {
  it("supports wrapped event snapshots and highlights the exact assigned seat", () => {
    const snapshot = {
      name: "Main Auditorium",
      description: "Use the north entrance",
      layoutData: layout,
    };

    const map = buildSeatMapData(snapshot, "2201");
    expect(map).not.toBeNull();
    expect(map?.venueName).toBe("Main Auditorium");
    expect(map?.rows[0].partitions[1].seats[1]).toEqual({
      seatNumber: "2201",
      seatIndex: 2,
      isAssignedSeat: true,
    });
    expect(map?.rows[0].partitions[1].seats[0].isAssignedSeat).toBe(false);
  });

  it("supports legacy snapshots that store layout data directly", () => {
    expect(getLayoutFromSnapshot(layout)).toEqual(layout);
    expect(buildSeatMapData(layout, "1101")?.assignedSeat).toBe("1101");
  });

  it("renders an email-safe table map with the attendee seat visibly marked", () => {
    const html = renderSeatMapHtml({ name: "Hall", layoutData: layout }, "2102");
    expect(html).toContain("Your seat location");
    expect(html).toContain("2102");
    expect(html).toContain("YOU");
    expect(html).toContain("background:#059669");
    expect(html).toContain("<table");
  });

  it("renders a compact, email-safe overview and focused row map for large auditoriums", () => {
    const largeLayout: VenueLayoutData = {
      partitionCount: 4,
      seatsPerPartitionRow: 7,
      rowCount: 25,
      partitions: [
        { id: "1", partitionNumber: 1, name: "Section 1", order: 0 },
        { id: "2", partitionNumber: 2, name: "Section 2", order: 1 },
        { id: "3", partitionNumber: 3, name: "Section 3", order: 2 },
        { id: "4", partitionNumber: 4, name: "Section 4", order: 3 },
      ],
    };

    const html = renderSeatMapHtml({ name: "Grand Auditorium", layoutData: largeLayout }, "3201");
    expect(html).toContain("Your seat location");
    expect(html).toContain("Grand Auditorium");
    expect(html).toContain("Auditorium Sections Overview");
    expect(html).toContain("★ YOUR AREA ★");
    expect(html).toContain("Section 3");
    expect(html).toContain("3201");
    expect(html).toContain("Row 1");
    expect(html).toContain("YOU");
    // Verify it stays lightweight (< 15 KB) and email-safe instead of a 240 KB massive dump
    expect(html.length).toBeLessThan(15000);
  });

  it("does not render a map when hasSeatLayout is false", () => {
    expect(renderSeatMapHtml({ name: "Hall", hasSeatLayout: false, layoutData: layout }, "2102")).toBe("");
  });

  it("does not render a map when there is no assigned seat or the seat is not in the layout", () => {
    expect(renderSeatMapHtml({ name: "Hall", layoutData: layout }, null)).toBe("");
    expect(buildSeatMapData({ layoutData: layout }, "9999")).toBeNull();
  });
});
