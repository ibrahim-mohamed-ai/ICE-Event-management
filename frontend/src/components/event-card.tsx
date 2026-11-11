import Link from "next/link";
import {CalendarDays,MapPin,ArrowUpLeft} from "lucide-react";

export type EventCardData = {
  id: string;
  title: string;
  description: string;
  location: string;
  date: string;
  time: string;
  category: string;
  color: "gold" | "teal" | "blue" | "purple";
  coverImage?: string | null;
  featured?: boolean;
};

export function EventCard({event}:{event:EventCardData}){
 const bar=event.color==="gold"?"bg-[#D6A943]":event.color==="teal"?"bg-[#08777B]":event.color==="blue"?"bg-[#5489C5]":"bg-[#9073B6]";
 return <article className="ice-card group flex h-full flex-col overflow-hidden transition duration-300 hover:-translate-y-1 hover:shadow-soft">
  {event.coverImage ? <Link href={"/events/"+event.id} className="block h-48 overflow-hidden bg-[#EAF2EF]"><img src={event.coverImage} alt={event.title} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"/></Link> : <div className={"h-1.5 w-full "+bar}/>}
  <div className="flex flex-1 flex-col p-6">
   <div className="flex items-center justify-between gap-3"><span className="text-[11px] font-bold text-[#08777B]">{event.category}</span>{event.featured?<span className="bg-[#F8F0DC] px-2 py-1 text-[10px] font-bold text-[#A77A20]">فعالية مميزة</span>:null}</div>
   <h3 className="mt-5 text-xl font-extrabold leading-8 text-[#193B3C]">{event.title}</h3><p className="mt-3 flex-1 text-sm leading-7 text-[#718788]">{event.description}</p>
   <div className="mt-6 space-y-2 border-t border-[#E8ECE8] pt-4 text-xs text-[#607879]"><div className="flex items-center gap-2"><CalendarDays size={15}/>{new Date(event.date+"T12:00:00").toLocaleDateString("ar-EG",{day:"numeric",month:"long",year:"numeric"})} · {event.time}</div><div className="flex items-center gap-2"><MapPin size={15}/>{event.location}</div></div>
   <Link href={"/events/"+event.id} className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-[#08777B] transition group-hover:gap-3">تفاصيل الفعالية <ArrowUpLeft size={16}/></Link>
  </div>
 </article>;
}
