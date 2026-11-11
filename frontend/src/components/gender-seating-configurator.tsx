"use client";

import * as React from "react";

export interface GenderSeatRange {
  partition: number;
  minSeat?: number;
  maxSeat?: number;
  minRow?: number;
  maxRow?: number;
}

export interface GenderSeatingConfigValue {
  malePartitions?: number[];
  femalePartitions?: number[];
  maleSeatRanges?: GenderSeatRange[];
  femaleSeatRanges?: GenderSeatRange[];
  unassignedPolicy?: "unused" | "fallback";
}

interface PhysicalSeat {
  seatNumber: string;
  partitionNumber: number;
  rowNumber: number;
  seatIndex: number;
}

interface Props {
  layout: any;
  value: GenderSeatingConfigValue;
  onChange: (value: GenderSeatingConfigValue) => void;
}

function seatCode(partition: number, seatIndex: number, row: number) {
  return `${partition}${seatIndex}${String(row).padStart(2, "0")}`;
}

function makeSeats(layout: any): PhysicalSeat[] {
  if (!layout || !Number.isInteger(layout.partitionCount) || !Number.isInteger(layout.rowCount)) return [];
  const parts = Array.isArray(layout.partitions) && layout.partitions.length
    ? [...layout.partitions].sort((a: any, b: any) => a.order - b.order).map((p: any) => Number(p.partitionNumber))
    : Array.from({ length: layout.partitionCount }, (_, i) => i + 1);
  const byRow = new Map<number, any>();
  for (const row of Array.isArray(layout.rows) ? layout.rows : []) byRow.set(Number(row.rowNumber), row);
  const seats: PhysicalSeat[] = [];
  for (let rowNumber = 1; rowNumber <= layout.rowCount; rowNumber++) {
    const row = byRow.get(rowNumber);
    for (const partitionNumber of parts) {
      const rawCount = row?.seatsByPartition?.[partitionNumber] ?? row?.seatsByPartition?.[String(partitionNumber)];
      const seatCount = layout.isIrregular && Number.isInteger(rawCount) ? rawCount : Number(layout.seatsPerPartitionRow || 0);
      const rawGaps = row?.gapsByPartition?.[partitionNumber] ?? row?.gapsByPartition?.[String(partitionNumber)] ?? [];
      const gaps = new Set<number>(Array.isArray(rawGaps) ? rawGaps.map(Number) : []);
      for (let seatIndex = 1; seatIndex <= seatCount; seatIndex++) {
        if (gaps.has(seatIndex)) continue;
        seats.push({ seatNumber: seatCode(partitionNumber, seatIndex, rowNumber), partitionNumber, rowNumber, seatIndex });
      }
    }
  }
  return seats;
}

function containsSeat(ranges: GenderSeatRange[] | undefined, seat: PhysicalSeat) {
  return (ranges || []).some((range) =>
    range.partition === seat.partitionNumber &&
    seat.rowNumber >= (range.minRow ?? 1) && seat.rowNumber <= (range.maxRow ?? 9999) &&
    seat.seatIndex >= (range.minSeat ?? 1) && seat.seatIndex <= (range.maxSeat ?? 9999));
}

function currentAssignment(config: GenderSeatingConfigValue, seat: PhysicalSeat): "MALE" | "FEMALE" | null {
  const male = config.malePartitions?.includes(seat.partitionNumber) || containsSeat(config.maleSeatRanges, seat);
  const female = config.femalePartitions?.includes(seat.partitionNumber) || containsSeat(config.femaleSeatRanges, seat);
  if (male && !female) return "MALE";
  if (female && !male) return "FEMALE";
  return null;
}

function rangesFromAssignments(seats: PhysicalSeat[], assignments: Map<string, "MALE" | "FEMALE" | null>) {
  const group = (gender: "MALE" | "FEMALE") => {
    const byRowAndPartition = new Map<string, PhysicalSeat[]>();
    for (const seat of seats) {
      if (assignments.get(seat.seatNumber) !== gender) continue;
      const key = `${seat.partitionNumber}:${seat.rowNumber}`;
      const current = byRowAndPartition.get(key) || [];
      current.push(seat);
      byRowAndPartition.set(key, current);
    }
    const ranges: GenderSeatRange[] = [];
    for (const physical of byRowAndPartition.values()) {
      physical.sort((a, b) => a.seatIndex - b.seatIndex);
      let start = physical[0]?.seatIndex;
      let end = start;
      const flush = (first?: number, last?: number) => {
        if (first === undefined || last === undefined) return;
        ranges.push({ partition: physical[0].partitionNumber, minSeat: first, maxSeat: last, minRow: physical[0].rowNumber, maxRow: physical[0].rowNumber });
      };
      for (const seat of physical.slice(1)) {
        if (seat.seatIndex === (end as number) + 1) end = seat.seatIndex;
        else {
          flush(start, end);
          start = end = seat.seatIndex;
        }
      }
      flush(start, end);
    }
    return ranges;
  };
  return { maleSeatRanges: group("MALE"), femaleSeatRanges: group("FEMALE"), malePartitions: [], femalePartitions: [], unassignedPolicy: "unused" as const };
}

