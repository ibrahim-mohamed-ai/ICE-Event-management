"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle, Save } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { VenueLayoutEditor, createDefaultVenueLayout, type VenueLayoutData } from "@/components/venue-layout-editor";

export default function NewVenuePage() {
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [hasSeatLayout, setHasSeatLayout] = React.useState(true);
  const [layout, setLayout] = React.useState<VenueLayoutData>(createDefaultVenueLayout());
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (!name.trim()) { setError("اسم القاعة مطلوب."); return; }
    if (hasSeatLayout && (!layout.partitionCount || !layout.rowCount || !layout.seatsPerPartitionRow)) {
      setError("تأكد من إعداد تقسيم واحد وصف واحد ومقعد واحد على الأقل.");
      return;
    }
    setBusy(true);
    try {
      await apiFetch("/admin/venues", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          notes: notes.trim() || undefined,
          hasSeatLayout,
          partitionCount: hasSeatLayout ? layout.partitionCount : 1,
          layoutData: hasSeatLayout ? layout : null,
        }),
      });
      router.push("/admin/venues");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر إنشاء قالب القاعة.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link href="/admin/venues" className="inline-flex items-center gap-2 text-xs font-bold text-[#08777B]"><ArrowRight size={15}/> العودة للقاعات</Link>
      <div><div className="eyebrow">VENUE DESIGNER</div><h1 className="mt-3 text-3xl font-black text-[#193B3C]">إنشاء قالب قاعة</h1><p className="mt-2 text-sm text-[#718788]">أنشئ قالبًا قابلًا لإعادة الاستخدام، وحدد مخطط المقاعد والتقسيمات والممرات بصورة مرئية.</p></div>

      <form onSubmit={submit} className="space-y-6">
        <section className="ice-card space-y-5 p-6">
          <h2 className="text-sm font-extrabold text-[#193B3C]">بيانات القاعة</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block"><span className="text-xs font-bold text-[#315456]">اسم القاعة *</span><input required maxLength={160} value={name} onChange={(event)=>setName(event.target.value)} className="mt-2 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-sm text-[#193B3C] outline-none focus:border-[#08777B]" placeholder="مثال: Main Auditorium"/></label>
            <label className="block"><span className="text-xs font-bold text-[#315456]">ملاحظات الموقع</span><input value={notes} onChange={(event)=>setNotes(event.target.value)} className="mt-2 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-sm text-[#193B3C] outline-none focus:border-[#08777B]" placeholder="المبنى، الدور، تعليمات الدخول..."/></label>
          </div>
          <label className="block"><span className="text-xs font-bold text-[#315456]">وصف القاعة</span><textarea rows={3} value={description} onChange={(event)=>setDescription(event.target.value)} className="mt-2 w-full border border-[#DDE5E1] bg-white p-3 text-sm text-[#193B3C] outline-none focus:border-[#08777B]" placeholder="وصف مختصر للقاعة وموقعها..."/></label>
          <label className="flex items-center justify-between border border-[#DDE5E1] p-4"><span><strong className="block text-xs text-[#193B3C]">تفعيل مخطط المقاعد</strong><span className="mt-1 block text-[10px] text-[#829495]">يمكنك إنشاء قاعة كموقع فقط دون تخصيص مقاعد.</span></span><input type="checkbox" checked={hasSeatLayout} onChange={(event)=>setHasSeatLayout(event.target.checked)} className="h-4 w-4 accent-[#08777B]"/></label>
        </section>

        {hasSeatLayout ? <section className="ice-card p-6"><VenueLayoutEditor value={layout} onChange={setLayout}/></section>
          : <div className="border border-[#E8D7B1] bg-[#FBF4E5] p-4 text-xs leading-6 text-[#8B6B2A]">سيتم إنشاء القاعة كمكان بدون مخطط مقاعد.</div>}

        {error ? <div role="alert" className="border border-red-200 bg-red-50 p-4 text-xs leading-6 text-red-700">{error}</div> : null}
        <div className="flex flex-wrap justify-between gap-3 border-t border-[#E8ECE8] pt-5">
          <Link href="/admin/venues" className="border border-[#DDE5E1] px-5 py-3 text-xs font-bold text-[#718788]">إلغاء</Link>
          <button disabled={busy} className="inline-flex items-center gap-2 bg-[#073F40] px-6 py-3 text-xs font-bold text-white disabled:opacity-50">{busy?<LoaderCircle size={16} className="animate-spin"/>:<Save size={16}/>} حفظ قالب القاعة</button>
        </div>
      </form>
    </div>
  );
}
