import Link from "next/link";
import {notFound} from "next/navigation";
import {ArrowRight,CalendarDays,MapPin,Clock3} from "lucide-react";
import {SiteHeader} from "@/components/site-header";
import {SiteFooter} from "@/components/site-footer";
import {demoEvents} from "@/lib/demo-data";
export default function EventDetailPage({params}:{params:{id:string}}){
 const event=demoEvents.find(item=>item.id===params.id);
 if(!event) notFound();
 return <><SiteHeader/><main className="min-h-[70vh]">
  <section className="bg-[#073F40] px-5 py-16 text-white lg:px-8"><div className="mx-auto max-w-5xl"><Link href="/events" className="inline-flex items-center gap-2 text-xs font-bold text-[#E6C87D]"><ArrowRight size={15}/> العودة للفعاليات</Link><div className="eyebrow mt-10">{event.category}</div><h1 className="mt-4 max-w-4xl text-4xl font-black leading-tight sm:text-5xl">{event.title}</h1><p className="mt-5 max-w-2xl text-sm leading-8 text-white/70">{event.description}</p></div></section>
  <section className="mx-auto grid max-w-5xl gap-6 px-5 py-14 md:grid-cols-[1fr_320px]"><article className="ice-card p-7"><h2 className="text-xl font-extrabold text-[#193B3C]">عن الفعالية</h2><p className="mt-4 text-sm leading-8 text-[#718788]">{event.description}</p><div className="mt-8 bg-[#F8F3E7] p-4 text-xs leading-7 text-[#8B6B2A]">هذه صفحة توضيحية. سيتم تفعيل التسجيل وإرسال التذاكر الإلكترونية بعد ربط محرك الفعاليات وقاعدة البيانات المستقلة.</div></article>
  <aside className="ice-card h-fit p-6"><h2 className="text-lg font-extrabold text-[#193B3C]">تفاصيل الموعد</h2><div className="mt-5 space-y-4 text-sm text-[#607879]"><div className="flex items-center gap-3"><CalendarDays size={17} className="text-[#C39A3B]"/>{new Date(event.date+"T12:00:00").toLocaleDateString("ar-EG",{dateStyle:"full"})}</div><div className="flex items-center gap-3"><Clock3 size={17} className="text-[#C39A3B]"/>{event.time}</div><div className="flex items-center gap-3"><MapPin size={17} className="text-[#C39A3B]"/>{event.location}</div></div><button disabled className="mt-7 w-full cursor-not-allowed bg-[#DDE5E1] px-5 py-3 text-sm font-bold text-[#718788]">التسجيل قريبًا</button></aside>
  </section>
 </main><SiteFooter/></>;
}
