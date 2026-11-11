import { generateVenueSeats, VenueLayoutData } from "./venue-seating.helper";

export interface SeatMapCell {
  seatNumber: string;
  seatIndex: number;
  isAssignedSeat: boolean;
}

export interface SeatMapPartitionRow {
  partitionNumber: number;
  name: string;
  seats: SeatMapCell[];
}

export interface SeatMapRow {
  rowNumber: number;
  partitions: SeatMapPartitionRow[];
}

export interface SeatMapViewData {
  venueName: string;
  venueDescription: string | null;
  assignedSeat: string;
  partitionCount: number;
  rowCount: number;
  rows: SeatMapRow[];
}

export function getLayoutFromSnapshot(snapshot: any): VenueLayoutData | null {
  if (!snapshot) return null;
  let parsed = snapshot;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object") return null;
  if (parsed.hasSeatLayout === false) return null;

  // New snapshots include venue metadata; older events saved layoutData directly.
  const layout = parsed.layoutData && typeof parsed.layoutData === "object"
    ? parsed.layoutData
    : parsed;
  if (!Array.isArray(layout.partitions) && !Number.isInteger(layout.partitionCount)) return null;
  if (!Number.isInteger(layout.rowCount) || layout.rowCount < 1) return null;
  return layout as VenueLayoutData;
}

export function buildSeatMapData(snapshot: any, assignedSeat: string): SeatMapViewData | null {
  const layout = getLayoutFromSnapshot(snapshot);
  if (!layout || !assignedSeat) return null;
  const physicalSeats = generateVenueSeats(layout);
  if (!physicalSeats.length || !physicalSeats.some((seat) => seat.seatNumber === assignedSeat)) return null;

  const partitions = [...(layout.partitions || [])].sort((a, b) => a.order - b.order);
  if (!partitions.length) {
    for (let p = 1; p <= layout.partitionCount; p++) {
      partitions.push({ id: String(p), partitionNumber: p, name: `Section ${p}`, order: p - 1 });
    }
  }

  const rows: SeatMapRow[] = [];
  for (let rowNumber = 1; rowNumber <= layout.rowCount; rowNumber++) {
    rows.push({
      rowNumber,
      partitions: partitions.map((partition) => ({
        partitionNumber: partition.partitionNumber,
        name: partition.name || `Section ${partition.partitionNumber}`,
        seats: physicalSeats
          .filter((seat) => seat.rowNumber === rowNumber && seat.partitionNumber === partition.partitionNumber)
          .sort((a, b) => a.seatIndex - b.seatIndex)
          .map((seat) => ({
            seatNumber: seat.seatNumber,
            seatIndex: seat.seatIndex,
            isAssignedSeat: seat.seatNumber === assignedSeat,
          })),
      })).filter((partition) => partition.seats.length > 0),
    });
  }

  return {
    venueName: String(snapshot.name || snapshot.venueName || "Venue"),
    venueDescription: snapshot.description ? String(snapshot.description) : null,
    assignedSeat,
    partitionCount: layout.partitionCount,
    rowCount: layout.rowCount,
    rows,
  };
}

