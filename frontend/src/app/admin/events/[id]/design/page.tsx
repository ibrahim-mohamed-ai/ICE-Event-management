"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowRight, CheckCircle2, ImagePlus, LoaderCircle, Palette,
  Save, Sparkles, UploadCloud,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { apiUrl } from "@/lib/api-url";

type ThemeConfig = {
  themeName: string;
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  mutedTextColor: string;
  borderColor: string;
  fontFamily: "sans" | "serif" | "mono";
  formLayout: "centered" | "split";
  borderRadius: "sharp" | "rounded" | "soft";
  buttonStyle: "solid" | "outline" | "pill";
  logoUrl: string | null;
  heroImageUrl: string | null;
  backgroundImageUrl: string | null;
  formImageUrl: string | null;
  emailBannerUrl: string | null;
  formHeading: string;
  formSubheading: string;
  submitButtonText: string;
  successTitle: string;
  successMessage: string;
  footerText: string;
  emailFooterText: string;
};

type EventRecord = { id: string; title: string; themeConfig?: Partial<ThemeConfig> | null };

const DEFAULT_THEME: ThemeConfig = {
  themeName: "ICE OUST",
  primaryColor: "#073F40",
  accentColor: "#D6A943",
  backgroundColor: "#F7F5EE",
  surfaceColor: "#FFFFFF",
  textColor: "#193B3C",
  mutedTextColor: "#718788",
  borderColor: "#DDE5E1",
  fontFamily: "sans",
  formLayout: "centered",
  borderRadius: "rounded",
  buttonStyle: "solid",
  logoUrl: null,
  heroImageUrl: null,
  backgroundImageUrl: null,
  formImageUrl: null,
  emailBannerUrl: null,
  formHeading: "سجّل مشاركتك",
  formSubheading: "املأ البيانات التالية لإتمام التسجيل في الفعالية.",
  submitButtonText: "إرسال طلب التسجيل",
  successTitle: "تم استلام طلبك",
  successMessage: "شكرًا لاهتمامك. سيتم التواصل معك عبر البريد الإلكتروني.",
  footerText: "ICE — Innovation, Creativity & Entrepreneurship Center · OUST",
  emailFooterText: "نتطلع إلى لقائك في الفعالية.",
};

const COLORS: Array<{ key: keyof ThemeConfig; label: string }> = [
  { key: "primaryColor", label: "اللون الأساسي" },
  { key: "accentColor", label: "لون التمييز" },
  { key: "backgroundColor", label: "خلفية الصفحة" },
  { key: "surfaceColor", label: "خلفية النموذج" },
  { key: "textColor", label: "لون النص" },
  { key: "mutedTextColor", label: "النص الثانوي" },
  { key: "borderColor", label: "الحدود" },
];

const IMAGES: Array<{ key: keyof ThemeConfig; label: string; help: string }> = [
  { key: "logoUrl", label: "شعار الفعالية", help: "يظهر أعلى نموذج التسجيل." },
  { key: "heroImageUrl", label: "صورة الغلاف", help: "تظهر في مقدمة صفحة التسجيل." },
  { key: "formImageUrl", label: "الصورة الجانبية", help: "تستخدم مع تخطيط Split." },
  { key: "backgroundImageUrl", label: "صورة خلفية الصفحة", help: "صورة خلفية اختيارية لتجربة التسجيل." },
  { key: "emailBannerUrl", label: "بانر رسائل البريد", help: "يستخدم في رسائل القبول والدعوات عند توفره." },
];

function isValidColor(value: string) {
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value);
}

