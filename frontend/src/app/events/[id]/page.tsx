"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight, CalendarDays, MapPin, Clock3, LoaderCircle, Ticket } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { apiFetch } from "@/lib/api-client";

type EventTheme = {
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  mutedTextColor: string;
  borderColor: string;
  fontFamily: "sans" | "serif" | "mono";
  borderRadius: "sharp" | "rounded" | "soft";
  heroImageUrl: string | null;
  backgroundImageUrl: string | null;
  footerText: string;
};

type PublicEvent = {
  id: string;
  title: string;
  category: string | null;
  description: string | null;
  location: string;
  startDate: string;
  endDate: string | null;
  registrationOpenAt: string | null;
  registrationCloseAt: string | null;
  registrationFormEnabled: boolean;
  capacity: number | null;
  coverImage: string | null;
  themeConfig?: Partial<EventTheme> | null;
};

const DEFAULT_THEME: EventTheme = {
  primaryColor: "#073F40",
  accentColor: "#D6A943",
  backgroundColor: "#F7F5EE",
  surfaceColor: "#FFFFFF",
  textColor: "#193B3C",
  mutedTextColor: "#718788",
  borderColor: "#DDE5E1",
  fontFamily: "sans",
  borderRadius: "rounded",
  heroImageUrl: null,
  backgroundImageUrl: null,
  footerText: "ICE — Innovation, Creativity & Entrepreneurship Center · OUST",
};

export default function PublicEventPage() {
  const params = useParams();
  const id = String(params.id || "");
  const [event, setEvent] = React.useState<PublicEvent | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let active = true;
    apiFetch<{ data: PublicEvent }>("/events/public/" + id + "/overview")
      .then((response) => { if (active) setEvent(response.data); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "تعذر تحميل بيانات الفعالية."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  const theme: EventTheme = { ...DEFAULT_THEME, ...(event?.themeConfig || {}) };
  const radius = theme.borderRadius === "sharp" ? "4px" : theme.borderRadius === "soft" ? "22px" : "10px";
  const fontFamily = theme.fontFamily === "serif" ? "Georgia,serif" : theme.fontFamily === "mono" ? "monospace" : "Arial,Tahoma,sans-serif";
  const coverImage = theme.heroImageUrl || event?.coverImage || null;

  return <><SiteHeader/><main className="min-h-[70vh]" style={{
    backgroundColor: theme.backgroundColor,
    color: theme.textColor,
    fontFamily,
    backgroundImage: theme.backgroundImageUrl
      ? "linear-gradient(rgba(247,245,238,.82),rgba(247,245,238,.82)),url(" + JSON.stringify(theme.backgroundImageUrl) + ")"
      : undefined,
    backgroundSize: "cover",
    backgroundPosition: "center",
  }}>
    {loading
      ? <div className="flex min-h-[65vh] items-center justify-center text-sm" style={{ color: theme.mutedTextColor }}><LoaderCircle size={20} className="ml-2 animate-spin"/> جاري تحميل الفعالية...</div>
      : !event
        ? <div className="mx-auto max-w-4xl px-5 py-24 text-center"><div className="text-sm text-[#9A762D]">{error || "الفعالية غير متاحة."}</div><Link href="/events" className="mt-6 inline-flex items-center gap-2 text-xs font-bold text-[#08777B]"><ArrowRight size={15}/> العودة للفعاليات</Link></div>
        : <>
          <section className="px-5 py-16 text-white lg:px-8" style={{ backgroundColor: theme.primaryColor }}>
            <div className="mx-auto max-w-5xl">
              <Link href="/events" className="inline-flex items-center gap-2 text-xs font-bold" style={{ color: theme.accentColor }}><ArrowRight size={15}/> العودة للفعاليات</Link>
              <div className="eyebrow mt-10" style={{ color: theme.accentColor }}>{event.category || "ICE / OUST EVENT"}</div>
              <h1 className="mt-4 max-w-4xl text-4xl font-black leading-tight sm:text-5xl">{event.title}</h1>
              <p className="mt-5 max-w-2xl text-sm leading-8 text-white/75">{event.description || "تفاصيل الفعالية ستتوفر قريبًا."}</p>
              {coverImage ? <img src={coverImage} alt={event.title} className="mt-8 max-h-[430px] w-full object-cover" style={{ borderRadius: radius }} /> : null}
            </div>
          </section>

          <section className="mx-auto grid max-w-5xl gap-6 px-5 py-14 md:grid-cols-[1fr_320px]">
            <article className="ice-card p-7" style={{ backgroundColor: theme.surfaceColor, borderColor: theme.borderColor, borderRadius: radius }}>
              <h2 className="text-xl font-extrabold" style={{ color: theme.textColor }}>عن الفعالية</h2>
              <p className="mt-4 whitespace-pre-line text-sm leading-8" style={{ color: theme.mutedTextColor }}>{event.description || "تابع هذه الصفحة لمعرفة آخر تفاصيل الفعالية."}</p>
              {event.endDate ? <div className="mt-6 border-t pt-5 text-xs" style={{ borderColor: theme.borderColor, color: theme.mutedTextColor }}>تنتهي الفعالية: {new Date(event.endDate).toLocaleString("ar-EG", { dateStyle: "full", timeStyle: "short" })}</div> : null}
            </article>

            <aside className="ice-card h-fit p-6" style={{ backgroundColor: theme.surfaceColor, borderColor: theme.borderColor, borderRadius: radius }}>
              <h2 className="text-lg font-extrabold" style={{ color: theme.textColor }}>تفاصيل الموعد</h2>
              <div className="mt-5 space-y-4 text-sm" style={{ color: theme.mutedTextColor }}>
                <div className="flex items-center gap-3"><CalendarDays size={17} style={{ color: theme.accentColor }}/>{new Date(event.startDate).toLocaleDateString("ar-EG", { dateStyle: "full" })}</div>
                <div className="flex items-center gap-3"><Clock3 size={17} style={{ color: theme.accentColor }}/>{new Date(event.startDate).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}</div>
                <div className="flex items-center gap-3"><MapPin size={17} style={{ color: theme.accentColor }}/>{event.location}</div>
                {event.capacity !== null ? <div className="border-t pt-4 text-xs" style={{ borderColor: theme.borderColor }}>السعة الإجمالية: {event.capacity}</div> : null}
              </div>
              {event.registrationFormEnabled
                ? <Link href={"/events/" + id + "/register"} className="mt-7 flex w-full items-center justify-center gap-2 px-5 py-3 text-sm font-bold" style={{ backgroundColor: theme.accentColor, color: theme.primaryColor, borderRadius: radius }}><Ticket size={16}/> التسجيل في الفعالية</Link>
                : <p className="mt-6 text-xs leading-6" style={{ color: theme.mutedTextColor }}>التسجيل لهذه الفعالية يتم من خلال الدعوات.</p>}
            </aside>
          </section>
          {theme.footerText ? <div className="mx-auto max-w-5xl px-5 pb-8 text-center text-[10px]" style={{ color: theme.mutedTextColor }}>{theme.footerText}</div> : null}
        </>}
  </main><SiteFooter/></>;
}
