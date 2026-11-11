"use client";
import * as React from "react";
import {Search,CalendarDays} from "lucide-react";
import {EventCard, type EventCardData} from "@/components/event-card";
import {apiUrl} from "@/lib/api-url";
import {categoryColor} from "@/lib/event-categories";

type ApiEvent = {
  id:string; title:string; category:string|null; description:string|null; location:string|null;
  startDate:string; endDate:string|null; coverImage:string|null;
  registrationOpenAt:string|null; registrationCloseAt:string|null;
  registrationFormEnabled:boolean;
};
type ApiResponse = {data:ApiEvent[];meta:{page:number;limit:number;total:number;totalPages:number}};

function normalizeEvent(event:ApiEvent){
  const start=new Date(event.startDate);
  return {
    id:event.id,title:event.title,description:event.description||"تفاصيل الفعالية ستتوفر قريبًا.",
    location:event.location||"سيتم الإعلان عن المكان",date:event.startDate.slice(0,10),
    time:start.toLocaleTimeString("ar-EG",{hour:"2-digit",minute:"2-digit"}),
    category:event.category||"فعاليات جامعية",coverImage:event.coverImage,color:(categoryColor(event.category) === "#D3A23B" || categoryColor(event.category) === "#D98C3E" || categoryColor(event.category) === "#C09A37" ? "gold" : categoryColor(event.category) === "#9073B6" ? "purple" : categoryColor(event.category) === "#5489C5" || categoryColor(event.category) === "#268AA0" ? "blue" : "teal") as "gold"|"teal"|"blue"|"purple",
  };
}

export function EventsListing(){
 const [events,setEvents]=React.useState<ApiEvent[]>([]);
 const [search,setSearch]=React.useState("");
 const [query,setQuery]=React.useState("");
 const [loading,setLoading]=React.useState(true);
 const [error,setError]=React.useState("");
 const [total,setTotal]=React.useState(0);
 React.useEffect(()=>{
   let active=true;
   const controller=new AbortController();
   const load=async()=>{
     setLoading(true);setError("");
     try{
       const params=new URLSearchParams({page:"1",limit:"48"});
       if(query.trim())params.set("search",query.trim());
       const response=await fetch(apiUrl("/events/public?"+params.toString()),{signal:controller.signal,cache:"no-store"});
       if(!response.ok)throw new Error(response.status===404?"واجهة الفعاليات العامة غير متاحة في نسخة الـ API الحالية.":"تعذر تحميل الفعاليات من الخادم.");
       const payload=await response.json() as ApiResponse;
       if(!active)return;
       setEvents(Array.isArray(payload.data)?payload.data:[]);
       setTotal(Number(payload.meta?.total)||0);
     }catch(err){
       if(!active||controller.signal.aborted)return;
       setError(err instanceof Error?err.message:"حدث خطأ أثناء تحميل الفعاليات.");
     }finally{if(active)setLoading(false);}
   };
   void load();
   return ()=>{active=false;controller.abort();};
 },[query]);
 const submit=(e:React.FormEvent)=>{e.preventDefault();setQuery(search);};
 return <div>
  <form onSubmit={submit} className="mb-8 flex flex-col gap-3 sm:flex-row">
   <label className="flex min-h-12 flex-1 items-center gap-3 border border-[#DDE5E1] bg-white px-4 text-[#718788]"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحث باسم الفعالية أو المكان..." className="w-full bg-transparent text-sm text-[#193B3C] outline-none placeholder:text-[#9AA7A4]"/></label>
   <button type="submit" className="bg-[#073F40] px-7 py-3 text-sm font-bold text-white hover:bg-[#08777B]">بحث</button>
  </form>
  <div className="mb-6 flex items-center justify-between text-sm text-[#718788]"><span>{loading?"جاري تحميل الفعاليات...":String(total)+" فعالية منشورة"}</span><span className="text-xs">المصدر: قاعدة بيانات ICE</span></div>
  {loading?<div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">{[0,1,2].map(i=><div key={i} className="ice-card h-72 animate-pulse bg-white"><div className="h-1.5 bg-[#EAF2EF]"/><div className="p-6"><div className="h-3 w-24 bg-[#EAF2EF]"/><div className="mt-7 h-6 w-3/4 bg-[#EAF2EF]"/><div className="mt-4 h-3 w-full bg-[#EAF2EF]"/><div className="mt-3 h-3 w-2/3 bg-[#EAF2EF]"/></div></div>)}</div>
  :error?<div className="border border-[#E8D7B1] bg-[#FBF4E5] p-6 text-sm leading-7 text-[#8B6B2A]">{error}<p className="mt-2 text-xs">تأكد أن Backend يعمل وأن NEXT_PUBLIC_API_URL يشير إلى عنوان الـ API الصحيح.</p></div>
  :events.length?<div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">{events.map(event=><EventCard key={event.id} event={normalizeEvent(event)}/>)}</div>
  :<div className="ice-card flex min-h-64 flex-col items-center justify-center p-10 text-center"><CalendarDays size={30} className="text-[#C39A3B]"/><h2 className="mt-5 text-lg font-extrabold text-[#193B3C]">لا توجد فعاليات منشورة حاليًا</h2><p className="mt-2 max-w-md text-sm leading-7 text-[#718788]">ستظهر الفعاليات هنا فور نشرها من لوحة إدارة ICE.</p></div>}
 </div>;
}
