import Link from "next/link";
import {ArrowDownLeft,ArrowUpLeft,CalendarDays,Lightbulb,Users,Sparkles} from "lucide-react";
import {SiteHeader} from "@/components/site-header";
import {SiteFooter} from "@/components/site-footer";
import {EventCard} from "@/components/event-card";
import {demoEvents} from "@/lib/demo-data";
export default function HomePage(){return <>
 <SiteHeader/>
 <main>
  <section className="site-grid relative overflow-hidden bg-[#073F40] text-white">
   <div className="pointer-events-none absolute -right-28 top-20 h-[520px] w-[520px] rounded-full border border-white/10"/><div className="pointer-events-none absolute -right-12 top-36 h-[390px] w-[390px] rounded-full border border-dashed border-[#D6A943]/35"/>
   <div className="relative mx-auto grid min-h-[620px] max-w-7xl items-center gap-12 px-5 py-20 lg:grid-cols-[1.1fr_.9fr] lg:px-8">
    <div className="order-2 lg:order-1">
     <div className="mb-7 inline-flex items-center gap-3 border border-white/20 px-4 py-2 text-[11px] font-bold tracking-widest text-[#E9D39A]"><span className="h-2 w-2 rounded-full bg-[#D6A943]"/>INNOVATION · CREATIVITY · ENTREPRENEURSHIP</div>
     <h1 className="max-w-3xl text-5xl font-black leading-[1.45] tracking-tight sm:text-6xl lg:text-7xl">من الفكرة<br/><span className="text-[#E6C87D]">إلى التأثير.</span></h1>
     <p className="mt-8 max-w-xl text-base leading-9 text-white/70 sm:text-lg">منصة موحدة لإدارة الفعاليات والأنشطة الجامعية، وتنظيم التجارب التي تحوّل المعرفة إلى فرص حقيقية.</p>
     <div className="mt-10 flex flex-wrap gap-4"><Link href="/events" className="inline-flex items-center gap-3 bg-[#D6A943] px-7 py-4 text-sm font-extrabold text-[#073F40] transition hover:bg-[#E9CB7F]">اكتشف الفعاليات <ArrowUpLeft size={17}/></Link><Link href="/calendar" className="inline-flex items-center gap-3 border border-white/35 px-7 py-4 text-sm font-bold text-white transition hover:bg-white/10">التقويم الجامعي <CalendarDays size={17}/></Link></div>
     <div className="mt-16 flex flex-wrap gap-10 border-t border-white/15 pt-7"><div><div className="text-2xl font-black text-[#E6C87D]">01</div><div className="mt-1 text-xs text-white/55">اكتشف</div></div><div><div className="text-2xl font-black text-[#E6C87D]">02</div><div className="mt-1 text-xs text-white/55">شارك</div></div><div><div className="text-2xl font-black text-[#E6C87D]">03</div><div className="mt-1 text-xs text-white/55">اصنع أثرًا</div></div></div>
    </div>
    <div className="order-1 flex items-center justify-center lg:order-2"><div className="relative flex aspect-square w-full max-w-[460px] items-center justify-center">
     <div className="absolute inset-4 rounded-full border border-[#D6A943]/45"/><div className="absolute inset-12 rounded-full border border-dashed border-white/25"/><div className="absolute inset-24 rounded-full border border-white/15"/>
     <div className="relative flex h-64 w-64 flex-col items-center justify-center rounded-full bg-[#F7F5EE] text-center shadow-2xl sm:h-80 sm:w-80"><div className="text-7xl font-black tracking-tight text-[#08777B] sm:text-8xl">i<span className="text-[#D6A943]">CE</span></div><div className="mt-3 px-8 text-[10px] font-black leading-5 tracking-widest text-[#073F40] sm:text-xs">INNOVATION, CREATIVITY &<br/>ENTREPRENEURSHIP CENTER</div><div className="mt-3 text-xs font-black tracking-[.5em] text-[#D6A943]">O U S T</div></div>
     <div className="absolute left-0 top-1/4 border border-white/25 bg-[#073F40] px-4 py-3 text-[10px] font-bold tracking-widest text-[#E6C87D]">01 — INNOVATE</div><div className="absolute bottom-1/4 right-0 border border-white/25 bg-[#073F40] px-4 py-3 text-[10px] font-bold tracking-widest text-[#E6C87D]">02 — CREATE</div>
    </div></div>
   </div><div className="absolute bottom-0 left-0 right-0 h-1 bg-[#D6A943]"/>
  </section>
  <section className="mx-auto max-w-7xl px-5 py-24 lg:px-8">
   <div className="grid items-start gap-12 md:grid-cols-[.8fr_1.2fr]"><div><div className="eyebrow">01 / ABOUT ICE</div><h2 className="mt-5 text-4xl font-black leading-tight text-[#193B3C] sm:text-5xl">ليس مجرد مكان.<br/><span className="text-[#08777B]">إنه نقطة الانطلاق.</span></h2><div className="mt-6 flex items-center gap-3 text-xs font-bold text-[#A9822B]">اكتشاف المواهب <span>◆</span> تطبيق المعرفة <span>◆</span> صناعة الأثر</div></div><div className="max-w-2xl text-sm leading-9 text-[#607879] sm:text-base">يقدم مركز الابتكار والإبداع وريادة الأعمال ICE بيئة جامعية محفزة للابتكار والإبداع وريادة الأعمال، من خلال الأندية المتخصصة والفرق الطلابية والتجارب العملية. تساعد المنصة على اكتشاف الأنشطة والمشاركة فيها، وتمنح فرق التنظيم أدوات متكاملة لإدارة الفعاليات من الفكرة وحتى تسجيل الحضور.</div></div>
   <div className="mt-16 grid gap-4 md:grid-cols-3">{[{icon:Lightbulb,title:"ابتكر",text:"حوّل الأفكار إلى مشروعات وتجارب قابلة للتطبيق."},{icon:Users,title:"تعاون",text:"اجمع المواهب والفرق والشركاء في مساحة واحدة."},{icon:Sparkles,title:"اترك أثرًا",text:"نظّم فعاليات تصنع قيمة حقيقية داخل الجامعة وخارجها."}].map(item=><div key={item.title} className="border border-[#DDE5E1] bg-white p-7"><item.icon size={24} className="text-[#C59A38]"/><h3 className="mt-5 text-xl font-extrabold text-[#193B3C]">{item.title}</h3><p className="mt-3 text-sm leading-7 text-[#718788]">{item.text}</p></div>)}</div>
  </section>
  <section className="bg-[#EEEDE5] py-24"><div className="mx-auto max-w-7xl px-5 lg:px-8"><div className="flex flex-wrap items-end justify-between gap-6"><div><div className="eyebrow">02 / UPCOMING EVENTS</div><h2 className="mt-4 text-4xl font-black text-[#193B3C]">فعاليات قادمة</h2><p className="mt-3 text-sm text-[#718788]">مساحات للتعلم والتجربة والتواصل.</p></div><Link href="/events" className="inline-flex items-center gap-2 text-sm font-bold text-[#08777B]">كل الفعاليات <ArrowDownLeft size={17}/></Link></div><div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">{demoEvents.slice(0,3).map(event=><EventCard key={event.id} event={event}/>)}</div><p className="mt-5 text-[11px] text-[#8A9691]">* المحتوى المعروض بيانات توضيحية مؤقتة لحين ربط المنصة بقاعدة بيانات الفعاليات.</p></div></section>
 </main>
 <SiteFooter/>
</>;}
