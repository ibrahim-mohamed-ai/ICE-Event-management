"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowRight, Eye, LoaderCircle, Mail, Monitor, Save, Smartphone,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";

type EmailSettings = {
  id?: string;
  eventId?: string;
  sendAcceptanceEmail: boolean;
  sendRejectionEmail: boolean;
  includeQrInAcceptanceEmail: boolean;
  sendInvitationEmail: boolean;
  acceptanceSubject: string;
  acceptanceHtml: string;
  acceptanceText: string;
  rejectionSubject: string;
  rejectionHtml: string;
  rejectionText: string;
  invitationSubject: string;
  invitationHtml: string;
  invitationText: string;
  accentColor: string | null;
  bannerUrl: string | null;
};

type EmailType = "acceptance" | "rejection" | "invitation";

const EMPTY_SETTINGS: EmailSettings = {
  sendAcceptanceEmail: true,
  sendRejectionEmail: true,
  includeQrInAcceptanceEmail: true,
  sendInvitationEmail: true,
  acceptanceSubject: "تم قبول تسجيلك في {{event_title}}",
  acceptanceHtml: "<p>مرحبًا {{recipient_name}},</p><p>يسعدنا تأكيد قبول تسجيلك في <strong>{{event_title}}</strong>.</p><p>{{event_date}} — {{event_location}}</p><p>{{ticket_qr}}</p>{{seat_map}}",
  acceptanceText: "مرحبًا {{recipient_name}}،\nتم قبول تسجيلك في {{event_title}}.\n{{event_date}} — {{event_location}}\nكود التذكرة: {{ticket_code}}",
  rejectionSubject: "تحديث طلب التسجيل — {{event_title}}",
  rejectionHtml: "<p>مرحبًا {{recipient_name}},</p><p>شكرًا لاهتمامك بالمشاركة في {{event_title}}.</p><p>{{rejection_reason}}</p>",
  rejectionText: "مرحبًا {{recipient_name}}،\nشكرًا لاهتمامك بـ {{event_title}}.",
  invitationSubject: "دعوة للمشاركة في {{event_title}}",
  invitationHtml: "<p>مرحبًا {{recipient_name}},</p><p>يسعدنا دعوتك للمشاركة في <strong>{{event_title}}</strong>.</p><p>{{event_date}} — {{event_location}}</p><p>{{ticket_qr}}</p>{{seat_map}}",
  invitationText: "مرحبًا {{recipient_name}}،\nأنت مدعو للمشاركة في {{event_title}}.\n{{event_date}} — {{event_location}}\nكود التذكرة: {{ticket_code}}",
  accentColor: "#D6A943",
  bannerUrl: null,
};

const TOKENS = [
  "{{recipient_name}}", "{{event_title}}", "{{event_description}}",
  "{{event_date}}", "{{event_time}}", "{{event_location}}",
  "{{ticket_qr}}", "{{ticket_code}}", "{{seat_number}}", "{{seat_map}}",
  "{{student_id}}", "{{organization}}", "{{rejection_reason}}",
];

const FIELDS: Record<EmailType, { subject: keyof EmailSettings; html: keyof EmailSettings; text: keyof EmailSettings; title: string; description: string }> = {
  acceptance: { subject: "acceptanceSubject", html: "acceptanceHtml", text: "acceptanceText", title: "رسالة قبول التسجيل", description: "تُرسل عند قبول طلب المشارك، ويمكن أن تحتوي على التذكرة ورمز QR ومخطط المقعد." },
  rejection: { subject: "rejectionSubject", html: "rejectionHtml", text: "rejectionText", title: "رسالة رفض التسجيل", description: "إشعار المشارك بقرار مراجعة الطلب." },
  invitation: { subject: "invitationSubject", html: "invitationHtml", text: "invitationText", title: "رسالة الدعوة", description: "تُرسل إلى المدعوين مع بيانات الفعالية والتذكرة." },
};

