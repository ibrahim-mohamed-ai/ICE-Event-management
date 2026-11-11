"use client";

import * as React from "react";
import { Armchair, Info, LayoutGrid } from "lucide-react";

export type VenueLayoutData = {
  partitionCount: number;
  seatsPerPartitionRow: number;
  rowCount: number;
  isIrregular?: boolean;
  partitions: Array<{ id: string; partitionNumber: number; name?: string; order: number }>;
  rows?: Array<{
    rowNumber: number;
    seatsByPartition?: Record<string, number>;
    gapsByPartition?: Record<string, number[]>;
  }>;
};

type Props = {
  value: VenueLayoutData;
  onChange: (value: VenueLayoutData) => void;
};

export function createDefaultVenueLayout(
  partitionCount = 3,
  rowCount = 6,
  seatsPerPartitionRow = 7,
): VenueLayoutData {
  return {
    partitionCount,
    rowCount,
    seatsPerPartitionRow,
    isIrregular: false,
    partitions: Array.from({ length: partitionCount }, (_, index) => ({
      id: String(index + 1),
      partitionNumber: index + 1,
      name: "Section " + (index + 1),
      order: index,
    })),
    rows: Array.from({ length: rowCount }, (_, index) => ({ rowNumber: index + 1 })),
  };
}