export default function EventDesignPage() {
  const params = useParams();
  const eventId = String(params.id || "");
  const [event, setEvent] = React.useState<EventRecord | null>(null);
  const [theme, setTheme] = React.useState<ThemeConfig>(DEFAULT_THEME);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [uploading, setUploading] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [dirty, setDirty] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    apiFetch<{ data: EventRecord }>("/events/" + eventId)
      .then((response) => {
        if (!active) return;
        setEvent(response.data);
        setTheme({ ...DEFAULT_THEME, ...(response.data.themeConfig || {}) });
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "تعذر تحميل تصميم الفعالية.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  const update = <K extends keyof ThemeConfig>(key: K, value: ThemeConfig[K]) => {
    setTheme((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setNotice("");
  };

  const uploadImage = async (key: keyof ThemeConfig, file: File | undefined) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("صيغة الصورة غير مدعومة. استخدم PNG أو JPG أو WebP.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("حجم الصورة يجب ألا يتجاوز 10MB.");
      return;
    }
    setUploading(String(key));
    setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(apiUrl("/events/" + eventId + "/theme-assets"), {
        method: "POST",
        body,
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      const raw = await response.text();
      let payload: any = {};
      try { payload = raw ? JSON.parse(raw) : {}; } catch { /* response validation below */ }
      if (!response.ok) throw new Error(payload?.message || "تعذر رفع الصورة.");
      const imageUrl = payload?.data?.url;
      if (typeof imageUrl !== "string" || !imageUrl.startsWith("/")) throw new Error("لم يرجع الخادم رابط صورة صالحًا.");
      update(key, imageUrl as ThemeConfig[typeof key]);
      setNotice("تم رفع الصورة. احفظ التصميم لتطبيق التغييرات.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر رفع الصورة.");
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch<{ data?: EventRecord }>("/events/" + eventId, {
        method: "PATCH",
        body: JSON.stringify({ themeConfig: theme }),
      });
      if (response.data?.themeConfig) setTheme({ ...DEFAULT_THEME, ...response.data.themeConfig });
      setDirty(false);
      setNotice("تم حفظ هوية الفعالية بنجاح.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر حفظ هوية الفعالية.");
    } finally {
      setSaving(false);
    }
  };

  const radius = theme.borderRadius === "sharp" ? "3px" : theme.borderRadius === "soft" ? "22px" : "10px";
  const fontFamily = theme.fontFamily === "serif" ? "Georgia,serif" : theme.fontFamily === "mono" ? "monospace" : "Arial,Tahoma,sans-serif";
  const inputClass = "mt-2 h-11 w-full border bg-white px-3 text-sm outline-none";
  const previewStyle: React.CSSProperties = {
    backgroundColor: theme.backgroundColor,
    color: theme.textColor,
    fontFamily,
    borderColor: theme.borderColor,
    borderRadius: radius,
    backgroundImage: theme.backgroundImageUrl ? "linear-gradient(rgba(247,245,238,.82),rgba(247,245,238,.82)),url(" + JSON.stringify(theme.backgroundImageUrl) + ")" : undefined,
    backgroundSize: "cover",
    backgroundPosition: "center",
  };

  if (loading) return <div className="flex min-h-64 items-center justify-center text-sm text-[#718788]"><LoaderCircle size={18} className="ml-2 animate-spin"/> جاري تحميل تصميم الفعالية...</div>;
  if (!event) return <div className="space-y-4"><Link href={"/admin/events/" + eventId} className="text-xs font-bold text-[#08777B]">العودة للفعالية</Link><div role="alert" className="border border-red-200 bg-red-50 p-4 text-xs text-red-700">{error || "الفعالية غير موجودة."}</div></div>;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Link href={"/admin/events/" + eventId} className="inline-flex items-center gap-2 text-xs font-bold text-[#08777B]"><ArrowRight size={15}/> العودة للفعالية</Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><div className="eyebrow">EVENT / BRAND DESIGNER</div><h1 className="mt-3 text-3xl font-black text-[#193B3C]">مصمم هوية الفعالية</h1><p className="mt-2 text-sm text-[#718788]">تحكم في ألوان وصور وتجربة التسجيل الخاصة بـ {event.title}، بشكل مستقل عن باقي الفعاليات.</p></div>
        <button type="button" onClick={() => void save()} disabled={saving || !!uploading || !dirty} className="inline-flex h-11 items-center gap-2 bg-[#073F40] px-5 text-xs font-bold text-white disabled:opacity-50">{saving ? <LoaderCircle size={15} className="animate-spin"/> : <Save size={15}/>} {saving ? "جاري الحفظ..." : "حفظ الهوية"}</button>
      </div>

      {error ? <div role="alert" className="border border-red-200 bg-red-50 p-4 text-xs leading-6 text-red-700">{error}</div> : null}
      {notice ? <div role="status" className="flex items-center gap-2 border border-[#C7E5D9] bg-[#EEF8F3] p-4 text-xs font-bold text-[#217B68]"><CheckCircle2 size={15}/>{notice}</div> : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(380px,.85fr)]">
        <div className="space-y-6">
          <section className="ice-card space-y-5 p-6">
            <div className="flex items-center gap-2"><Palette size={18} className="text-[#C39A3B]"/><h2 className="font-extrabold text-[#193B3C]">الألوان والخطوط</h2></div>
            <label className="block"><span className="text-xs font-bold text-[#315456]">اسم الهوية</span><input value={theme.themeName} maxLength={60} onChange={(e)=>update("themeName",e.target.value)} className={inputClass}/></label>
            <div className="grid gap-4 sm:grid-cols-2">
              {COLORS.map((field) => {
                const value = String(theme[field.key] || "");
                return <label key={String(field.key)} className="block"><span className="text-xs font-bold text-[#315456]">{field.label}</span><div className="mt-2 flex gap-2"><input type="color" aria-label={field.label} value={isValidColor(value) ? value : "#073F40"} onChange={(e)=>update(field.key,e.target.value)} className="h-11 w-14 border border-[#DDE5E1] bg-white p-1"/><input value={value} maxLength={7} onChange={(e)=>update(field.key,e.target.value as ThemeConfig[typeof field.key])} className="h-11 min-w-0 flex-1 border border-[#DDE5E1] bg-white px-3 font-mono text-xs uppercase outline-none"/></div>{!isValidColor(value)?<span className="mt-1 block text-[10px] text-red-600">أدخل HEX صحيحًا مثل #073F40.</span>:null}</label>;
              })}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block"><span className="text-xs font-bold text-[#315456]">نوع الخط</span><select value={theme.fontFamily} onChange={(e)=>update("fontFamily",e.target.value as ThemeConfig["fontFamily"])} className={inputClass}><option value="sans">Sans</option><option value="serif">Serif</option><option value="mono">Mono</option></select></label>
              <label className="block"><span className="text-xs font-bold text-[#315456]">تخطيط النموذج</span><select value={theme.formLayout} onChange={(e)=>update("formLayout",e.target.value as ThemeConfig["formLayout"])} className={inputClass}><option value="centered">Centered</option><option value="split">Split</option></select></label>
              <label className="block"><span className="text-xs font-bold text-[#315456]">انحناء الحواف</span><select value={theme.borderRadius} onChange={(e)=>update("borderRadius",e.target.value as ThemeConfig["borderRadius"])} className={inputClass}><option value="sharp">Sharp</option><option value="rounded">Rounded</option><option value="soft">Soft</option></select></label>
              <label className="block"><span className="text-xs font-bold text-[#315456]">شكل الزر</span><select value={theme.buttonStyle} onChange={(e)=>update("buttonStyle",e.target.value as ThemeConfig["buttonStyle"])} className={inputClass}><option value="solid">Solid</option><option value="outline">Outline</option><option value="pill">Pill</option></select></label>
            </div>
          </section>

          <section className="ice-card space-y-5 p-6">
            <div className="flex items-center gap-2"><ImagePlus size={18} className="text-[#C39A3B]"/><h2 className="font-extrabold text-[#193B3C]">صور الفعالية</h2></div>
            {IMAGES.map((field) => {
              const value = theme[field.key] as string | null;
              return <div key={String(field.key)} className="border-b border-[#EEF1EE] pb-5 last:border-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-xs font-bold text-[#315456]">{field.label}</div><p className="mt-1 text-[10px] text-[#829495]">{field.help}</p></div><label className="inline-flex cursor-pointer items-center gap-2 border border-[#DDE5E1] px-3 py-2 text-[10px] font-bold text-[#08777B]"><UploadCloud size={14}/>{uploading === field.key ? "جاري الرفع..." : "رفع صورة"}<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={!!uploading} onChange={(e)=>{const file=e.target.files?.[0];e.target.value="";void uploadImage(field.key,file);}}/></label></div>
                <input value={value || ""} onChange={(e)=>update(field.key,e.target.value ? e.target.value : null)} placeholder="رابط HTTPS أو مسار صورة محفوظ" className={inputClass}/>
                {value ? <div className="mt-3 flex items-center gap-3 rounded-md border border-[#E8ECE8] bg-[#FAFBFA] p-2"><img src={value} alt={field.label} className="h-16 w-24 rounded object-cover" onError={(e)=>{e.currentTarget.style.visibility="hidden";}}/><button type="button" onClick={()=>update(field.key,null)} className="mr-auto text-[10px] font-bold text-red-600">إزالة</button></div> : null}
              </div>;
            })}
            <div className="rounded-md border border-[#E8D7B1] bg-[#FBF4E5] p-3 text-[10px] leading-6 text-[#8B6B2A]">يدعم رفع PNG/JPEG/WebP حتى 10MB. مسارات الملفات تُرفع إلى تخزين المنصة، وليست روابط مؤقتة من جهازك.</div>
          </section>

          <section className="ice-card space-y-4 p-6">
            <div className="flex items-center gap-2"><Sparkles size={18} className="text-[#C39A3B]"/><h2 className="font-extrabold text-[#193B3C]">نصوص صفحة التسجيل</h2></div>
            {([
              ["formHeading","عنوان النموذج",120],
              ["formSubheading","وصف النموذج",500],
              ["submitButtonText","نص زر الإرسال",50],
              ["successTitle","عنوان رسالة النجاح",120],
              ["successMessage","رسالة النجاح",600],
              ["footerText","نص التذييل",220],
              ["emailFooterText","تذييل البريد الإلكتروني",500],
            ] as Array<[keyof ThemeConfig,string,number]>).map(([key,label,max]) => <label key={String(key)} className="block"><span className="text-xs font-bold text-[#315456]">{label}</span><textarea rows={key==="formSubheading"||key==="successMessage"||key==="emailFooterText"?3:2} maxLength={max} value={String(theme[key]||"")} onChange={(e)=>update(key,e.target.value as ThemeConfig[typeof key])} className="mt-2 w-full border border-[#DDE5E1] bg-white p-3 text-sm outline-none focus:border-[#08777B]"/></label>)}
          </section>
        </div>

        <aside className="space-y-4">
          <section className="ice-card overflow-hidden p-5" style={previewStyle}>
            <div className="mb-4 flex items-center justify-between"><span className="text-[10px] font-bold tracking-[.18em]" style={{color:theme.accentColor}}>LIVE PREVIEW</span><span className="text-[10px] opacity-60">{theme.themeName}</span></div>
            {theme.heroImageUrl ? <img src={theme.heroImageUrl} alt="Event cover" className="mb-4 h-36 w-full object-cover" style={{borderRadius:radius}}/> : null}
            <div className="mx-auto max-w-sm border p-5 shadow-sm" style={{backgroundColor:theme.surfaceColor,borderColor:theme.borderColor,borderRadius:radius}}>
              {theme.formLayout === "split" && theme.formImageUrl ? <div className="mb-4 grid grid-cols-[.8fr_1.2fr] items-center gap-3"><img src={theme.formImageUrl} alt="Form side image" className="h-24 w-full object-cover" style={{borderRadius:radius}}/><div>{theme.logoUrl ? <img src={theme.logoUrl} alt="Event logo" className="mb-2 max-h-8 max-w-24 object-contain"/> : null}<h2 className="text-sm font-black" style={{color:theme.textColor}}>{theme.formHeading || "سجّل مشاركتك"}</h2><p className="mt-1 text-[10px] leading-5" style={{color:theme.mutedTextColor}}>{theme.formSubheading || "املأ البيانات التالية لإتمام التسجيل."}</p></div></div> : <>{theme.logoUrl ? <img src={theme.logoUrl} alt="Event logo" className="mx-auto mb-4 max-h-14 max-w-40 object-contain"/> : null}<h2 className="text-xl font-black" style={{color:theme.textColor}}>{theme.formHeading || "سجّل مشاركتك"}</h2><p className="mt-2 text-xs leading-6" style={{color:theme.mutedTextColor}}>{theme.formSubheading || "املأ البيانات التالية لإتمام التسجيل."}</p></>}
              <div className="mt-5 space-y-3"><div className="h-10 border px-3 py-2 text-[10px]" style={{borderColor:theme.borderColor,color:theme.mutedTextColor}}>الاسم بالكامل</div><div className="h-10 border px-3 py-2 text-[10px]" style={{borderColor:theme.borderColor,color:theme.mutedTextColor}}>البريد الإلكتروني</div><button type="button" className="w-full px-4 py-3 text-xs font-bold" style={{backgroundColor:theme.buttonStyle==="outline"?"transparent":theme.primaryColor,color:theme.buttonStyle==="outline"?theme.primaryColor:"#fff",border:"1px solid "+theme.primaryColor,borderRadius:theme.buttonStyle==="pill"?"999px":radius}}>{theme.submitButtonText || "إرسال طلب التسجيل"}</button></div>
            </div>
            {theme.footerText ? <p className="mt-4 text-center text-[10px]" style={{color:theme.mutedTextColor}}>{theme.footerText}</p> : null}
          </section>
          <section className="ice-card space-y-3 p-5">
            <h3 className="text-sm font-extrabold text-[#193B3C]">معلومات التطبيق</h3>
            <p className="text-xs leading-6 text-[#718788]">كل فعالية لها Theme مستقل. التصميم المحفوظ يطبق على نموذج التسجيل العام ويُستخدم في تغليف رسائل الفعالية.</p>
            <Link href={"/events/" + eventId + "/register"} target="_blank" className="inline-flex items-center gap-2 text-xs font-bold text-[#08777B]">فتح صفحة التسجيل <ArrowRight size={14}/></Link>
            <Link href={"/admin/events/" + eventId + "/settings"} className="block text-xs font-bold text-[#08777B]">إعدادات البريد الإلكتروني ←</Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