export default function EventEmailDesignerPage() {
  const params = useParams();
  const eventId = String(params.id || "");
  const [settings, setSettings] = React.useState<EmailSettings>(EMPTY_SETTINGS);
  const [active, setActive] = React.useState<EmailType>("acceptance");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [previewing, setPreviewing] = React.useState(false);
  const [preview, setPreview] = React.useState<{ subject: string; html: string } | null>(null);
  const [previewMode, setPreviewMode] = React.useState<"desktop" | "mobile">("desktop");
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");

  React.useEffect(() => {
    let activeRequest = true;
    apiFetch<{ data: EmailSettings }>("/events/" + eventId + "/email-settings")
      .then((response) => { if (activeRequest) setSettings({ ...EMPTY_SETTINGS, ...response.data }); })
      .catch((err) => { if (activeRequest) setError(err instanceof Error ? err.message : "تعذر تحميل إعدادات البريد."); })
      .finally(() => { if (activeRequest) setLoading(false); });
    return () => { activeRequest = false; };
  }, [eventId]);

  const update = <K extends keyof EmailSettings>(key: K, value: EmailSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setNotice("");
  };

  const save = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch<{ data: EmailSettings }>("/events/" + eventId + "/email-settings", {
        method: "PUT",
        body: JSON.stringify(settings),
      });
      setSettings({ ...EMPTY_SETTINGS, ...response.data });
      setNotice("تم حفظ إعدادات البريد الإلكتروني.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر حفظ إعدادات البريد.");
    } finally {
      setSaving(false);
    }
  };

  const previewEmail = async () => {
    const field = FIELDS[active];
    setPreviewing(true);
    setError("");
    try {
      const response = await apiFetch<{ data: { subject: string; html: string } }>("/events/" + eventId + "/email-settings/preview", {
        method: "POST",
        body: JSON.stringify({
          type: active,
          subject: String(settings[field.subject] || ""),
          html: String(settings[field.html] || ""),
          accentColor: settings.accentColor || undefined,
        }),
      });
      setPreview(response.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر إنشاء معاينة البريد.");
      setPreview(null);
    } finally {
      setPreviewing(false);
    }
  };

  const insertToken = (token: string) => {
    const field = FIELDS[active].html;
    update(field, (String(settings[field] || "") + " " + token) as EmailSettings[typeof field]);
  };

  const field = FIELDS[active];
  const inputClass = "mt-2 h-11 w-full border border-[#DDE5E1] bg-white px-3 text-sm text-[#193B3C] outline-none focus:border-[#08777B]";
  const textareaClass = "mt-2 w-full border border-[#DDE5E1] bg-white p-3 font-mono text-xs leading-6 text-[#193B3C] outline-none focus:border-[#08777B]";

  if (loading) return <div className="flex min-h-64 items-center justify-center text-sm text-[#718788]"><LoaderCircle size={18} className="ml-2 animate-spin"/> جاري تحميل إعدادات البريد...</div>;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Link href={"/admin/events/" + eventId} className="inline-flex items-center gap-2 text-xs font-bold text-[#08777B]"><ArrowRight size={15}/> العودة للفعالية</Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><div className="eyebrow">EVENT / EMAIL DESIGNER</div><h1 className="mt-3 text-3xl font-black text-[#193B3C]">مصمم رسائل البريد</h1><p className="mt-2 text-sm text-[#718788]">خصص رسائل القبول والرفض والدعوات، مع متغيرات الفعالية والتذاكر.</p></div>
        <button onClick={()=>void save()} disabled={saving} className="inline-flex h-11 items-center gap-2 bg-[#073F40] px-5 text-xs font-bold text-white disabled:opacity-50">{saving?<LoaderCircle size={15} className="animate-spin"/>:<Save size={15}/>} حفظ الإعدادات</button>
      </div>

      {error?<div role="alert" className="border border-red-200 bg-red-50 p-4 text-xs leading-6 text-red-700">{error}</div>:null}
      {notice?<div role="status" className="border border-[#C7E5D9] bg-[#EEF8F3] p-4 text-xs font-bold text-[#217B68]">{notice}</div>:null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(380px,.9fr)]">
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {(["acceptance","rejection","invitation"] as EmailType[]).map((type)=><button key={type} onClick={()=>{setActive(type);setPreview(null);}} className={"px-4 py-3 text-xs font-bold "+(active===type?"bg-[#073F40] text-white":"border border-[#DDE5E1] bg-white text-[#718788]")}>{FIELDS[type].title}</button>)}
          </div>

          <section className="ice-card space-y-5 p-6">
            <div><h2 className="font-extrabold text-[#193B3C]">{field.title}</h2><p className="mt-1 text-xs leading-6 text-[#829495]">{field.description}</p></div>
            <div className="space-y-3">
              {active==="acceptance"?<label className="flex items-center justify-between border border-[#E8ECE8] p-3"><span><strong className="block text-xs text-[#315456]">إرفاق QR داخل رسالة القبول</strong><span className="mt-1 block text-[10px] text-[#829495]">يتيح للمشارك عرض تذكرته عند الوصول.</span></span><input type="checkbox" checked={settings.includeQrInAcceptanceEmail} onChange={(e)=>update("includeQrInAcceptanceEmail",e.target.checked)} className="h-4 w-4 accent-[#08777B]"/></label>:null}
              <label className="flex items-center justify-between border border-[#E8ECE8] p-3"><span className="text-xs font-bold text-[#315456]">تفعيل إرسال هذه الرسالة</span><input type="checkbox" checked={active==="acceptance"?settings.sendAcceptanceEmail:active==="rejection"?settings.sendRejectionEmail:settings.sendInvitationEmail} onChange={(e)=>update(active==="acceptance"?"sendAcceptanceEmail":active==="rejection"?"sendRejectionEmail":"sendInvitationEmail",e.target.checked as never)} className="h-4 w-4 accent-[#08777B]"/></label>
            </div>
            <label className="block"><span className="text-xs font-bold text-[#315456]">عنوان الرسالة (Subject)</span><input value={String(settings[field.subject]||"")} onChange={(e)=>update(field.subject,e.target.value as never)} className={inputClass}/></label>
            <div><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-bold text-[#315456]">محتوى HTML</span><span className="text-[10px] text-[#9AA7A4]">استخدم المتغيرات الديناميكية</span></div><textarea rows={15} value={String(settings[field.html]||"")} onChange={(e)=>update(field.html,e.target.value as never)} className={textareaClass}/></div>
            <div><span className="text-xs font-bold text-[#315456]">نسخة Plain Text</span><textarea rows={5} value={String(settings[field.text]||"")} onChange={(e)=>update(field.text,e.target.value as never)} className="mt-2 w-full border border-[#DDE5E1] bg-white p-3 text-xs leading-6 text-[#193B3C] outline-none focus:border-[#08777B]"/></div>
            <div><span className="text-xs font-bold text-[#315456]">متغيرات جاهزة للإدراج</span><div className="mt-2 flex flex-wrap gap-2">{TOKENS.map((token)=><button key={token} type="button" onClick={()=>insertToken(token)} className="border border-[#DDE5E1] bg-[#F8FAF8] px-2.5 py-1.5 font-mono text-[10px] text-[#08777B] hover:border-[#08777B]">{token}</button>)}</div></div>
          </section>

          <section className="ice-card space-y-4 p-6">
            <h2 className="font-extrabold text-[#193B3C]">تغليف الرسالة</h2>
            <label className="block"><span className="text-xs font-bold text-[#315456]">لون التمييز</span><div className="mt-2 flex gap-2"><input type="color" value={settings.accentColor||"#D6A943"} onChange={(e)=>update("accentColor",e.target.value)} className="h-11 w-14 border border-[#DDE5E1] bg-white p-1"/><input value={settings.accentColor||""} onChange={(e)=>update("accentColor",e.target.value)} className="h-11 flex-1 border border-[#DDE5E1] px-3 font-mono text-xs"/></div></label>
            <label className="block"><span className="text-xs font-bold text-[#315456]">رابط بانر البريد (HTTPS)</span><input value={settings.bannerUrl||""} onChange={(e)=>update("bannerUrl",e.target.value||null)} className={inputClass} placeholder="https://example.com/banner.jpg"/></label>
          </section>

          <div className="flex flex-wrap justify-between gap-3"><Link href={"/admin/events/"+eventId+"/design"} className="text-xs font-bold text-[#08777B]">فتح مصمم هوية الفعالية ←</Link><button onClick={()=>void previewEmail()} disabled={previewing} className="inline-flex items-center gap-2 border border-[#DDE5E1] bg-white px-4 py-3 text-xs font-bold text-[#08777B] disabled:opacity-50">{previewing?<LoaderCircle size={15} className="animate-spin"/>:<Eye size={15}/>} معاينة الرسالة</button></div>
        </div>

        <aside className="ice-card h-fit overflow-hidden p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-extrabold text-[#193B3C]">معاينة البريد</h2><p className="mt-1 text-[10px] text-[#829495]">المعاينة تُنشأ من الخادم ببيانات تجريبية للتذكرة والمقعد.</p></div><div className="flex gap-1"><button onClick={()=>setPreviewMode("desktop")} className={"border p-2 "+(previewMode==="desktop"?"border-[#08777B] text-[#08777B]":"border-[#DDE5E1] text-[#829495]")} aria-label="Desktop"><Monitor size={14}/></button><button onClick={()=>setPreviewMode("mobile")} className={"border p-2 "+(previewMode==="mobile"?"border-[#08777B] text-[#08777B]":"border-[#DDE5E1] text-[#829495]")} aria-label="Mobile"><Smartphone size={14}/></button></div></div>
          {preview?<><div className="mt-4 border border-[#E8ECE8] bg-[#F8FAF8] p-3"><div className="text-[10px] text-[#829495]">Subject</div><div className="mt-1 text-xs font-bold text-[#193B3C]">{preview.subject}</div></div><div className={"mt-4 overflow-hidden border border-[#E8ECE8] bg-white p-2 "+(previewMode==="mobile"?"mx-auto max-w-[340px]":"w-full")}><iframe title="معاينة البريد" sandbox="" srcDoc={preview.html} className="h-[640px] w-full border-0"/></div></>
          :<div className="flex min-h-80 flex-col items-center justify-center text-center"><Mail size={28} className="text-[#C39A3B]"/><p className="mt-4 text-sm font-bold text-[#193B3C]">لا توجد معاينة بعد</p><p className="mt-2 max-w-xs text-xs leading-6 text-[#829495]">اضغط «معاينة الرسالة» لرؤية الشكل الذي سيتم إرساله بعد استبدال المتغيرات وإضافة QR ومخطط المقاعد.</p></div>}
        </aside>
      </div>
    </div>
  );
}
