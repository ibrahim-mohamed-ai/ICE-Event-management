"use client";
import * as React from "react";
import Link from "next/link";
import {ChevronLeft,ChevronRight,CalendarDays,RotateCcw,LoaderCircle} from "lucide-react";
import {SiteHeader} from "@/components/site-header";
import {SiteFooter} from "@/components/site-footer";
import {EVENT_CATEGORIES,categoryColor} from "@/lib/event-categories";
import {apiUrl} from "@/lib/api-url";

type CalendarEvent={id:string;title:string;category:string|null;location:string|null;startDate:string;endDate:string|null};
const weekdays=["السبت","الأحد","الإثنين","الثلاثاء","الأربعاء","الخميس","الجمعة"];
const monthNames=["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
function textColor(category:string|null){
 const color=categoryColor(category);
 return color==="#D3A23B"||color==="#D98C3E"||color==="#C09A37"?"gold":color==="#9073B6"?"purple":color==="#5489C5"||color==="#268AA0"?"blue":"teal";
}
export default function CalendarPage(){
 const now=new Date();
 const [month,setMonth]=React.useState(new Date(now.getFullYear(),now.getMonth(),1));
 const [events,setEvents]=React.useState<CalendarEvent[]>([]);
 const [activeCategories,setActiveCategories]=React.useState<string[]>(EVENT_CATEGORIES.map(c=>c.name));
 const [loading,setLoading]=React.useState(true);
 const [error,setError]=React.useState("");
 const year=month.getFullYear(),monthIndex=month.getMonth();
 const days=new Date(year,monthIndex+1,0).getDate();
 const offset=(new Date(year,monthIndex,1).getDay()+1)%7;
 const cells=Array.from({length:offset+days},(_,i)=>i<offset?null:i-offset+1);
 React.useEffect(()=>{
  let active=true;const controller=new AbortController();
  fetch(apiUrl("/events/public?page=1&limit=100"),{signal:controller.signal,cache:"no-store"})
   .then(async response=>{if(!response.ok)throw new Error("تعذر تحميل أحداث التقويم من الخادم.");return response.json();})
   .then((result:{data?:CalendarEvent[]})=>{if(active)setEvents(Array.isArray(result.data)?result.data:[]);})
   .catch(err=>{if(active&&!controller.signal.aborted)setError(err instanceof Error?err.message:"حدث خطأ أثناء تحميل التقويم.");})
   .finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;controller.abort();};
 },[]);
 const eventsForDay=(day:number)=>events.filter(e=>{const d=new Date(e.startDate);return d.getFullYear()===year&&d.getMonth()===monthIndex&&d.getDate()===day;}).filter(e=>!e.category||activeCategories.includes(e.category));
 const move=(delta:number)=>setMonth(new Date(year,monthIndex+delta,1));
 const toggle=(name:string)=>setActiveCategories(current=>current.includes(name)?current.filter(x=>x!==name):[...current,name]);
 const reset=()=>{setMonth(new Date(now.getFullYear(),now.getMonth(),1));setActiveCategories(EVENT_CATEGORIES.map(c=>c.name));};
 return <><SiteHeader/><main className="min-h-[75vh] bg-[#F5F7F6]">
  <div className="mx-auto max-w-[1500px] px-4 py-10 lg:px-8"><div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
   <section className="min-w-0">
    <div className="flex flex-wrap items-end justify-between gap-5"><div><div className="eyebrow">OUST · CAMPUS LIFE</div><h1 className="mt-3 text-4xl font-black text-[#193B3C]">التقويم الجامعي</h1><p className="mt-3 text-sm text-[#718788]">كل ما يحدث في الجامعة، في مكان واحد. خطط ليومك وكن جزءًا من الحدث.</p></div><button type="button" onClick={reset} className="border border-[#DDE5E1] bg-white px-4 py-3 text-xs font-bold text-[#315456]"><RotateCcw size={14} className="ml-2 inline"/>إعادة ضبط</button></div>
    <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border border-[#DDE5E1] bg-white p-5"><h2 className="text-2xl font-extrabold text-[#193B3C]">{monthNames[monthIndex]} {year}</h2><div className="flex items-center gap-2"><button aria-label="الشهر السابق" onClick={()=>move(-1)} className="border border-[#DDE5E1] p-2.5 text-[#315456] hover:bg-[#EAF2EF]"><ChevronRight size={17}/></button><button aria-label="الشهر التالي" onClick={()=>move(1)} className="border border-[#DDE5E1] p-2.5 text-[#315456] hover:bg-[#EAF2EF]"><ChevronLeft size={17}/></button><button onClick={()=>setMonth(new Date(now.getFullYear(),now.getMonth(),1))} className="border border-[#DDE5E1] px-4 py-2.5 text-xs font-bold">اليوم</button></div></div>
    {error?<div role="alert" className="mt-3 border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>:null}
    {loading?<div className="flex min-h-64 items-center justify-center text-sm text-[#718788]"><LoaderCircle className="ml-2 animate-spin"/> جاري تحميل التقويم...</div>:<>
     <div className="mt-1 grid grid-cols-7 border-r border-t border-[#DDE5E1] bg-[#F9FAF9]">{weekdays.map(day=><div key={day} className="border-b border-l border-[#DDE5E1] px-2 py-4 text-center text-xs font-bold text-[#829495]">{day}</div>)}{cells.map((day,i)=><div key={i} className="calendar-cell min-w-0 p-2">{day?<><div className="mb-2 flex justify-end"><span className={"flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold "+(day===now.getDate()&&monthIndex===now.getMonth()&&year===now.getFullYear()?"bg-[#08777B] text-white":"text-[#4C6667]")}>{day}</span></div><div className="space-y-1.5">{eventsForDay(day).map(event=><Link key={event.id} href={"/events/"+event.id} className={"calendar-event block "+textColor(event.category)}><div className="truncate font-bold">{event.title}</div><div className="text-[10px] opacity-70">{new Date(event.startDate).toLocaleTimeString("ar-EG",{hour:"2-digit",minute:"2-digit"})}</div></Link>)}</div></>:null}</div>)}</div>
    </>}
    <p className="mt-4 text-[11px] text-[#849392]">التقويم يعرض الفعاليات المنشورة من منصة ICE.</p>
   </section>
   <aside className="space-y-5">
    <div className="ice-card p-5"><div className="text-[11px] font-bold tracking-[.15em] text-[#C39A3B]">OUST CALENDAR</div><h2 className="mt-2 text-xl font-extrabold text-[#193B3C]">مساحاتك على الحياة الجامعية</h2><p className="mt-2 text-xs leading-6 text-[#829495]">تابع الأنشطة والفعاليات القادمة واختر ما يناسب اهتماماتك.</p><div className="mt-4 border-t border-[#EEF1EE] pt-4"><div className="text-2xl font-black text-[#193B3C]">{events.length}</div><div className="text-[10px] text-[#829495]">فعالية منشورة</div></div></div>
    <div className="ice-card p-5"><h3 className="text-sm font-extrabold text-[#193B3C]">تصنيفات الأحداث</h3><div className="mt-5 space-y-4">{EVENT_CATEGORIES.map(c=><label key={c.name} className="flex cursor-pointer items-center justify-between gap-3 text-xs text-[#315456]"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{backgroundColor:c.color}}/>{c.name}</span><input type="checkbox" checked={activeCategories.includes(c.name)} onChange={()=>toggle(c.name)} className="accent-[#08777B]"/></label>)}</div><button onClick={()=>setActiveCategories(EVENT_CATEGORIES.map(c=>c.name))} className="mt-6 w-full border border-[#DDE5E1] py-2.5 text-xs font-bold text-[#08777B]">تحديد الكل</button></div>
    <div className="ice-card p-5"><h3 className="text-sm font-extrabold text-[#193B3C]">روابط سريعة</h3><Link href="/events" className="mt-4 block text-xs font-bold text-[#08777B]">قائمة الفعاليات ←</Link></div>
   </aside>
  </div></div>
 </main><SiteFooter/></>;
}
