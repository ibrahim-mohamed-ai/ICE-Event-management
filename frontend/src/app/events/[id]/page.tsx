"use client";
import * as React from "react";
import Link from "next/link";
import {useParams} from "next/navigation";
import {ArrowRight,CalendarDays,MapPin,Clock3,LoaderCircle,Ticket} from "lucide-react";
import {SiteHeader} from "@/components/site-header";
import {SiteFooter} from "@/components/site-footer";
import {apiFetch} from "@/lib/api-client";
type PublicEvent={id:string;title:string;category:string|null;description:string|null;location:string;startDate:string;endDate:string|null;registrationOpenAt:string|null;registrationCloseAt:string|null;registrationFormEnabled:boolean;capacity:number|null;coverImage:string|null};
export default function PublicEventPage(){
 const params=useParams();const id=String(params.id||"");const [event,setEvent]=React.useState<PublicEvent|null>(null);const [loading,setLoading]=React.useState(true);const [error,setError]=React.useState("");
 React.useEffect(()=>{let active=true;apiFetch<{data:PublicEvent}>("/events/public/"+id+"/overview").then(r=>{if(active)setEvent(r.data);}).catch(e=>{if(active)setError(e instanceof Error?e.message:"تعذر تحميل بيانات الفعالية.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[id]);
 return <><SiteHeader/><main className="min-h-[70vh]">
  {loading?<div className="flex min-h-[65vh] items-center justify-center text-sm text-[#718788]"><LoaderCircle size={20} className="ml-2 animate-spin"/> جاري تحميل الفعالية...</div>
  :!event?<div className="mx-auto max-w-4xl px-5 py-24 text-center"><div className="text-sm text-[#9A762D]">{error||"الفعالية غير متاحة."}</div><Link href="/events" className="mt-6 inline-flex items-center gap-2 text-xs font-bold text-[#08777B]"><ArrowRight size={15}/> العودة للفعاليات</Link></div>
  :<>
   <section className="bg-[#073F40] px-5 py-16 text-white lg:px-8"><div className="mx-auto max-w-5xl"><Link href="/events" className="inline-flex items-center gap-2 text-xs font-bold text-[#E6C87D]"><ArrowRight size={15}/> العودة للفعاليات</Link><div className="eyebrow mt-10">{event.category||"ICE / OUST EVENT"}</div><h1 className="mt-4 max-w-4xl text-4xl font-black leading-tight sm:text-5xl">{event.title}</h1><p className="mt-5 max-w-2xl text-sm leading-8 text-white/70">{event.description||"تفاصيل الفعالية ستتوفر قريبًا."}</p></div></section>
   <section className="mx-auto grid max-w-5xl gap-6 px-5 py-14 md:grid-cols-[1fr_320px]"><article className="ice-card p-7"><h2 className="text-xl font-extrabold text-[#193B3C]">عن الفعالية</h2><p className="mt-4 text-sm leading-8 text-[#718788]">{event.description||"تابع هذه الصفحة لمعرفة آخر تفاصيل الفعالية."}</p><div className="mt-8 bg-[#F8F3E7] p-4 text-xs leading-7 text-[#8B6B2A]">معلومات هذه الفعالية منشورة من منصة إدارة ICE.</div></article>
    <aside className="ice-card h-fit p-6"><h2 className="text-lg font-extrabold text-[#193B3C]">تفاصيل الموعد</h2><div className="mt-5 space-y-4 text-sm text-[#607879]"><div className="flex items-center gap-3"><CalendarDays size={17} className="text-[#C39A3B]"/>{new Date(event.startDate).toLocaleDateString("ar-EG",{dateStyle:"full"})}</div><div className="flex items-center gap-3"><Clock3 size={17} className="text-[#C39A3B]"/>{new Date(event.startDate).toLocaleTimeString("ar-EG",{hour:"2-digit",minute:"2-digit"})}</div><div className="flex items-center gap-3"><MapPin size={17} className="text-[#C39A3B]"/>{event.location}</div></div>{event.registrationFormEnabled?<Link href={"/events/"+id+"/register"} className="mt-7 flex w-full items-center justify-center gap-2 bg-[#D6A943] px-5 py-3 text-sm font-bold text-[#073F40] hover:bg-[#E6C87D]"><Ticket size={16}/> التسجيل في الفعالية</Link>:<p className="mt-6 text-xs leading-6 text-[#8A9691]">التسجيل لهذه الفعالية يتم من خلال الدعوات.</p>}</aside>
   </section>
  </>}
 </main><SiteFooter/></>;
}
