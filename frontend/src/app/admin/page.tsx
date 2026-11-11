"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpLeft, CalendarDays, CheckCircle2, Clock3, LoaderCircle,
  MapPinned, Plus, RefreshCw, Ticket, Users,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";

type EventRecord = {
  id: string;
  title: string;
  location: string | null;
  startDate: string;
  status: "Draft" | "Published" | "Ended" | "Cancelled";
  registeredCount: number;
  acceptedCount: number;
  checkedInCount: number;
};
type EventsResponse = {
  data: EventRecord[];
  meta: { total: number; totalPages: number };
};
type VenueResponse = { data: Array<{ id: string; name: string }> };

function formatDate(value: string) {
  return new Date(value).toLocaleString("ar-EG", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function AdminDashboardPage() {
  const [events, setEvents] = React.useState<EventRecord[]>([]);
  const [totalEvents, setTotalEvents] = React.useState(0);
  const [venueCount, setVenueCount] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [refresh, setRefresh] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError("");
      const [eventsResult, venuesResult] = await Promise.allSettled([
        apiFetch<EventsResponse>("/events?page=1&limit=100"),
        apiFetch<VenueResponse>("/admin/venues?onlyActive=true"),
      ]);

      if (!active) return;

      if (eventsResult.status === "fulfilled") {
        setEvents(eventsResult.value.data || []);
        setTotalEvents(eventsResult.value.meta?.total ?? eventsResult.value.data?.length ?? 0);
      } else {
        setError(eventsResult.reason instanceof Error
          ? eventsResult.reason.message
          : "تعذر تحميل إحصائيات الفعاليات.");
      }

      if (venuesResult.status === "fulfilled") {
        setVenueCount(venuesResult.value.data?.length ?? 0);
      }

      setLoading(false);
    };

    void load();
    return () => { active = false; };
  }, [refresh]);

  const published = events.filter((event) => event.status === "Published").length;
  const upcoming = events.filter((event) =>
    event.status === "Published" && new Date(event.startDate).getTime() >= Date.now()
  ).length;
  const registrations = events.reduce((sum, event) => sum + (event.registeredCount || 0), 0);
  const activeTickets = events.reduce((sum, event) => sum + (event.acceptedCount || 0), 0);
  const recentEvents = [...events]
    .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime())
    .slice(0, 5);

  const stats = [
    { label: "إجمالي الفعاليات", value: totalEvents, icon: CalendarDays, detail: published + " منشورة" },
    { label: "فعاليات قادمة", value: upcoming, icon: Clock3, detail: "منشورة ولم يبدأ موعدها" },
    { label: "طلبات التسجيل", value: registrations, icon: Users, detail: "في الفعاليات المحمّلة" },
    { label: "التذاكر النشطة", value: activeTickets, icon: Ticket, detail: venueCount + " قوالب قاعات نشطة" },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">ICE / ADMINISTRATION</div>
          <h1 className="mt-3 text-3xl font-black text-[#193B3C]">لوحة التحكم</h1>
          <p className="mt-2 text-sm text-[#718788]">نظرة مباشرة على الفعاليات والتسجيلات والتذاكر داخل منصة ICE.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setRefresh((value) => value + 1)} disabled={loading}
            className="border border-[#DDE5E1] bg-white px-4 py-3 text-xs font-bold text-[#08777B] disabled:opacity-50">
            <RefreshCw size={15} className="ml-2 inline" /> تحديث
          </button>
          <Link href="/admin/events/new" className="inline-flex items-center gap-2 bg-[#073F40] px-5 py-3 text-xs font-bold text-white hover:bg-[#08777B]">
            <Plus size={16} /> إنشاء فعالية
          </Link>
        </div>
      </div>

      {error ? <div role="alert" className="border border-red-200 bg-red-50 p-4 text-xs leading-6 text-red-700">{error}</div> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <article key={stat.label} className="ice-card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#718788]">{stat.label}</span>
              <stat.icon size={19} className="text-[#C39A3B]" />
            </div>
            <div className="mt-5 flex items-center gap-2">
              <strong className="text-3xl font-black text-[#193B3C] tabular-nums">
                {loading ? "—" : stat.value.toLocaleString("en-US")}
              </strong>
              {loading ? <LoaderCircle size={15} className="animate-spin text-[#08777B]" /> : null}
            </div>
            <div className="mt-2 text-[10px] text-[#9AA7A4]">{stat.detail}</div>
          </article>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.35fr_.65fr]">
        <section className="ice-card p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#193B3C]">الفعاليات القادمة</h2>
              <p className="mt-1 text-xs text-[#829495]">أقرب الفعاليات حسب موعد البداية.</p>
            </div>
            <Link href="/admin/events" className="text-xs font-bold text-[#08777B]">كل الفعاليات ←</Link>
          </div>
          <div className="mt-5 divide-y divide-[#E8ECE8]">
            {loading ? (
              <div className="flex items-center justify-center py-12 text-xs text-[#829495]"><LoaderCircle size={16} className="ml-2 animate-spin" /> جاري تحميل البيانات...</div>
            ) : recentEvents.length ? recentEvents.map((event) => (
              <Link key={event.id} href={"/admin/events/" + event.id} className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0 hover:bg-[#FAFBF9]">
                <div className="min-w-0">
                  <div className="truncate text-sm font-extrabold text-[#193B3C]">{event.title}</div>
                  <div className="mt-1 text-[11px] text-[#829495]">{event.location || "لم يتم تحديد المكان"} · {formatDate(event.startDate)}</div>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-[10px] text-[#718788]">
                  <span>{event.registeredCount} تسجيلات</span>
                  <span className={"px-2.5 py-1 font-bold " + (event.status === "Published" ? "bg-[#E7F3EF] text-[#217B68]" : event.status === "Draft" ? "bg-[#F0F1EF] text-[#667773]" : "bg-[#F8F1E1] text-[#A27A29]")}>{event.status}</span>
                </div>
              </Link>
            )) : (
              <div className="py-12 text-center">
                <CalendarDays size={26} className="mx-auto text-[#C39A3B]" />
                <p className="mt-3 text-sm font-bold text-[#193B3C]">لا توجد فعاليات بعد</p>
                <p className="mt-2 text-xs text-[#829495]">أنشئ أول فعالية لتظهر هنا.</p>
              </div>
            )}
          </div>
        </section>

        <section className="ice-card p-6">
          <h2 className="text-lg font-extrabold text-[#193B3C]">مساحة العمل</h2>
          <div className="mt-5 space-y-2">
            {[
              { href: "/admin/events", title: "إدارة الفعاليات", desc: "إنشاء الفعاليات ونشرها", icon: CalendarDays },
              { href: "/admin/venues", title: "قوالب القاعات", desc: "المقاعد والتقسيمات", icon: MapPinned },
              { href: "/admin/registrations", title: "طلبات التسجيل", desc: "مراجعة طلبات المشاركين", icon: Users },
              { href: "/admin/tickets", title: "التذاكر والحضور", desc: "التذاكر ورموز QR", icon: CheckCircle2 },
            ].map((item) => (
              <Link key={item.href} href={item.href} className="flex items-center gap-3 border border-[#E4EAE6] p-4 transition hover:border-[#08777B] hover:bg-[#F6FAF8]">
                <item.icon size={19} className="shrink-0 text-[#08777B]" />
                <span className="min-w-0"><span className="block text-xs font-extrabold text-[#193B3C]">{item.title}</span><span className="mt-1 block text-[10px] text-[#829495]">{item.desc}</span></span>
                <ArrowUpLeft size={15} className="mr-auto shrink-0 text-[#C39A3B]" />
              </Link>
            ))}
          </div>
          <div className="mt-5 border-t border-[#E8ECE8] pt-4 text-[10px] leading-6 text-[#829495]">
            تم تحميل الإحصائيات من قاعدة بيانات ICE المستقلة، ولا يتم استخدام بيانات مجتمع ICPC.
          </div>
        </section>
      </div>
    </div>
  );
}
