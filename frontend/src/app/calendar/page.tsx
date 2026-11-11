"use client";
import * as React from "react";
import Link from "next/link";
import {ChevronLeft,ChevronRight,CalendarDays,RotateCcw} from "lucide-react";
import {SiteHeader} from "@/components/site-header";
import {SiteFooter} from "@/components/site-footer";
import {demoEvents,eventCategories} from "@/lib/demo-data";
const weekdays=["السبت","الجمعة","الخميس","الأربعاء","الثلاثاء","الإثنين","الأحد"];
const monthNames=["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
export default function CalendarPage(){
 const [month,setMonth]=React.useState(new Date(2026,10,1));
 const [activeCategories,setActiveCategories]=React.useState(eventCategories.map(c=>c.name));
 const year=month.getFullYear(),monthIndex=month.getMonth(),days=new Date(year,monthIndex+1,0).getDate(),offset=(new Date(year,monthIndex,1).getDay()+1)%7;
 const cells=Array.from({length:offset+days},(_,i)=>i<offset?null:i-offset+1);
 const eventsForDay=(day:number)=>demoEvents.filter(e=>{const d=new Date(e.date+"T12:00:00");return d.getFullYear()===year&&d.getMonth()===monthIndex&&d.getDate()===day;});
 const move=(delta:number)=>setMonth(new Date(year,monthIndex+delta,1));
 const toggle=(name:string)=>setActiveCategories(current=>current.includes(name)?current.filter(x=>x!==name):[...current,name]);
 return <><SiteHeader/><main className="min-h-[75vh] bg-[#F5F7F6]"><div className="mx-auto max-w-[1500px] px-4 py-10 lg:px-8"><div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
  <section className="min-w-0"><div className="flex flex-wrap items-end justify-between gap-5"><div><div className="eyebrow">OUST · CAMPUS LIFE</div><h1 className="mt-3 text-4xl font-black text-[#193B3C]">التقويم الجامعي</h1><p className="mt-3 text-sm text-[#718788]">كل ما يحدث في الجامعة، في مكان واحد. خطط ليومك وكن جزءًا من الحدث.</p></div><button type="button" onClick={()=>setMonth(new Date(2026,10,1))} className="border border-[#DDE5E1] bg-white px-4 py-3 text-xs font-bold text-[#315456]"><RotateCcw size={14} className="ml-2 inline"/>إعادة ضبط</button></div>
   <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border border-[#DDE5E1] bg-white p-5"><h2 className="text-2xl font-extrabold text-[#193B3C]">{monthNames[monthIndex]} {year}</h2><div className="flex items-center gap-2"><button aria-label="الشهر السابق" onClick={()=>move(-1)} className="border border-[#DDE5E1] p-2.5 text-[#315456] hover:bg-[#EAF2EF]"><ChevronRight size={17}/></button><button aria-label="الشهر التالي" onClick={()=>move(1)} className="border border-[#DDE5E1] p-2.5 text-[#315456] hover:bg-[#EAF2EF]"><ChevronLeft size={17}/></button><button onClick={()=>setMonth(new Date(new Date().getFullYear(),new Date().getMonth(),1))} className="border border-[#DDE5E1] px-4 py-2.5 text-xs font-bold">اليوم</button></div></div>
   <div className="mt-1 grid grid-cols-7 border-r border-t border-[#DDE5E1] bg-[#F9FAF9]">{weekdays.map(day=><div key={day} className="border-b border-l border-[#DDE5E1] px-2 py-4 text-center text-xs font-bold text-[#829495]">{day}</div>)}{cells.map((day,i)=><div key={i} className="calendar-cell min-w-0 p-2">{day?<><div className="mb-2 flex justify-end"><span className={"flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold "+(day===new Date().getDate()&&monthIndex===new Date().getMonth()&&year===new Date().getFullYear()?"bg-[#08777B] text-white":"text-[#4C6667]")}>{day}</span></div><div className="space-y-1.5">{eventsForDay(day).filter(e=>activeCategories.includes(e.category)).map(e=><Link key={e.id} href={"/events/"+e.id} className={"calendar-event block "+e.color}><div className="truncate font-bold">{e.title}</div><div className="text-[10px] opacity-70">{e.time}</div></Link>)}</div></>:null}</div>)}</div>
   <p className="mt-4 text-[11px] text-[#849392]">* التقويم يحتوي حاليًا على بيانات عرض توضيحي فقط.</p>
  </section>
  <aside className="space-y-5"><div className="ice-card p-5"><div className="text-[11px] font-bold tracking-[.15em] text-[#C39A3B]">OUST CALENDAR</div><h2 className="mt-2 text-xl font-extrabold text-[#193B3C]">مساحاتك على الحياة الجامعية</h2><p className="mt-2 text-xs leading-6 text-[#829495]">تابع الأنشطة والفعاليات القادمة واختر ما يناسب اهتماماتك.</p></div>
   <div className="ice-card p-5"><h3 className="text-sm font-extrabold text-[#193B3C]">تصنيفات الأحداث</h3><div className="mt-5 space-y-4">{eventCategories.map(c=><label key={c.name} className="flex cursor-pointer items-center justify-between gap-3 text-xs text-[#315456]"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{backgroundColor:c.color}}/>{c.name}</span><input type="checkbox" checked={activeCategories.includes(c.name)} onChange={()=>toggle(c.name)} className="accent-[#08777B]"/></label>)}</div><button onClick={()=>setActiveCategories(eventCategories.map(c=>c.name))} className="mt-6 w-full border border-[#DDE5E1] py-2.5 text-xs font-bold text-[#08777B]">تحديد الكل</button></div>
   <div className="ice-card p-5"><h3 className="text-sm font-extrabold text-[#193B3C]">روابط سريعة</h3><Link href="/events" className="mt-4 block text-xs font-bold text-[#08777B]">قائمة الفعاليات ←</Link></div>
  </aside>
 </div></div></main><SiteFooter/></>;
}
