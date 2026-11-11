import Link from "next/link";
import { ArrowDownLeft, CalendarDays, CalendarCheck, Ticket } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { EventsListing } from "@/components/events-listing";

export default function EventsPage() {
  return (
    <>
      <SiteHeader />
      <main className="min-h-screen bg-[#F7F8F6]">
        <section className="relative isolate overflow-hidden bg-[#073F40] text-white">
          <div className="pointer-events-none absolute -left-32 -top-36 h-[520px] w-[520px] rounded-full border border-white/10" />
          <div className="pointer-events-none absolute -left-12 -top-16 h-[360px] w-[360px] rounded-full border border-dashed border-[#D6A943]/30" />
          <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 py-16 sm:py-20 lg:grid-cols-[1.2fr_.8fr] lg:px-8">
            <div>
              <div className="inline-flex items-center gap-2 border border-white/20 px-3 py-2 text-[10px] font-bold tracking-[.2em] text-[#E9D39A]">
                <CalendarCheck size={14} />
                EVENTS PORTAL
              </div>
              <h1 className="mt-7 max-w-3xl text-4xl font-black leading-[1.35] sm:text-5xl lg:text-6xl">
                كل الفعاليات التي تهمك.
                <span className="block text-[#E6C87D]">في مكان واحد.</span>
              </h1>
              <p className="mt-6 max-w-2xl text-sm leading-8 text-white/70 sm:text-base">
                استكشف الفعاليات وورش العمل والأنشطة القادمة، اطّلع على التفاصيل، وسجّل مباشرة من صفحة كل فعالية.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link href="#all-events" className="inline-flex items-center gap-3 bg-[#D6A943] px-6 py-3.5 text-sm font-extrabold text-[#073F40] transition hover:bg-[#E9CB7F]">
                  تصفح الفعاليات <ArrowDownLeft size={17} />
                </Link>
                <Link href="/calendar" className="inline-flex items-center gap-2 border border-white/30 px-6 py-3.5 text-sm font-bold text-white transition hover:bg-white/10">
                  <CalendarDays size={16} /> تقويم الفعاليات
                </Link>
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-md">
              <div className="absolute -inset-5 rounded-[2rem] border border-[#D6A943]/25" />
              <div className="relative border border-white/15 bg-white/[0.07] p-7 shadow-2xl backdrop-blur-sm sm:p-9">
                <div className="flex h-14 w-14 items-center justify-center bg-[#D6A943] text-[#073F40]">
                  <Ticket size={27} />
                </div>
                <h2 className="mt-7 text-2xl font-extrabold">من الاكتشاف إلى الحضور</h2>
                <p className="mt-3 text-sm leading-7 text-white/65">
                  تصفح الفعالية، أكمل التسجيل، واحتفظ بتذكرتك للوصول وتسجيل الحضور بسهولة.
                </p>
                <div className="mt-8 grid grid-cols-3 gap-2 border-t border-white/15 pt-5 text-center">
                  <div><div className="text-sm font-black text-[#E6C87D]">01</div><div className="mt-1 text-[11px] text-white/65">اكتشف</div></div>
                  <div><div className="text-sm font-black text-[#E6C87D]">02</div><div className="mt-1 text-[11px] text-white/65">سجّل</div></div>
                  <div><div className="text-sm font-black text-[#E6C87D]">03</div><div className="mt-1 text-[11px] text-white/65">احضر</div></div>
                </div>
              </div>
            </div>
          </div>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-[#D6A943]" />
        </section>

        <section id="all-events" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-14 lg:px-8 lg:py-20">
          <div className="mb-9 flex flex-wrap items-end justify-between gap-5">
            <div>
              <div className="eyebrow">BROWSE EVENTS</div>
              <h2 className="mt-3 text-3xl font-black text-[#193B3C] sm:text-4xl">الفعاليات المتاحة</h2>
              <p className="mt-3 text-sm leading-7 text-[#718788]">ابحث عن فعالية، واستكشف تفاصيلها، واختر ما يناسبك.</p>
            </div>
            <Link href="/calendar" className="inline-flex items-center gap-2 border border-[#DDE5E1] bg-white px-4 py-3 text-xs font-bold text-[#08777B] transition hover:border-[#08777B]">
              عرض التقويم <CalendarDays size={15} />
            </Link>
          </div>
          <EventsListing />
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
