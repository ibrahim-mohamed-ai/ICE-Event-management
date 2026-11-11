"use client";

import * as React from "react";
import {
  CheckCircle2, ChevronDown, LoaderCircle, Mail, Phone, RefreshCw,
  Search, Ticket, UserRound, Users, XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";

type EventRecord = { id: string; title: string; startDate: string; status: string };
type EventsResponse = { data: EventRecord[] };
type Answer = { id: string; questionTitle: string; questionType: string; answer: string };
type Submission = {
  id: string;
  studentId: string | null;
  customCode: string | null;
  fullName: string;
  email: string;
  phone: string | null;
  affiliation: string;
  affiliationLabel: string;
  institution: string | null;
  faculty: string | null;
  academicYear: string | null;
  nationalId: string | null;
  gender: string | null;
  seatNumber: string | null;
  status: "Pending" | "Accepted" | "Rejected";
  rejectionReason: string | null;
  createdAt: string;
  hasTicket: boolean;
  ticketCode: string | null;
  answers: Answer[];
};
type SubmissionResponse = { data: Submission[]; meta: { total: number; totalPages: number } };

const filters = ["ALL", "Pending", "Accepted", "Rejected"] as const;
const statusLabel: Record<string, string> = {
  ALL: "كل الحالات",
  Pending: "قيد المراجعة",
  Accepted: "مقبول",
  Rejected: "مرفوض",
};

export default function RegistrationsPage() {
  const [events, setEvents] = React.useState<EventRecord[]>([]);
  const [eventId, setEventId] = React.useState("");
  const [items, setItems] = React.useState<Submission[]>([]);
  const [status, setStatus] = React.useState<(typeof filters)[number]>("ALL");
  const [search, setSearch] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [loadingEvents, setLoadingEvents] = React.useState(true);
  const [loading, setLoading] = React.useState(false);
  const [busyId, setBusyId] = React.useState("");
  const [error, setError] = React.useState("");
  const [total, setTotal] = React.useState(0);
  const [refresh, setRefresh] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    apiFetch<EventsResponse>("/events?page=1&limit=100")
      .then((response) => {
        if (!active) return;
        const list = response.data || [];
        setEvents(list);
        setEventId((current) => current || list[0]?.id || "");
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "تعذر تحميل قائمة الفعاليات.");
      })
      .finally(() => { if (active) setLoadingEvents(false); });
    return () => { active = false; };
  }, []);

  React.useEffect(() => {
    if (!eventId) { setItems([]); setTotal(0); return; }
    let active = true;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({ page: "1", limit: "100" });
        if (status !== "ALL") params.set("status", status);
        if (query.trim()) params.set("search", query.trim());
        const response = await apiFetch<SubmissionResponse>(
          "/events/" + eventId + "/submissions?" + params.toString()
        );
        if (active) {
          setItems(response.data || []);
          setTotal(response.meta?.total ?? response.data?.length ?? 0);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "تعذر تحميل طلبات التسجيل.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [eventId, status, query, refresh]);

  const review = async (item: Submission, next: "Accepted" | "Rejected") => {
    let rejectionReason: string | undefined;
    if (next === "Rejected") {
      rejectionReason = window.prompt("اكتب سبب الرفض (اختياري):") || undefined;
      if (!window.confirm("تأكيد رفض طلب " + item.fullName + "؟")) return;
    } else if (!window.confirm("تأكيد قبول طلب " + item.fullName + " وإصدار التذكرة؟")) {
      return;
    }

    setBusyId(item.id);
    setError("");
    try {
      await apiFetch("/events/" + eventId + "/submissions/" + item.id, {
        method: "PATCH",
        body: JSON.stringify({ status: next, rejectionReason }),
      });
      setRefresh((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر تحديث حالة الطلب.");
    } finally {
      setBusyId("");
    }
  };

  const selectedEvent = events.find((event) => event.id === eventId);
  const counts = {
    pending: items.filter((item) => item.status === "Pending").length,
    accepted: items.filter((item) => item.status === "Accepted").length,
    rejected: items.filter((item) => item.status === "Rejected").length,
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="eyebrow">REGISTRATION REVIEW</div>
        <h1 className="mt-3 text-3xl font-black text-[#193B3C]">طلبات التسجيل</h1>
        <p className="mt-2 text-sm text-[#718788]">اختر فعالية لمراجعة طلبات المشاركين وقبولهم أو رفضهم وإصدار التذاكر.</p>
      </div>

      <section className="ice-card grid gap-4 p-5 md:grid-cols-[minmax(0,1fr)_minmax(220px,1.4fr)_auto] md:items-end">
        <div>
          <label htmlFor="registration-event" className="text-xs font-bold text-[#315456]">الفعالية</label>
          <select id="registration-event" value={eventId} onChange={(event) => { setEventId(event.target.value); setStatus("ALL"); setQuery(""); setSearch(""); }}
            disabled={loadingEvents || !events.length}
            className="mt-2 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-xs text-[#193B3C] outline-none focus:border-[#08777B]">
            {loadingEvents ? <option value="">جاري تحميل الفعاليات...</option> : null}
            {!loadingEvents && !events.length ? <option value="">لا توجد فعاليات</option> : null}
            {events.map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
          </select>
        </div>
        <form onSubmit={(event) => { event.preventDefault(); setQuery(search); }} className="min-w-0">
          <label htmlFor="registration-search" className="text-xs font-bold text-[#315456]">بحث في الطلبات</label>
          <div className="mt-2 flex h-11 items-center gap-2 border border-[#DDE5E1] bg-white px-3 text-[#9AA7A4]">
            <Search size={15}/>
            <input id="registration-search" value={search} onChange={(event) => setSearch(event.target.value)}
              placeholder="الاسم أو البريد أو رقم الطالب..." className="w-full bg-transparent text-xs text-[#193B3C] outline-none"/>
            <button type="submit" className="text-xs font-bold text-[#08777B]">بحث</button>
          </div>
        </form>
        <button onClick={() => setRefresh((value) => value + 1)} disabled={!eventId || loading}
          className="h-11 border border-[#DDE5E1] px-4 text-xs font-bold text-[#08777B] disabled:opacity-50">
          <RefreshCw size={15} className="ml-2 inline"/> تحديث
        </button>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-extrabold text-[#193B3C]">{selectedEvent?.title || "اختر فعالية"}</h2><p className="mt-1 text-xs text-[#829495]">{selectedEvent ? new Date(selectedEvent.startDate).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" }) : " "}</p></div>
        <div className="flex items-center gap-2">
          <label htmlFor="registration-status" className="text-xs text-[#718788]">الحالة</label>
          <select id="registration-status" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}
            className="h-10 border border-[#DDE5E1] bg-white px-3 text-xs text-[#315456]">
            {filters.map((filter) => <option key={filter} value={filter}>{statusLabel[filter]}</option>)}
          </select>
        </div>
      </div>

      {error ? <div role="alert" className="border border-red-200 bg-red-50 p-3 text-xs leading-6 text-red-700">{error}</div> : null}

      {eventId ? <div className="grid gap-3 sm:grid-cols-3">
        {[{label:"قيد المراجعة",value:counts.pending,color:"text-[#A27A29]"},{label:"مقبول",value:counts.accepted,color:"text-[#217B68]"},{label:"مرفوض",value:counts.rejected,color:"text-red-700"}].map((card) =>
          <div key={card.label} className="ice-card p-4"><div className="text-xs text-[#718788]">{card.label} <span className="text-[10px] text-[#9AA7A4]">(في النتائج الحالية)</span></div><div className={"mt-2 text-2xl font-black "+card.color}>{loading?"—":card.value}</div></div>
        )}
      </div> : null}

      <div className="text-xs text-[#718788]">{loading ? "جاري تحميل الطلبات..." : total.toLocaleString("en-US") + " طلب تسجيل"}</div>
      {loading ? (
        <div className="flex min-h-48 items-center justify-center text-sm text-[#718788]"><LoaderCircle size={18} className="ml-2 animate-spin"/> تحميل الطلبات...</div>
      ) : items.length ? (
        <div className="space-y-4">
          {items.map((item) => (
            <article key={item.id} className="ice-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 items-center justify-center bg-[#EAF2EF] text-[#08777B]"><UserRound size={19}/></div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2"><h2 className="font-extrabold text-[#193B3C]">{item.fullName}</h2>
                      <span className={"px-2.5 py-1 text-[10px] font-bold "+(item.status==="Accepted"?"bg-[#E7F3EF] text-[#217B68]":item.status==="Rejected"?"bg-red-50 text-red-700":"bg-[#F8F1E1] text-[#A27A29]")}>{statusLabel[item.status]}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-[#718788]">
                      <span className="flex items-center gap-1.5"><Mail size={13}/>{item.email}</span>
                      {item.phone ? <span className="flex items-center gap-1.5"><Phone size={13}/>{item.phone}</span> : null}
                    </div>
                  </div>
                </div>
                {item.status === "Pending" ? <div className="flex gap-2">
                  <button disabled={busyId===item.id} onClick={()=>void review(item,"Accepted")} className="inline-flex items-center gap-1.5 bg-[#08777B] px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50"><CheckCircle2 size={14}/> قبول وإصدار تذكرة</button>
                  <button disabled={busyId===item.id} onClick={()=>void review(item,"Rejected")} className="inline-flex items-center gap-1.5 border border-red-200 px-3 py-2 text-[11px] font-bold text-red-700 disabled:opacity-50"><XCircle size={14}/> رفض</button>
                </div> : null}
              </div>

              <div className="mt-5 grid gap-3 border-y border-[#EEF1EE] py-4 text-xs text-[#607879] sm:grid-cols-2 lg:grid-cols-4">
                <div><span className="block text-[10px] text-[#9AA7A4]">نوع المشاركة</span><strong className="mt-1 block">{item.affiliationLabel||item.affiliation||"—"}</strong></div>
                <div><span className="block text-[10px] text-[#9AA7A4]">رقم الطالب / الكود</span><strong className="mt-1 block">{item.studentId||item.customCode||"—"}</strong></div>
                <div><span className="block text-[10px] text-[#9AA7A4]">الكلية / الجهة</span><strong className="mt-1 block">{item.faculty||item.institution||"—"}</strong></div>
                <div><span className="block text-[10px] text-[#9AA7A4]">المقعد / التذكرة</span><strong className="mt-1 block">{item.seatNumber||item.ticketCode||"—"}</strong></div>
              </div>

              {item.answers?.length ? <details className="mt-4"><summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-bold text-[#08777B]"><ChevronDown size={14}/> عرض الإجابات الإضافية ({item.answers.length})</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">{item.answers.map((answer) => <div key={answer.id} className="bg-[#F8FAF8] p-3"><div className="text-[10px] text-[#829495]">{answer.questionTitle}</div><div className="mt-1 whitespace-pre-wrap text-xs text-[#315456]">{answer.answer||"—"}</div></div>)}</div></details> : null}
              {item.rejectionReason ? <p className="mt-3 text-xs text-red-700">سبب الرفض: {item.rejectionReason}</p> : null}
              {item.hasTicket ? <p className="mt-3 flex items-center gap-2 text-xs font-bold text-[#217B68]"><Ticket size={14}/> تم إصدار تذكرة: {item.ticketCode}</p> : null}
            </article>
          ))}
        </div>
      ) : (
        <div className="ice-card flex min-h-64 flex-col items-center justify-center p-10 text-center"><Users size={28} className="text-[#C39A3B]"/><h2 className="mt-5 text-lg font-extrabold text-[#193B3C]">{eventId?"لا توجد طلبات تسجيل":"لا توجد فعاليات"}</h2><p className="mt-2 max-w-md text-sm leading-7 text-[#718788]">{eventId?"ستظهر طلبات المشاركين هنا بعد إرسال نموذج التسجيل.":"أنشئ فعالية أولًا حتى تتمكن من مراجعة طلبات التسجيل."}</p></div>
      )}
    </div>
  );
}