export function VenueLayoutEditor({ value, onChange }: Props) {
  const partitions = React.useMemo(
    () => Array.from({ length: Math.max(1, value.partitionCount) }, (_, index) => index + 1),
    [value.partitionCount],
  );
  const rows = React.useMemo(
    () => Array.from({ length: Math.max(1, value.rowCount) }, (_, index) => index + 1),
    [value.rowCount],
  );

  const getRow = (rowNumber: number) =>
    value.rows?.find((item) => item.rowNumber === rowNumber);

  const getSeatCount = (rowNumber: number, partitionNumber: number) => {
    const saved = getRow(rowNumber)?.seatsByPartition?.[String(partitionNumber)];
    return typeof saved === "number" ? saved : value.seatsPerPartitionRow;
  };

  const getGaps = (rowNumber: number, partitionNumber: number) =>
    getRow(rowNumber)?.gapsByPartition?.[String(partitionNumber)] || [];

  const updatePartitionName = (partitionNumber: number, name: string) => {
    const updated = value.partitions.map((partition) =>
      partition.partitionNumber === partitionNumber ? { ...partition, name } : partition
    );
    onChange({ ...value, partitions: updated });
  };

  const updateRow = (
    rowNumber: number,
    partitionNumber: number,
    patch: { seatCount?: number; gaps?: number[] },
  ) => {
    const previous = getRow(rowNumber) || { rowNumber };
    const nextRow = { ...previous };
    if (patch.seatCount !== undefined) {
      nextRow.seatsByPartition = {
        ...(previous.seatsByPartition || {}),
        [String(partitionNumber)]: patch.seatCount,
      };
    }
    if (patch.gaps !== undefined) {
      const gapsByPartition = { ...(previous.gapsByPartition || {}) };
      if (patch.gaps.length) gapsByPartition[String(partitionNumber)] = patch.gaps;
      else delete gapsByPartition[String(partitionNumber)];
      nextRow.gapsByPartition = gapsByPartition;
    }
    const nextRows = (value.rows || []).filter((item) => item.rowNumber !== rowNumber);
    nextRows.push(nextRow);
    nextRows.sort((a, b) => a.rowNumber - b.rowNumber);
    onChange({ ...value, isIrregular: true, rows: nextRows });
  };

  const toggleGap = (rowNumber: number, partitionNumber: number, seatIndex: number) => {
    const current = getGaps(rowNumber, partitionNumber);
    const next = current.includes(seatIndex)
      ? current.filter((seat) => seat !== seatIndex)
      : [...current, seatIndex].sort((a, b) => a - b);
    updateRow(rowNumber, partitionNumber, { gaps: next });
  };

  const resetIrregular = () => {
    onChange({
      ...value,
      isIrregular: false,
      rows: rows.map((rowNumber) => ({ rowNumber })),
    });
  };

  const totalSeats = rows.reduce((sum, rowNumber) =>
    sum + partitions.reduce((rowSum, partitionNumber) =>
      rowSum + getSeatCount(rowNumber, partitionNumber) - getGaps(rowNumber, partitionNumber).length,
    0), 0);

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#193B3C]"><LayoutGrid size={17} className="text-[#C39A3B]"/> مخطط القاعة المرئي</h2>
          <p className="mt-1 text-xs leading-6 text-[#829495]">عدّل عدد المقاعد في كل صف وتقسيم، واضغط على المقعد لتحويله إلى ممر أو مساحة فارغة.</p>
        </div>
        <button type="button" onClick={resetIrregular} className="border border-[#DDE5E1] px-3 py-2 text-[10px] font-bold text-[#718788]">إعادة المخطط الأساسي</button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className="text-[11px] font-bold text-[#526B6B]">عدد التقسيمات</span><input type="number" min={1} max={12} value={value.partitionCount} onChange={(event) => {
          const next = Math.max(1, Math.min(12, Number(event.target.value) || 1));
          const nextPartitions = Array.from({ length: next }, (_, index) => {
            const existing = value.partitions.find((item) => item.partitionNumber === index + 1);
            return existing || { id: String(index + 1), partitionNumber: index + 1, name: "Section " + (index + 1), order: index };
          });
          onChange({ ...value, partitionCount: next, partitions: nextPartitions, rows: (value.rows || []).map((row) => ({
            ...row,
            seatsByPartition: Object.fromEntries(Object.entries(row.seatsByPartition || {}).filter(([key]) => Number(key) <= next)),
            gapsByPartition: Object.fromEntries(Object.entries(row.gapsByPartition || {}).filter(([key]) => Number(key) <= next)),
          })) });
        }} className="mt-2 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-sm text-[#193B3C]"/></label>
        <label className="block"><span className="text-[11px] font-bold text-[#526B6B]">عدد الصفوف</span><input type="number" min={1} max={60} value={value.rowCount} onChange={(event) => {
          const next = Math.max(1, Math.min(60, Number(event.target.value) || 1));
          onChange({ ...value, rowCount: next, rows: (value.rows || []).filter((row) => row.rowNumber <= next) });
        }} className="mt-2 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-sm text-[#193B3C]"/></label>
        <label className="block"><span className="text-[11px] font-bold text-[#526B6B]">المقاعد الافتراضية لكل صف / تقسيم</span><input type="number" min={1} max={80} value={value.seatsPerPartitionRow} onChange={(event) => onChange({ ...value, seatsPerPartitionRow: Math.max(1, Math.min(80, Number(event.target.value) || 1)) })} className="mt-2 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-sm text-[#193B3C]"/></label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="bg-[#EAF2EF] p-4"><div className="text-2xl font-black text-[#08777B]">{totalSeats.toLocaleString("en-US")}</div><div className="mt-1 text-[10px] text-[#718788]">إجمالي المقاعد الفعلية</div></div>
        <div className="bg-[#F8F3E7] p-4"><div className="text-2xl font-black text-[#A9822B]">{value.partitionCount}</div><div className="mt-1 text-[10px] text-[#718788]">تقسيمات القاعة</div></div>
        <div className="bg-[#F6F8F6] p-4"><div className="text-2xl font-black text-[#193B3C]">{rows.length}</div><div className="mt-1 text-[10px] text-[#718788]">صفوف المقاعد</div></div>
      </div>

      <div className="rounded-xl border border-[#DDE5E1] bg-[#F8FAF8] p-4">
        <div className="mx-auto max-w-3xl rounded-t-[50%] border border-[#DDE5E1] bg-white py-3 text-center text-[10px] font-black tracking-[.25em] text-[#829495]">STAGE / FRONT</div>
        <div className="mt-5 space-y-4 overflow-x-auto pb-2">
          {rows.map((rowNumber) => (
            <div key={rowNumber} className="flex min-w-[560px] items-center gap-3">
              <div className="w-14 shrink-0 text-center text-[10px] font-bold text-[#829495]">ROW {rowNumber}</div>
              <div className="flex min-w-0 flex-1 justify-center gap-3">
                {partitions.map((partitionNumber) => {
                  const seatCount = getSeatCount(rowNumber, partitionNumber);
                  const gaps = getGaps(rowNumber, partitionNumber);
                  return <div key={partitionNumber} className="min-w-0 flex-1 rounded-lg border border-[#E1E9E4] bg-white p-2">
                    <div className="mb-2 text-center text-[9px] font-bold text-[#829495]">P{partitionNumber}</div>
                    <div className="flex flex-wrap justify-center gap-1">
                      {Array.from({ length: seatCount }, (_, index) => index + 1).map((seatIndex) => {
                        const gap = gaps.includes(seatIndex);
                        const seatNumber = String(partitionNumber) + String(seatIndex) + String(rowNumber).padStart(2, "0");
                        return <button key={seatIndex} type="button" onClick={() => toggleGap(rowNumber, partitionNumber, seatIndex)}
                          aria-label={gap ? "إعادة المقعد " + seatNumber : "تحويل المقعد " + seatNumber + " إلى ممر"}
                          title={gap ? "اضغط لإعادة المقعد " + seatNumber : "اضغط لتحويله إلى ممر"}
                          className={"flex h-7 min-w-7 items-center justify-center rounded-sm border px-1 text-[9px] font-bold transition " + (gap ? "border-dashed border-[#C39A3B] bg-[#F8F3E7] text-[#A9822B]" : "border-[#C7DCD3] bg-[#DCEAE4] text-[#3E7466] hover:border-[#08777B] hover:bg-[#C9E3D8]")}>
                          {gap ? "·" : seatIndex}
                        </button>;
                      })}
                    </div>
                    <label className="mt-2 flex items-center gap-2 text-[9px] text-[#829495]">المقاعد في الصف
                      <input type="number" min={0} max={80} value={seatCount} onChange={(event) => updateRow(rowNumber, partitionNumber, { seatCount: Math.max(0, Math.min(80, Number(event.target.value) || 0)) })} className="h-7 w-14 border border-[#DDE5E1] bg-white px-1 text-center text-[10px] text-[#315456]"/>
                    </label>
                  </div>;
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap justify-center gap-4 border-t border-[#E4EAE6] pt-4 text-[10px] text-[#718788]">
          <span className="flex items-center gap-2"><i className="h-3 w-3 bg-[#DCEAE4]"/> مقعد متاح</span>
          <span className="flex items-center gap-2"><i className="h-3 w-3 border border-dashed border-[#C39A3B] bg-[#F8F3E7]"/> ممر / مساحة فارغة</span>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-md border border-[#E8D7B1] bg-[#FBF4E5] p-3 text-[10px] leading-6 text-[#8B6B2A]">
        <Info size={14} className="mt-0.5 shrink-0"/> أرقام المقاعد تتبع التقسيم ثم رقم المقعد ثم الصف. التغييرات المرئية هنا هي نفسها التي سيتم حفظها واستخدامها عند توزيع المقاعد.
      </div>
    </section>
  );
}