function escapeHtml(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Email-safe table layout based on the persisted event snapshot. No SVG/canvas
 * images are used so common email clients can render it. The attendee's seat is
 * highlighted green and labelled YOU.
 *
 * For large auditoriums (e.g. 25 rows x 4 sections x 650+ seats), dumping hundreds
 * of nested table cells breaks email layout and creates massive >200KB payloads.
 * Instead, this provides an overview of auditorium sections with the attendee's
 * section marked, paired with a clear, focused seating strip of the attendee's row
 * and seat locator. For compact venues, it renders the full room map.
 */
export function renderSeatMapHtml(snapshot: any, assignedSeat: string | null | undefined): string {
  if (!assignedSeat) return "";
  const map = buildSeatMapData(snapshot, assignedSeat);
  if (!map) return "";

  // Locate the assigned seat cell and coordinates
  let assignedRow: SeatMapRow | null = null;
  let assignedPartition: SeatMapPartitionRow | null = null;
  let assignedSeatCell: SeatMapCell | null = null;

  for (const row of map.rows) {
    for (const part of row.partitions) {
      for (const seat of part.seats) {
        if (seat.isAssignedSeat) {
          assignedRow = row;
          assignedPartition = part;
          assignedSeatCell = seat;
          break;
        }
      }
      if (assignedSeatCell) break;
    }
    if (assignedSeatCell) break;
  }

  if (!assignedRow || !assignedPartition || !assignedSeatCell) return "";

  const totalSeatsInRow = assignedRow.partitions.reduce((acc, p) => acc + p.seats.length, 0);
  const isCompactVenue = totalSeatsInRow <= 10 && map.rowCount <= 6;

  // Header / Coordinates Block
  const headerHtml = `
    <h3 style="margin:0 0 6px;font:700 16px Arial,sans-serif;color:#065f46;">Your seat location</h3>
    <p style="margin:0 0 12px;font:13px Arial,sans-serif;color:#334155;">
      <strong>${escapeHtml(map.venueName)}</strong> — Seat <strong>${escapeHtml(map.assignedSeat)}</strong> is highlighted in green.
    </p>
    ${map.venueDescription ? `<p style="margin:0 0 12px;font:12px Arial,sans-serif;color:#64748b;">${escapeHtml(map.venueDescription)}</p>` : ""}
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-bottom:14px;border-collapse:collapse;">
      <tr>
        <td width="33%" align="center" style="padding:8px 4px;background:#ffffff;border:1px solid #a7f3d0;border-radius:6px 0 0 6px;">
          <div style="font-size:10px;font-weight:700;color:#059669;text-transform:uppercase;letter-spacing:0.5px;">Section</div>
          <div style="font-size:14px;font-weight:800;color:#065f46;margin-top:2px;">${escapeHtml(assignedPartition.name)}</div>
        </td>
        <td width="34%" align="center" style="padding:8px 4px;background:#ffffff;border-top:1px solid #a7f3d0;border-bottom:1px solid #a7f3d0;border-left:1px solid #e2e8f0;border-right:1px solid #e2e8f0;">
          <div style="font-size:10px;font-weight:700;color:#059669;text-transform:uppercase;letter-spacing:0.5px;">Row</div>
          <div style="font-size:14px;font-weight:800;color:#065f46;margin-top:2px;">Row ${assignedRow.rowNumber}${map.rowCount > 1 ? ` <span style="font-size:11px;font-weight:500;color:#64748b;">of ${map.rowCount}</span>` : ""}</div>
        </td>
        <td width="33%" align="center" style="padding:8px 4px;background:#059669;border:1px solid #047857;border-radius:0 6px 6px 0;">
          <div style="font-size:10px;font-weight:700;color:#d1fae5;text-transform:uppercase;letter-spacing:0.5px;">Seat</div>
          <div style="font-size:14px;font-weight:800;color:#ffffff;margin-top:2px;">${escapeHtml(map.assignedSeat)} (YOU)</div>
        </td>
      </tr>
    </table>
  `;

  // Stage Indicator
  const stageBannerHtml = `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-bottom:12px;">
      <tr>
        <td align="center" style="padding:7px 12px;background:#0f172a;color:#f8fafc;font:700 11px Arial,sans-serif;letter-spacing:1.5px;text-transform:uppercase;border-radius:6px;">
          ▲ STAGE / SCREEN / FRONT OF VENUE ▲
        </td>
      </tr>
    </table>
  `;

  let bodyHtml = "";

  if (isCompactVenue) {
    // Render full compact table for small rooms
    const rowHtml = map.rows.map((row) => {
      const partitionHtml = row.partitions.map((partition) => {
        const seatCells = partition.seats.map((seat) => {
          const highlight = seat.isAssignedSeat;
          return `<td align="center" valign="middle" style="padding:3px;">` +
            `<div style="min-width:38px;padding:6px 3px;border:1px solid ${highlight ? "#047857" : "#cbd5e1"};border-radius:6px;background:${highlight ? "#059669" : "#f8fafc"};color:${highlight ? "#ffffff" : "#334155"};font-family:Arial,sans-serif;font-size:10px;font-weight:${highlight ? "700" : "500"};text-align:center;">` +
            `${escapeHtml(seat.seatNumber)}${highlight ? "<br/><span style=\"font-size:8px;\">YOU</span>" : ""}</div></td>`;
        }).join("");
        return `<td valign="top" style="padding:6px 8px;border-left:1px dashed #cbd5e1;">` +
          `<div style="font-family:Arial,sans-serif;font-size:10px;font-weight:700;color:#64748b;text-align:center;margin-bottom:3px;">${escapeHtml(partition.name)}</div>` +
          `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tbody><tr>${seatCells}</tr></tbody></table></td>`;
      }).join("");
      return `<tr><td valign="middle" style="padding:7px 8px;color:#64748b;font:11px Arial,sans-serif;white-space:nowrap;">Row ${row.rowNumber}</td>${partitionHtml}</tr>`;
    }).join("");

    bodyHtml = `<div style="overflow-x:auto;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;"><tbody>${rowHtml}</tbody></table></div>`;
  } else {
    // Auditorium Section Floor Plan Overview (Bird's Eye View)
    const distinctPartitions = map.rows[0]?.partitions || [];
    let sectionOverviewHtml = "";
    if (distinctPartitions.length > 1) {
      const sectionCols = distinctPartitions.map((p) => {
        const isUserSection = p.partitionNumber === assignedPartition.partitionNumber;
        return `
          <td align="center" valign="middle" style="padding:10px 4px;background:${isUserSection ? "#d1fae5" : "#f8fafc"};border:${isUserSection ? "2px solid #059669" : "1px solid #cbd5e1"};border-radius:6px;">
            <div style="font:800 11px Arial,sans-serif;color:${isUserSection ? "#065f46" : "#64748b"};">${escapeHtml(p.name)}</div>
            ${isUserSection ? `<div style="margin-top:4px;display:inline-block;padding:2px 6px;background:#059669;color:#ffffff;font:700 9px Arial,sans-serif;border-radius:4px;letter-spacing:0.5px;">★ YOUR AREA ★</div>` : `<div style="margin-top:4px;font:9px Arial,sans-serif;color:#94a3b8;">Section</div>`}
          </td>
        `;
      }).join("");

      sectionOverviewHtml = `
        <div style="margin-bottom:6px;font:700 11px Arial,sans-serif;color:#475569;text-transform:uppercase;letter-spacing:0.5px;">Auditorium Sections Overview:</div>
        <table role="presentation" cellpadding="0" cellspacing="6" border="0" width="100%" style="margin-bottom:14px;border-collapse:separate;">
          <tr>${sectionCols}</tr>
        </table>
      `;
    }

    // Focused Seating Map: Rows Window (around attendee's row in their section)
    const startRow = Math.max(1, assignedRow.rowNumber - 1);
    const endRow = Math.min(map.rowCount, assignedRow.rowNumber + 1);
    const focusedRows = map.rows.filter((r) => r.rowNumber >= startRow && r.rowNumber <= endRow);

    const rowsMapHtml = focusedRows.map((r) => {
      const isTargetRow = r.rowNumber === assignedRow.rowNumber;
      const partRow = r.partitions.find((p) => p.partitionNumber === assignedPartition.partitionNumber);
      const seats = partRow?.seats || [];

      const seatCells = seats.map((seat) => {
        const isTarget = seat.isAssignedSeat;
        return `
          <td align="center" valign="middle" style="padding:3px;">
            <div style="min-width:40px;padding:6px 3px;border:${isTarget ? "2px solid #047857" : "1px solid #cbd5e1"};border-radius:6px;background:${isTarget ? "#059669" : "#ffffff"};color:${isTarget ? "#ffffff" : "#334155"};font-family:Arial,sans-serif;font-size:10px;font-weight:${isTarget ? "700" : "500"};text-align:center;">
              ${escapeHtml(seat.seatNumber)}
              ${isTarget ? `<div style="font-size:8px;font-weight:700;margin-top:2px;letter-spacing:0.5px;">YOU</div>` : ""}
            </div>
          </td>
        `;
      }).join("");

      const leftAisle = assignedPartition.partitionNumber > 1
        ? `<td valign="middle" align="center" style="padding:3px 6px;color:#94a3b8;font:9px Arial,sans-serif;white-space:nowrap;border-right:1px dashed #cbd5e1;">◄ Aisle</td>`
        : "";
      const rightAisle = assignedPartition.partitionNumber < map.partitionCount
        ? `<td valign="middle" align="center" style="padding:3px 6px;color:#94a3b8;font:9px Arial,sans-serif;white-space:nowrap;border-left:1px dashed #cbd5e1;">Aisle ►</td>`
        : "";

      return `
        <tr>
          <td valign="middle" style="padding:6px 8px;font:700 11px Arial,sans-serif;color:${isTargetRow ? "#047857" : "#64748b"};white-space:nowrap;">
            ${isTargetRow ? "► " : ""}Row ${r.rowNumber}${isTargetRow ? " (You)" : ""}
          </td>
          ${leftAisle}
          <td valign="middle" align="center">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
              <tr>${seatCells}</tr>
            </table>
          </td>
          ${rightAisle}
        </tr>
      `;
    }).join("");

    bodyHtml = `
      ${sectionOverviewHtml}
      <div style="margin-bottom:6px;font:700 11px Arial,sans-serif;color:#475569;text-transform:uppercase;letter-spacing:0.5px;">
        ${escapeHtml(assignedPartition.name)} — Detailed Seating Map:
      </div>
      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;padding:10px;overflow-x:auto;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:collapse;margin:0 auto;">
          <tbody>${rowsMapHtml}</tbody>
        </table>
      </div>
    `;
  }

  return `
    <div style="margin:20px 0;padding:18px;border:1px solid #d1fae5;border-radius:12px;background:#f0fdf4;">
      ${headerHtml}
      ${stageBannerHtml}
      ${bodyHtml}
      <p style="margin:12px 0 0;font:11px Arial,sans-serif;color:#64748b;line-height:1.4;">
        Follow the row and section signs when entering the venue. Keep your ticket code handy for verification.
      </p>
    </div>
  `;
}
