"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, LoaderCircle, Save } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { VenueLayoutEditor, createDefaultVenueLayout, type VenueLayoutData } from "@/components/venue-layout-editor";

type VenueTemplate = {
  id: string;
  name: string;
  description: string | null;
  notes: string | null;
  isActive: boolean;
  hasSeatLayout: boolean;
  partitionCount: number;
  layoutData: VenueLayoutData | null;
  _count?: { events: number };
};

export default function EditVenuePage() {
  const params = useParams();
  const router = useRouter();
  const id = String(params.id || "");
  const [venue, setVenue] = React.useState<VenueTemplate | null>(null);
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [isActive, setIsActive] = React.useState(true);
  const [hasSeatLayout, setHasSeatLayout] = React.useState(true);
  const [layout, setLayout] = React.useState<VenueLayoutData>(createDefaultVenueLayout());
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [saved, setSaved] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    apiFetch<{ data: VenueTemplate }>("/admin/venues/" + id)
      .then((response) => {
        if (!active) return;
        const item = response.data;
        setVenue(item);
        setName(item.name || "");
        setDescription(item.description || "");
        setNotes(item.notes || "");
        setIsActive(item.isActive);
        setHasSeatLayout(item.hasSeatLayout);
        setLayout(item.layoutData || createDefaultVenueLayout(item.partitionCount || 1));
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "تعذر تحميل قالب القاعة.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) { setError("اسم القاعة مطلوب."); return; }
    if (hasSeatLayout && (!layout.partitionCount || !layout.rowCount || !layout.seatsPerPartitionRow)) {
      setError("تأكد من إعداد تقسيم واحد وصف واحد ومقعد واحد على الأقل.");
      return;
    }
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
        notes: notes.trim() || undefined,
        isActive,
        hasSeatLayout,
        partitionCount: hasSeatLayout ? layout.partitionCount : 1,
        layoutData: hasSeatLayout ? layout : null,
      };
      const response = await apiFetch<{ data: VenueTemplate }>("/admin/venues/" + id, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setVenue(response.data || { ...venue!, ...payload });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر حفظ تعديلات القاعة.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex min-h-64 items-center justify-center text-sm text-[#718788]"><LoaderCircle size={18} className="ml-2 animate-spin"/> جاري تحميل قالب القاعة...</div>;

  if (!venue && error) return <div className="space-y-4"><Link href="/admin/venues" className="inline-flex items-center gap-2 text-xs font-bold text-[#08777B]"><ArrowRight size={15}/> العودة للقاعات</Link><div role="alert" className="border border-red-200 bg-red-50 p-4 text-xs text-red-700">{error}</div></div>;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link href="/admin/venues" className="inline-flex items-center gap-2 text-xs font-bold text-[#08777B]"><ArrowRight size={15}/> العودة للقاعات</Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><div className="eyebrow">VENUE / TEMPLATE DESIGNER</div><h1 className="mt-3 text-3xl font-black text-[#193B3C]">تعديل قالب القاعة</h1><p className="mt-2 text-sm text-[#718788]">{venue?.name} · {venue?._count?.events || 0} فعاليات مرتبطة</p></div>
        <span className={"px-3 py-2 text-[10px] font-bold "+(isActive?"bg-[#E7F3EF] text-[#217B68]":"bg-[#F0F1EF] text-[#667773]")}>{isActive?"قالب نشط":"قالب معطل"}</span>
      </div>

      <form onSubmit={save} className="space-y-6">
        <section className="ice-card space-y-5 p-6">
          <h2 className="text-sm font-extrabold text-[#193B3C]">بيانات القاعة</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block"><span className="text-xs font-bold text-[#315456]">اسم القاعة *</span><input required maxLength={160} value={name} onChange={(event)=>setName(event.target.value)} className="mt-2 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-sm text-[#193B3C] outline-none focus:border-[#08777B]"/></label>
            <label className="block"><span className="text-xs font-bold text-[#315456]">ملاحظات الموقع</span><input value={notes} onChange={(event)=>setNotes(event.target.value)} className="mt-2 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-sm text-[#193B3C] outline-none focus:border-[#08777B]" placeholder="المبنى، الدور، تعليمات الدخول..."/></label>
          </div>
          <label className="block"><span className="text-xs font-bold text-[#315456]">وصف القاعة</span><textarea rows={3} value={description} onChange={(event)=>setDescription(event.target.value)} className="mt-2 w-full border border-[#DDE5E1] bg-white p-3 text-sm text-[#193B3C] outline-none focus:border-[#08777B]"/></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center justify-between border border-[#DDE5E1] p-4"><span><strong className="block text-xs text-[#193B3C]">تفعيل القالب</strong><span className="mt-1 block text-[10px] text-[#829495]">القالب المعطل لن يظهر عند إنشاء الفعاليات.</span></span><input type="checkbox" checked={isActive} onChange={(event)=>setIsActive(event.target.checked)} className="h-4 w-4 accent-[#08777B]"/></label>
            <label className="flex items-center justify-between border border-[#DDE5E1] p-4"><span><strong className="block text-xs text-[#193B3C]">مخطط المقاعد</strong><span className="mt-1 block text-[10px] text-[#829495]">يمكن استخدام القاعة كموقع فقط.</span></span><input type="checkbox" checked={hasSeatLayout} onChange={(event)=>setHasSeatLayout(event.target.checked)} className="h-4 w-4 accent-[#08777B]"/></label>
          </div>
        </section>

        {hasSeatLayout ? <section className="ice-card p-6"><VenueLayoutEditor value={layout} onChange={setLayout}/></section>
          : <div className="border border-[#E8D7B1] bg-[#FBF4E5] p-4 text-xs leading-6 text-[#8B6B2A]">سيتم الاحتفاظ بالقاعة كمكان بدون مخطط مقاعد. الفعاليات المرتبطة ستتحدث تلقائيًا وفق إعدادات القاعة عند الحفظ.</div>}

        {error ? <div role="alert" className="border border-red-200 bg-red-50 p-4 text-xs leading-6 text-red-700">{error}</div> : null}
        {saved ? <div role="status" className="flex items-center gap-2 border border-[#C7E5D9] bg-[#EEF8F3] p-4 text-xs font-bold text-[#217B68]"><CheckCircle2 size={16}/> تم حفظ تحديثات القاعة بنجاح.</div> : null}

        <div className="flex flex-wrap justify-between gap-3 border-t border-[#E8ECE8] pt-5">
          <button type="button" onClick={()=>router.push("/admin/venues")} className="border border-[#DDE5E1] px-5 py-3 text-xs font-bold text-[#718788]">العودة للقائمة</button>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 bg-[#073F40] px-6 py-3 text-xs font-bold text-white disabled:opacity-50">{saving?<LoaderCircle size={16} className="animate-spin"/>:<Save size={16}/>} حفظ التعديلات</button>
        </div>
      </form>
    </div>
  );
}
