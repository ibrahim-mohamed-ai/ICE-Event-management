import Link from "next/link";
import {ArrowRight,CalendarDays} from "lucide-react";
import {SiteHeader} from "@/components/site-header";
import {SiteFooter} from "@/components/site-footer";
import {EventsListing} from "@/components/events-listing";
export default function EventsPage(){return <><SiteHeader/><main className="min-h-[70vh]">
 <section className="bg-[#073F40] px-5 py-16 text-white lg:px-8"><div className="mx-auto max-w-7xl"><div className="eyebrow">ICE · OUST / EVENTS</div><h1 className="mt-4 text-4xl font-black sm:text-5xl">الفعاليات والأنشطة</h1><p className="mt-4 max-w-2xl text-sm leading-8 text-white/65">اكتشف الفعاليات القادمة، وتعرّف على تفاصيلها، وابدأ رحلتك في المشاركة.</p></div></section>
 <section className="mx-auto max-w-7xl px-5 py-14 lg:px-8"><div className="mb-8 flex items-center justify-end"><Link href="/calendar" className="inline-flex items-center gap-2 border border-[#DDE5E1] bg-white px-4 py-2.5 text-xs font-bold text-[#08777B]"><CalendarDays size={15}/> عرض التقويم <ArrowRight size={14}/></Link></div><EventsListing/></section>
 </main><SiteFooter/></>;}
