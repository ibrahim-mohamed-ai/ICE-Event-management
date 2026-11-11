import Link from "next/link";
import {ArrowRight,CalendarPlus} from "lucide-react";
export default function NewEventPage(){return <div className="mx-auto max-w-3xl space-y-6">
 <Link href="/admin/events" className="inline-flex items-center gap-2 text-xs font-bold text-[#08777B]"><ArrowRight size={15}/> العودة للفعاليات</Link>
 <div><div className="eyebrow">CREATE EVENT</div><h1 className="mt-3 text-3xl font-black text-[#193B3C]">إنشاء فعالية جديدة</h1><p className="mt-2 text-sm text-[#718788]">ابدأ بتحديد المعلومات الأساسية للفعالية.</p></div>
 <div className="ice-card p-6"><div className="flex items-center gap-3"><CalendarPlus className="text-[#C39A3B]" size={23}/><h2 className="font-extrabold text-[#193B3C]">نموذج إنشاء الفعالية</h2></div><p className="mt-4 text-sm leading-8 text-[#718788]">ستتم إضافة نموذج الإنشاء الفعلي بعد نقل DTOs وخدمة الأحداث، حتى يكون الحفظ متصلًا بقاعدة بيانات ICE المستقلة وليس ببيانات ICPC.</p><div className="mt-6 grid gap-3 sm:grid-cols-2"><div className="h-11 border border-dashed border-[#DDE5E1] bg-[#FAFBFA]"/><div className="h-11 border border-dashed border-[#DDE5E1] bg-[#FAFBFA]"/><div className="h-11 border border-dashed border-[#DDE5E1] bg-[#FAFBFA] sm:col-span-2"/></div><div className="mt-6 bg-[#F8F3E7] p-3 text-xs leading-6 text-[#8B6B2A]">نموذج توضيحي مؤقت — زر الحفظ غير مفعّل في هذه المرحلة.</div></div>
</div>}
