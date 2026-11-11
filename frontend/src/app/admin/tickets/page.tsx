"use client";

import * as React from "react";
import {
  Armchair, Camera, CheckCircle2, Clock3, LoaderCircle, MapPin, RefreshCw,
  ScanLine, Search, Ticket, Users,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { CameraQrScannerModal } from "@/components/camera-qr-scanner-modal";

type EventRecord = { id: string; title: string; startDate: string; status: string };
type EventsResponse = { data: EventRecord[] };
type TicketRecord = {
  id: string;
  fullName: string;
  email: string;
  studentId: string | null;
  ticketCode: string;
  attendeeType: string;
  source: string;
  affiliation: string;
  institution: string | null;
  seatNumber: string | null;
  status: string;
  isCheckedIn: boolean;
  checkedInAt: string | null;
  checkedInBy: string | null;
  invitationSentAt: string | null;
  invitationError: string | null;
};
type AttendanceStats = {
  totalEligible: number;
  checkedIn: number;
  remaining: number;
  attendancePercentage: number;
};
type AttendanceResponse = {
  stats: AttendanceStats;
  data: TicketRecord[];
  meta: { total: number; totalPages: number };
};

export default function TicketsPage() {
  const [events, setEvents] = React.useState<EventRecord[]>([]);
  const [eventId, setEventId] = React.useState("");
  const [tickets, setTickets] = React.useState<TicketRecord[]>([]);
  const [stats, setStats] = React.useState<AttendanceStats | null>(null);
  const [search, setSearch] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [checkinFilter, setCheckinFilter] = React.useState("ALL");
  const [identifier, setIdentifier] = React.useState("");
  const [cameraOpen, setCameraOpen] = React.useState(false);
  const [loadingEvents, setLoadingEvents] = React.useState(true);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [success, setSuccess] = React.useState("");
  const [total, setTotal] = React.useState(0);
  const [refresh, setRefresh] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    let active = true;
    apiFetch<EventsResponse>("/events?page=1&limit=100")
      .then((response) => {
        if (!active) return;
        const list = response.data || [];
        setEvents(list);
        setEventId((current) => current || list.find((item) => item.status === "Published")?.id || list[0]?.id || "");
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "تعذر تحميل قائمة الفعاليات.");
      })
      .finally(() => { if (active) setLoadingEvents(false); });
    return () => { active = false; };
  }, []);

  React.useEffect(() => {
    if (!eventId) { setTickets([]); setStats(null); setTotal(0); return; }
    let active = true;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ page: "1", limit: "100" });
        if (query.trim()) params.set("search", query.trim());
        if (checkinFilter === "CHECKED_IN") params.set("isCheckedIn", "true");
        if (checkinFilter === "NOT_CHECKED_IN") params.set("isCheckedIn", "false");
        const response = await apiFetch<AttendanceResponse>(
          "/events/" + eventId + "/attendance?" + params.toString()
        );
        if (active) {
          setTickets(response.data || []);
          setStats(response.stats || null);
          setTotal(response.meta?.total ?? response.data?.length ?? 0);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "تعذر تحميل التذاكر وسجل الحضور.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [eventId, query, checkinFilter, refresh]);

  const checkIn = async (event?: React.FormEvent, scannedValue?: string): Promise<boolean> => {
    event?.preventDefault();
    const value = (scannedValue ?? identifier).trim();
    if (!eventId || !value) return false;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const response = await apiFetch<{ data: { fullName: string; ticketCode: string; seatNumber?: string | null } }>(
        "/events/" + eventId + "/check-in",
        { method: "POST", body: JSON.stringify({ identifier: value }) }
      );
      const data = response.data;
      setSuccess("تم تسجيل حضور " + data.fullName + (data.seatNumber ? " — المقعد " + data.seatNumber : ""));
      setIdentifier("");
      setRefresh((current) => current + 1);
      inputRef.current?.focus();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر تسجيل الحضور.");
      inputRef.current?.select();
      return false;
    } finally {
      setBusy(false);
    }
  };

  const selectedEvent = events.find((event) => event.id === eventId);
  const checkedVisible = tickets.filter((ticket) => ticket.isCheckedIn).length;

  return (
    <div className="space-y-6">
      <div>
        <div className="eyebrow">TICKETS / ATTENDANCE OPERATIONS</div>
        <h1 className="mt-3 text-3xl font-black text-[#193B3C]">التذاكر وتسجيل الحضور</h1>
        <p className="mt-2 text-sm text-[#718788]">استعراض التذاكر وإدارة الوصول وتسجيل الحضور من لوحة واحدة.</p>
      </div>

      <section className="ice-card grid gap-4 p-5 md:grid-cols-[1fr_auto] md:items-end">
        <div>
          <label htmlFor="tickets-event" className="text-xs font-bold text-[#315456]">اختر الفعالية</label>
          <select id="tickets-event" value={eventId} onChange={(event) => { setEventId(event.target.value); setSearch(""); setQuery(""); setCheckinFilter("ALL"); setSuccess(""); }}
            disabled={loadingEvents || !events.length}
            className="mt-2 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-xs text-[#193B3C] outline-none focus:border-[#08777B]">
            {loadingEvents ? <option value="">جاري تحميل الفعاليات...</option> : null}
            {!loadingEvents && !events.length ? <option value="">لا توجد فعاليات</option> : null}
            {events.map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
          </select>
          {selectedEvent ? <div className="mt-2 text-[10px] text-[#829495]">{new Date(selectedEvent.startDate).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" })} · {selectedEvent.status}</div> : null}
        </div>
        <button onClick={() => setRefresh((value) => value + 1)} disabled={!eventId || loading}
          className="h-11 border border-[#DDE5E1] px-4 text-xs font-bold text-[#08777B] disabled:opacity-50"><RefreshCw size={15} className="ml-2 inline"/> تحديث البيانات</button>
      </section>

      {eventId ? <form onSubmit={checkIn} className="ice-card p-6 sm:p-8">
        <div className="mx-auto max-w-2xl text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center bg-[#EAF2EF] text-[#08777B]"><ScanLine size={26}/></div>
          <h2 className="mt-4 text-lg font-extrabold text-[#193B3C]">تسجيل حضور سريع</h2>
          <p className="mt-2 text-xs leading-6 text-[#718788]">امسح QR التذكرة أو اكتب كود التذكرة / رقم الطالب. قارئ QR الذي يعمل كلوحة مفاتيح مدعوم.</p>
          <button type="button" onClick={() => setCameraOpen(true)} disabled={!eventId || busy} className="mt-4 inline-flex items-center gap-2 border border-[#DDE5E1] px-4 py-2.5 text-xs font-bold text-[#08777B] hover:bg-[#F6FAF8] disabled:opacity-50"><Camera size={15}/> فتح الكاميرا لمسح QR</button>
          <label htmlFor="ticket-identifier" className="sr-only">كود التذكرة أو رقم الطالب</label>
          <input ref={inputRef} id="ticket-identifier" autoComplete="off" value={identifier} onChange={(event) => setIdentifier(event.target.value)}
            className="mt-5 h-14 w-full border border-[#C8D8D1] px-4 text-center text-lg font-mono text-[#193B3C] outline-none focus:border-[#08777B]"
            placeholder="Scan QR / Enter identifier"/>
          <button disabled={busy || !identifier.trim()} className="mt-3 flex h-12 w-full items-center justify-center gap-2 bg-[#073F40] text-sm font-bold text-white disabled:opacity-50">
            {busy ? <LoaderCircle size={17} className="animate-spin"/> : <CheckCircle2 size={17}/>} تأكيد تسجيل الحضور
          </button>
          {success ? <div role="status" className="mt-4 bg-[#E7F3EF] p-4 text-sm font-bold text-[#217B68]">{success}</div> : null}
        </div>
      </form> : null}

      {error ? <div role="alert" className="border border-red-200 bg-red-50 p-3 text-xs leading-6 text-red-700">{error}</div> : null}

      {eventId && stats ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "التذاكر المؤهلة", value: stats.totalEligible, icon: Ticket },
          { label: "تم تسجيل حضورهم", value: stats.checkedIn, icon: CheckCircle2 },
          { label: "لم يسجلوا حضورهم", value: stats.remaining, icon: Clock3 },
          { label: "نسبة الحضور", value: stats.attendancePercentage + "%", icon: Users },
        ].map((item) => <article key={item.label} className="ice-card p-5"><div className="flex items-center justify-between text-xs font-bold text-[#718788]"><span>{item.label}</span><item.icon size={18} className="text-[#C39A3B]"/></div><div className="mt-4 text-3xl font-black text-[#193B3C]">{loading ? "—" : item.value}</div></article>)}
      </div> : null}

      {eventId ? <section className="ice-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-extrabold text-[#193B3C]">سجل التذاكر</h2><p className="mt-1 text-xs text-[#829495]">{loading ? "جاري التحميل..." : total.toLocaleString("en-US") + " تذكرة"}</p></div><span className="text-[10px] text-[#829495]">{checkedVisible} حضور في النتائج الحالية</span></div>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_220px]">
          <form onSubmit={(event) => { event.preventDefault(); setQuery(search); }} className="flex h-11 items-center gap-2 border border-[#DDE5E1] bg-white px-3 text-[#9AA7A4]"><Search size={15}/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ابحث بالاسم أو البريد أو كود التذكرة..." className="w-full bg-transparent text-xs text-[#193B3C] outline-none"/><button type="submit" className="text-xs font-bold text-[#08777B]">بحث</button></form>
          <select value={checkinFilter} onChange={(event) => setCheckinFilter(event.target.value)} className="h-11 border border-[#DDE5E1] bg-white px-3 text-xs text-[#315456]">
            <option value="ALL">كل التذاكر</option><option value="CHECKED_IN">تم تسجيل الحضور</option><option value="NOT_CHECKED_IN">لم يتم تسجيل الحضور</option>
          </select>
        </div>
        {loading ? <div className="flex min-h-40 items-center justify-center text-sm text-[#718788]"><LoaderCircle size={18} className="ml-2 animate-spin"/> تحميل التذاكر...</div>
          : tickets.length ? <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-right text-xs"><thead><tr className="border-b border-[#E8ECE8] text-[10px] text-[#829495]"><th className="px-3 py-3 font-bold">المشارك</th><th className="px-3 py-3 font-bold">البريد</th><th className="px-3 py-3 font-bold">كود التذكرة</th><th className="px-3 py-3 font-bold">رقم الطالب</th><th className="px-3 py-3 font-bold">المقعد</th><th className="px-3 py-3 font-bold">الحالة</th><th className="px-3 py-3 font-bold">وقت الحضور</th></tr></thead><tbody>{tickets.map((ticket) => <tr key={ticket.id} className="border-b border-[#F0F2F0] last:border-0"><td className="px-3 py-4 font-bold text-[#315456]">{ticket.fullName}</td><td className="px-3 py-4 text-[#718788]">{ticket.email}</td><td className="px-3 py-4 font-mono text-[#08777B]">{ticket.ticketCode}</td><td className="px-3 py-4 text-[#718788]">{ticket.studentId || "—"}</td><td className="px-3 py-4"><span className="inline-flex items-center gap-1 text-[#8B6B2A]"><Armchair size={13}/>{ticket.seatNumber || "—"}</span></td><td className="px-3 py-4"><span className={"px-2 py-1 text-[10px] font-bold "+(ticket.isCheckedIn?"bg-[#E7F3EF] text-[#217B68]":"bg-[#F8F1E1] text-[#A27A29]")}>{ticket.isCheckedIn?"حضر":"لم يحضر"}</span></td><td className="px-3 py-4 text-[#829495]">{ticket.checkedInAt ? new Date(ticket.checkedInAt).toLocaleString("ar-EG") : "—"}</td></tr>)}</tbody></table></div>
          : <div className="py-12 text-center"><MapPin size={26} className="mx-auto text-[#C39A3B]"/><p className="mt-3 text-sm font-bold text-[#193B3C]">لا توجد تذاكر مطابقة</p><p className="mt-2 text-xs text-[#829495]">تظهر التذاكر بعد قبول طلبات التسجيل أو إرسال الدعوات.</p></div>}
      </section> : null}
    <CameraQrScannerModal isOpen={cameraOpen} onClose={() => setCameraOpen(false)} onScanSuccess={async (value) => { const accepted = await checkIn(undefined, value); if (accepted) setCameraOpen(false); }}/>
    </div>
  );
}
