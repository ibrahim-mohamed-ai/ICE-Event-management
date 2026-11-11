"use client";

import * as React from "react";
import {
  BookOpen, Building2, CheckCircle2, LoaderCircle, Plus, Save, Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";

type FacultyConfig = { name: string; code: string; isActive: boolean };
type AcademicLevelConfig = { name: string; code: string; isActive: boolean; order: number };
type PlatformSettings = Record<string, any>;

const DEFAULT_FACULTIES: FacultyConfig[] = [
  { name: "CS", code: "2", isActive: true },
  { name: "Business", code: "3", isActive: true },
  { name: "Pharmacy", code: "1", isActive: true },
  { name: "Engineering", code: "4", isActive: true },
];
const DEFAULT_LEVELS: AcademicLevelConfig[] = [
  { name: "First Year", code: "25", isActive: true, order: 1 },
  { name: "Second Year", code: "24", isActive: true, order: 2 },
  { name: "Third Year", code: "23", isActive: true, order: 3 },
  { name: "Fourth Year", code: "22", isActive: true, order: 4 },
  { name: "Fifth Year", code: "21", isActive: true, order: 5 },
  { name: "Sixth Year", code: "20", isActive: true, order: 6 },
];

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "تعذر حفظ الإعدادات.";
}

export default function AdminSettingsPage() {
  const [universityName, setUniversityName] = React.useState("Obour University for Science and Technology");
  const [emailDomain, setEmailDomain] = React.useState("");
  const [faculties, setFaculties] = React.useState<FacultyConfig[]>(DEFAULT_FACULTIES);
  const [levels, setLevels] = React.useState<AcademicLevelConfig[]>(DEFAULT_LEVELS);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");

  React.useEffect(() => {
    let active = true;
    apiFetch<{ data: PlatformSettings }>("/admin/settings")
      .then((response) => {
        if (!active) return;
        const data = response.data || {};
        setUniversityName(String(data.registration_university || "Obour University for Science and Technology"));
        setEmailDomain(String(data.registration_email_domain || ""));
        const configuredFaculties = data.registration_faculties_config;
        if (Array.isArray(configuredFaculties) && configuredFaculties.length) {
          setFaculties(configuredFaculties.map((item: any) => ({
            name: String(item.name || ""),
            code: String(item.code || ""),
            isActive: item.isActive !== false,
          })));
        } else if (Array.isArray(data.registration_faculties) && data.registration_faculties.length) {
          setFaculties(data.registration_faculties.map((name: string, index: number) => ({
            name: String(name), code: String(index + 1), isActive: true,
          })));
        }

        const configuredLevels = data.registration_academic_levels_config;
        if (Array.isArray(configuredLevels) && configuredLevels.length) {
          setLevels(configuredLevels.map((item: any, index: number) => ({
            name: String(item.name || ""),
            code: String(item.code || ""),
            isActive: item.isActive !== false,
            order: Number.isInteger(item.order) ? item.order : index + 1,
          })));
        }
      })
      .catch((err) => { if (active) setError(getErrorMessage(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const updateFaculty = (index: number, patch: Partial<FacultyConfig>) =>
    setFaculties((current) => current.map((item, i) => i === index ? { ...item, ...patch } : item));
  const updateLevel = (index: number, patch: Partial<AcademicLevelConfig>) =>
    setLevels((current) => current.map((item, i) => i === index ? { ...item, ...patch } : item));

  const validate = () => {
    if (!universityName.trim()) return "اسم الجامعة مطلوب.";
    if (faculties.length === 0 || faculties.some((item) => !item.name.trim())) return "أدخل اسمًا لكل كلية.";
    if (faculties.some((item) => !/^\d$/.test(item.code))) return "كود كل كلية يجب أن يكون رقمًا واحدًا من 0 إلى 9.";
    const facultyNames = faculties.map((item) => item.name.trim().toLowerCase());
    const facultyCodes = faculties.map((item) => item.code);
    if (new Set(facultyNames).size !== facultyNames.length) return "أسماء الكليات يجب أن تكون فريدة.";
    if (new Set(facultyCodes).size !== facultyCodes.length) return "أكواد الكليات يجب أن تكون فريدة.";
    if (levels.length === 0 || levels.some((item) => !item.name.trim())) return "أدخل اسمًا لكل سنة دراسية.";
    if (levels.some((item) => !/^\d{2}$/.test(item.code))) return "كود كل سنة دراسية يجب أن يتكون من رقمين.";
    if (levels.some((item) => !Number.isInteger(item.order) || item.order < 0)) return "ترتيب السنوات الدراسية يجب أن يكون رقمًا صحيحًا غير سالب.";
    const levelNames = levels.map((item) => item.name.trim().toLowerCase());
    const levelCodes = levels.map((item) => item.code);
    if (new Set(levelNames).size !== levelNames.length) return "أسماء السنوات الدراسية يجب أن تكون فريدة.";
    if (new Set(levelCodes).size !== levelCodes.length) return "أكواد السنوات الدراسية يجب أن تكون فريدة.";
    if (emailDomain.trim() && !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(emailDomain.trim())) {
      return "أدخل نطاق بريد صحيحًا مثل oust.edu.eg أو اترك الحقل فارغًا للاحتفاظ بالنطاق الحالي.";
    }
    return "";
  };

  const save = async () => {
    const validation = validate();
    if (validation) { setError(validation); return; }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/settings/registration_university", {
        method: "PATCH", body: JSON.stringify({ value: universityName.trim() }),
      });
      if (emailDomain.trim()) {
        await apiFetch("/admin/settings/registration_email_domain", {
          method: "PATCH", body: JSON.stringify({ value: emailDomain.trim().toLowerCase().replace(/^@+/, "") }),
        });
      }
      await apiFetch("/admin/settings/registration_faculties_config", {
        method: "PATCH", body: JSON.stringify({ value: faculties.map((item) => ({
          name: item.name.trim(), code: item.code, isActive: item.isActive,
        })) }),
      });
      await apiFetch("/admin/settings/registration_academic_levels_config", {
        method: "PATCH", body: JSON.stringify({ value: levels.map((item, index) => ({
          name: item.name.trim(), code: item.code, isActive: item.isActive, order: item.order ?? index + 1,
        })) }),
      });
      setNotice("تم حفظ إعدادات التسجيل بنجاح. ستستخدمها نماذج الفعاليات الجديدة والموجودة.");
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const inputClass = "h-10 w-full border border-[#DDE5E1] bg-white px-3 text-xs text-[#193B3C] outline-none focus:border-[#08777B]";

  if (loading) return <div className="flex min-h-64 items-center justify-center text-sm text-[#718788]"><LoaderCircle size={18} className="ml-2 animate-spin"/> جاري تحميل إعدادات المنصة...</div>;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><div className="eyebrow">ICE / PLATFORM CONFIGURATION</div><h1 className="mt-3 text-3xl font-black text-[#193B3C]">إعدادات المنصة</h1><p className="mt-2 text-sm text-[#718788]">إدارة معلومات الجامعة وخيارات المشاركة المستخدمة في نماذج تسجيل الفعاليات.</p></div>
        <button onClick={() => void save()} disabled={saving} className="inline-flex h-11 items-center gap-2 bg-[#073F40] px-5 text-xs font-bold text-white disabled:opacity-50">{saving?<LoaderCircle size={15} className="animate-spin"/>:<Save size={15}/>} حفظ الإعدادات</button>
      </div>

      {error?<div role="alert" className="border border-red-200 bg-red-50 p-4 text-xs leading-6 text-red-700">{error}</div>:null}
      {notice?<div role="status" className="flex items-center gap-2 border border-[#C7E5D9] bg-[#EEF8F3] p-4 text-xs font-bold text-[#217B68]"><CheckCircle2 size={15}/>{notice}</div>:null}

      <section className="ice-card space-y-5 p-6">
        <div className="flex items-center gap-2"><Building2 size={19} className="text-[#C39A3B]"/><h2 className="font-extrabold text-[#193B3C]">بيانات الجامعة</h2></div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block"><span className="text-xs font-bold text-[#315456]">اسم الجامعة</span><input value={universityName} onChange={(e)=>setUniversityName(e.target.value)} className={inputClass+" mt-2"}/></label>
          <label className="block"><span className="text-xs font-bold text-[#315456]">نطاق البريد الجامعي</span><input value={emailDomain} onChange={(e)=>setEmailDomain(e.target.value)} placeholder="oust.edu.eg" className={inputClass+" mt-2"}/><span className="mt-1 block text-[10px] text-[#829495]">اتركه فارغًا للاحتفاظ بالإعداد الحالي دون تغييره.</span></label>
        </div>
      </section>

      <section className="ice-card space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><BookOpen size={19} className="text-[#C39A3B]"/><h2 className="font-extrabold text-[#193B3C]">الكليات والأقسام</h2></div><button onClick={()=>setFaculties((current)=>[...current,{name:"",code:"",isActive:true}])} className="inline-flex items-center gap-2 border border-[#DDE5E1] px-3 py-2 text-[10px] font-bold text-[#08777B]"><Plus size={14}/> إضافة كلية</button></div>
        <p className="text-xs leading-6 text-[#829495]">كود الكلية رقم واحد فريد، ويُستخدم مع كود السنة الدراسية لتكوين بادئة رقم الطالب المكونة من 3 أرقام.</p>
        <div className="space-y-2">
          {faculties.map((faculty,index)=><div key={index} className="grid gap-2 rounded-md border border-[#E8ECE8] p-3 sm:grid-cols-[minmax(0,1fr)_100px_110px_40px] sm:items-center">
            <input aria-label="اسم الكلية" value={faculty.name} onChange={(e)=>updateFaculty(index,{name:e.target.value})} placeholder="اسم الكلية" className={inputClass}/>
            <input aria-label="كود الكلية" value={faculty.code} onChange={(e)=>updateFaculty(index,{code:e.target.value.replace(/\D/g,"").slice(0,1)})} placeholder="الكود" inputMode="numeric" className={inputClass}/>
            <label className="flex h-10 items-center gap-2 px-2 text-[10px] text-[#718788]"><input type="checkbox" checked={faculty.isActive} onChange={(e)=>updateFaculty(index,{isActive:e.target.checked})} className="accent-[#08777B]"/> مفعلة</label>
            <button aria-label="حذف الكلية" onClick={()=>setFaculties((current)=>current.filter((_,i)=>i!==index))} className="flex h-10 items-center justify-center border border-red-100 text-red-600"><Trash2 size={14}/></button>
          </div>)}
        </div>
      </section>

      <section className="ice-card space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><BookOpen size={19} className="text-[#C39A3B]"/><h2 className="font-extrabold text-[#193B3C]">السنوات الدراسية</h2></div><button onClick={()=>setLevels((current)=>[...current,{name:"",code:"",isActive:true,order:current.length+1}])} className="inline-flex items-center gap-2 border border-[#DDE5E1] px-3 py-2 text-[10px] font-bold text-[#08777B]"><Plus size={14}/> إضافة سنة</button></div>
        <p className="text-xs leading-6 text-[#829495]">كود السنة رقمين، وترتيب السنة يحدد ترتيب ظهورها في نماذج التسجيل.</p>
        <div className="space-y-2">
          {levels.map((level,index)=><div key={index} className="grid gap-2 rounded-md border border-[#E8ECE8] p-3 sm:grid-cols-[minmax(0,1fr)_100px_100px_110px_40px] sm:items-center">
            <input aria-label="اسم السنة الدراسية" value={level.name} onChange={(e)=>updateLevel(index,{name:e.target.value})} placeholder="اسم السنة" className={inputClass}/>
            <input aria-label="كود السنة" value={level.code} onChange={(e)=>updateLevel(index,{code:e.target.value.replace(/\D/g,"").slice(0,2)})} placeholder="الكود" inputMode="numeric" className={inputClass}/>
            <input aria-label="ترتيب السنة" type="number" min={0} value={level.order} onChange={(e)=>updateLevel(index,{order:Number(e.target.value)})} className={inputClass}/>
            <label className="flex h-10 items-center gap-2 px-2 text-[10px] text-[#718788]"><input type="checkbox" checked={level.isActive} onChange={(e)=>updateLevel(index,{isActive:e.target.checked})} className="accent-[#08777B]"/> مفعلة</label>
            <button aria-label="حذف السنة" onClick={()=>setLevels((current)=>current.filter((_,i)=>i!==index))} className="flex h-10 items-center justify-center border border-red-100 text-red-600"><Trash2 size={14}/></button>
          </div>)}
        </div>
      </section>
      <div className="flex justify-end"><button onClick={()=>void save()} disabled={saving} className="inline-flex h-12 items-center gap-2 bg-[#073F40] px-6 text-xs font-bold text-white disabled:opacity-50">{saving?<LoaderCircle size={15} className="animate-spin"/>:<Save size={15}/>} حفظ الإعدادات</button></div>
    </div>
  );
}