export function GenderSeatingConfigurator({ layout, value, onChange }: Props) {
  const seats = React.useMemo(() => makeSeats(layout), [layout]);
  const partitions = React.useMemo(() => {
    const partList = Array.isArray(layout?.partitions) && layout.partitions.length
      ? [...layout.partitions].sort((a: any, b: any) => a.order - b.order)
      : Array.from({ length: Number(layout?.partitionCount || 0) }, (_, i) => ({ partitionNumber: i + 1, name: `Section ${i + 1}` }));
    return partList.map((part: any) => ({ number: Number(part.partitionNumber), name: part.name || `Section ${part.partitionNumber}` }));
  }, [layout]);
  const rows = React.useMemo(() => Array.from({ length: Number(layout?.rowCount || 0) }, (_, i) => i + 1), [layout]);

  const assignSeat = (target: PhysicalSeat) => {
    const assignments = new Map<string, "MALE" | "FEMALE" | null>();
    for (const seat of seats) assignments.set(seat.seatNumber, currentAssignment(value, seat));
    const current = assignments.get(target.seatNumber);
    assignments.set(target.seatNumber, current === null ? "MALE" : current === "MALE" ? "FEMALE" : null);
    onChange(rangesFromAssignments(seats, assignments));
  };

  const assignPartition = (partitionNumber: number, gender: "MALE" | "FEMALE" | null) => {
    const assignments = new Map<string, "MALE" | "FEMALE" | null>();
    for (const seat of seats) assignments.set(seat.seatNumber, currentAssignment(value, seat));
    for (const seat of seats.filter((item) => item.partitionNumber === partitionNumber)) assignments.set(seat.seatNumber, gender);
    onChange(rangesFromAssignments(seats, assignments));
  };

  const assignedMale = seats.filter((seat) => currentAssignment(value, seat) === "MALE").length;
  const assignedFemale = seats.filter((seat) => currentAssignment(value, seat) === "FEMALE").length;
  if (!layout || seats.length === 0) {
    return <p className="border border-[#E8D7B1] bg-[#FBF4E5] p-3 text-xs leading-6 text-[#8B6B2A]">اختر قالب قاعة صالحًا يحتوي على مخطط مقاعد قبل ضبط توزيع المقاعد.</p>;
  }

  return (
    <div className="space-y-4 rounded-lg border border-[#DDE5E1] bg-white p-4">
      <div>
        <h3 className="text-sm font-extrabold text-[#193B3C]">توزيع المقاعد حسب النوع</h3>
        <p className="mt-1 text-xs leading-6 text-[#718788]">اضغط على المقعد للتنقل بين غير مخصص ← رجال ← سيدات ← غير مخصص. المقاعد غير المخصصة ستظل خارج التوزيع.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#718788]">
        <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded border border-[#C8D0CD] bg-[#F2F4F3]"/> غير مخصص</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-[#3478BB]"/> رجال</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-[#C85A85]"/> سيدات</span>
        <span className="mr-auto font-bold text-[#315456]">رجال: {assignedMale} · سيدات: {assignedFemale} · الإجمالي: {seats.length}</span>
      </div>
      <div className="space-y-4 overflow-x-auto">
        {partitions.map((part) => (
          <section key={part.number} className="min-w-fit rounded-md border border-[#E8ECE8] p-3">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#193B3C]">التقسيم {part.number} · {part.name}</span>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => assignPartition(part.number, "MALE")} className="border border-[#3478BB]/30 px-2 py-1 text-[10px] font-semibold text-[#3478BB] hover:bg-[#3478BB]/10">تخصيص للرجال</button>
                <button type="button" onClick={() => assignPartition(part.number, "FEMALE")} className="border border-[#C85A85]/30 px-2 py-1 text-[10px] font-semibold text-[#C85A85] hover:bg-[#C85A85]/10">تخصيص للسيدات</button>
                <button type="button" onClick={() => assignPartition(part.number, null)} className="border border-[#DDE5E1] px-2 py-1 text-[10px] font-semibold text-[#718788] hover:bg-[#F6F8F6]">مسح</button>
              </div>
            </div>
            <div className="space-y-2">
              {rows.map((rowNumber) => {
                const rowSeats = seats.filter((seat) => seat.partitionNumber === part.number && seat.rowNumber === rowNumber).sort((a, b) => a.seatIndex - b.seatIndex);
                if (!rowSeats.length) return null;
                return <div key={rowNumber} className="flex items-center gap-2">
                  <span className="w-12 shrink-0 text-right text-[10px] text-[#829495]">صف {rowNumber}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {rowSeats.map((seat) => {
                      const gender = currentAssignment(value, seat);
                      const style = gender === "MALE" ? "border-[#285F95] bg-[#3478BB] text-white" : gender === "FEMALE" ? "border-[#A9436B] bg-[#C85A85] text-white" : "border-[#DDE5E1] bg-[#F2F4F3] text-[#315456] hover:border-[#08777B]";
                      return <button key={seat.seatNumber} type="button" onClick={() => assignSeat(seat)} aria-label={`مقعد ${seat.seatNumber}: ${gender || "غير مخصص"}`} title={`مقعد ${seat.seatNumber} — ${gender || "غير مخصص"}`} className={`h-9 min-w-12 rounded-sm border px-1 text-[10px] font-mono font-semibold transition-colors ${style}`}>{seat.seatNumber}</button>;
                    })}
                  </div>
                </div>;
              })}
            </div>
          </section>
        ))}
      </div>
      {(!assignedMale || !assignedFemale) ? <p className="text-xs font-semibold text-[#A9822B]">خصص مقعدًا واحدًا على الأقل لكل من الرجال والسيدات قبل إنشاء الفعالية.</p> : null}
    </div>
  );
}
