"use client";
import * as React from "react";
import Link from "next/link";
import {useParams} from "next/navigation";
import {ArrowRight,CalendarDays,MapPin,LoaderCircle,UploadCloud,CheckCircle2} from "lucide-react";
import {SiteHeader} from "@/components/site-header";
import {SiteFooter} from "@/components/site-footer";
import {apiFetch} from "@/lib/api-client";
import {apiUrl} from "@/lib/api-url";

type Option={id:string;label:string;type:"INTERNAL"|"EXTERNAL"|"CUSTOM_ACADEMIC";enabled?:boolean;codeLabel?:string;codePlaceholder?:string;codeHelpText?:string;faculties?:string[];academicYears?:string[]};
type Question={id:string;title:string;description?:string;type:string;options:any[];required:boolean;isSystem:boolean;systemKey?:string|null};
type RegistrationForm={eventId:string;eventTitle:string;eventLocation:string;startDate:string;endDate:string|null;coverImage:string|null;registrationFormEnabled:boolean;audienceMode:string;seatingMode:string;universityName:string;faculties:any[];academicLevels:any[];affiliationOptions:Option[];questions:Question[];title:string;description:string;isPublished:boolean;themeConfig?:Record<string,any>};
const systemKeys=new Set(["studentId","fullName","email","phone","affiliation","gender","faculty","academicYear","institution","nationalId","customCode"]);
export default function EventRegistrationPage(){
 const params=useParams();const id=String(params.id||"");
 const [form,setForm]=React.useState<RegistrationForm|null>(null);const [loading,setLoading]=React.useState(true);const [busy,setBusy]=React.useState(false);const [error,setError]=React.useState("");const [success,setSuccess]=React.useState(false);
 const [fullName,setFullName]=React.useState("");const [email,setEmail]=React.useState("");const [phone,setPhone]=React.useState("");const [affiliation,setAffiliation]=React.useState("");const [studentId,setStudentId]=React.useState("");const [institution,setInstitution]=React.useState("");const [nationalId,setNationalId]=React.useState("");const [gender,setGender]=React.useState("");const [faculty,setFaculty]=React.useState("");const [academicYear,setAcademicYear]=React.useState("");const [customCode,setCustomCode]=React.useState("");const [idFile,setIdFile]=React.useState<File|null>(null);const [answers,setAnswers]=React.useState<Record<string,string|string[]>>({});
 React.useEffect(()=>{let active=true;apiFetch<{data:RegistrationForm}>("/events/public/"+id).then(r=>{if(active){setForm(r.data);const internal=r.data.affiliationOptions?.find(o=>o.type==="INTERNAL");setAffiliation(internal?.id||r.data.affiliationOptions?.[0]?.id||"");}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"تعذر تحميل نموذج التسجيل.");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[id]);
 const theme:Record<string,any>={themeName:"ICE OUST",primaryColor:"#073F40",accentColor:"#D6A943",backgroundColor:"#F7F5EE",surfaceColor:"#FFFFFF",textColor:"#193B3C",mutedTextColor:"#718788",borderColor:"#DDE5E1",fontFamily:"sans",borderRadius:"rounded",buttonStyle:"solid",formHeading:"",formSubheading:"",submitButtonText:"إرسال طلب التسجيل",successTitle:"تم استلام طلبك",successMessage:"تم إرسال بيانات التسجيل بنجاح. سيتم التواصل معك عبر البريد الإلكتروني.",logoUrl:null,heroImageUrl:null,backgroundImageUrl:null,formImageUrl:null,emailBannerUrl:null,footerText:"ICE — Innovation, Creativity & Entrepreneurship Center · OUST",...form?.themeConfig};
 const radius=theme.borderRadius==="sharp"?"4px":theme.borderRadius==="soft"?"22px":"10px";
 const fontFamily=theme.fontFamily==="serif"?"Georgia,serif":theme.fontFamily==="mono"?"monospace":"Arial,Tahoma,sans-serif";
 const fieldStyle:React.CSSProperties={borderColor:theme.borderColor,color:theme.textColor,borderRadius:radius};
 const selectedOption=form?.affiliationOptions?.find(o=>o.id===affiliation);
 const customQuestions=form?.questions?.filter(q=>!systemKeys.has(q.systemKey||""))||[];
 const hasPhone=Boolean(form?.questions?.some(q=>q.systemKey==="phone"));
 const putAnswer=(questionId:string,value:string|string[])=>setAnswers(current=>({...current,[questionId]:value}));
 const handleAffiliationChange=(nextAffiliation:string)=>{
  const nextOption=form?.affiliationOptions?.find(option=>option.id===nextAffiliation);
  setAffiliation(nextAffiliation);
  if(!nextOption)return;
  if(nextOption.type==="INTERNAL"){
   setInstitution("");setNationalId("");setCustomCode("");setIdFile(null);
  }else if(nextOption.type==="CUSTOM_ACADEMIC"){
   setStudentId("");setInstitution("");setNationalId("");
   const allowedFaculties=nextOption.faculties||[];
   const allowedYears=nextOption.academicYears||[];
   if(faculty&&allowedFaculties.length>0&&!allowedFaculties.includes(faculty))setFaculty("");
   if(academicYear&&allowedYears.length>0&&!allowedYears.includes(academicYear))setAcademicYear("");
   setIdFile(null);
  }else{
   setStudentId("");setFaculty("");setAcademicYear("");setCustomCode("");
  }
  if(nextOption.type!=="EXTERNAL")setIdFile(null);
 };
 const uploadIdentityCard=async()=>{
  if(!idFile)return "";
  const body=new FormData();body.append("file",idFile);
  const response=await fetch(apiUrl("/events/upload-id-card"),{method:"POST",body,credentials:"include"});
  const raw=await response.text();let payload:any={};try{payload=raw?JSON.parse(raw):{};}catch{}
  if(!response.ok)throw new Error(payload?.message||"تعذر رفع صورة إثبات الهوية.");
  return String(payload?.data?.storageKey||"");
 };
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();setError("");if(!form)return;
  if(!selectedOption){setError("اختر نوع المشاركة أولًا.");return;}
  if(!fullName.trim()||!email.trim()){setError("الاسم والبريد الإلكتروني مطلوبان.");return;}
  for(const q of customQuestions){const value=answers[q.id];if(q.required&&(!value||(Array.isArray(value)&&!value.length)||(!Array.isArray(value)&&!String(value).trim()))){setError("يرجى الإجابة عن السؤال: "+q.title);return;}}
  if(selectedOption.type==="INTERNAL"&&!studentId.trim()){setError("رقم الطالب مطلوب للمشاركين من الجامعة.");return;}
  if(selectedOption.type==="EXTERNAL"&&(!nationalId.trim()||!institution.trim()||!idFile)){setError("المشارك الخارجي يحتاج الرقم القومي والجهة وصورة إثبات الهوية.");return;}
  if(selectedOption.type==="CUSTOM_ACADEMIC"&&!customCode.trim()){setError((selectedOption.codeLabel||"كود العضوية")+" مطلوب.");return;}
  if(selectedOption.type==="CUSTOM_ACADEMIC"&&!faculty.trim()){setError("الكلية أو القسم مطلوبان لهذا النوع من المشاركة.");return;}
  if(selectedOption.type==="CUSTOM_ACADEMIC"&&!academicYear.trim()){setError("السنة الدراسية مطلوبة لهذا النوع من المشاركة.");return;}
  if(form.questions.some(q=>q.systemKey==="gender")&&!gender){setError("اختر النوع.");return;}
  setBusy(true);
  try{
   const idCardStorageKey=selectedOption.type==="EXTERNAL"?await uploadIdentityCard():"";
   const payload={
    fullName:fullName.trim(),email:email.trim(),phone:phone.trim()||undefined,affiliation,
    studentId:selectedOption.type==="INTERNAL"?studentId.trim():undefined,
    faculty:(selectedOption.type==="INTERNAL"||selectedOption.type==="CUSTOM_ACADEMIC")?faculty||undefined:undefined,
    academicYear:(selectedOption.type==="INTERNAL"||selectedOption.type==="CUSTOM_ACADEMIC")?academicYear||undefined:undefined,
    institution:selectedOption.type==="EXTERNAL"?institution.trim():undefined,
    nationalId:selectedOption.type==="EXTERNAL"?nationalId.replace(/[\s-]/g,""):undefined,
    idCardStorageKey:idCardStorageKey||undefined,gender:gender||undefined,
    customCode:selectedOption.type==="CUSTOM_ACADEMIC"?customCode.trim():undefined,
    answers:customQuestions.map(q=>({questionId:q.id,answer:answers[q.id]??""})),
   };
   await apiFetch("/events/public/"+id+"/submit",{method:"POST",body:JSON.stringify(payload)});
   setSuccess(true);
  }catch(err){setError(err instanceof Error?err.message:"تعذر إرسال طلب التسجيل.");}
  finally{setBusy(false);}
 };
 const field="mt-2 h-12 w-full border bg-white px-3 text-sm outline-none focus:border-[#08777B]";
 const label="block text-xs font-bold text-[#315456]";
 const renderQuestion=(q:Question)=>{
  const value=answers[q.id]??"";
  const options=(q.options||[]).map((v:any)=>typeof v==="string"?v:String(v.label||v.value||v.id||""));
  if(q.type==="LongText")return <textarea rows={4} value={String(value)} onChange={e=>putAnswer(q.id,e.target.value)} className="mt-2 w-full border p-3 text-sm outline-none focus:border-[#08777B]" style={fieldStyle}/>;
  if(q.type==="Dropdown"||q.type==="SingleChoice")return <select value={String(value)} onChange={e=>putAnswer(q.id,e.target.value)} className={field} style={fieldStyle}><option value="">اختر إجابة...</option>{options.map(o=><option key={o} value={o}>{o}</option>)}</select>;
  if(q.type==="MultiChoice")return <div className="mt-3 grid gap-2 sm:grid-cols-2">{options.map(o=><label key={o} className="flex items-center gap-2 border border-[#E8ECE8] p-3 text-xs text-[#526B6B]"><input type="checkbox" checked={Array.isArray(value)&&value.includes(o)} onChange={e=>{const arr=Array.isArray(value)?value:[];putAnswer(q.id,e.target.checked?[...arr,o]:arr.filter(x=>x!==o));}} className="accent-[#08777B]"/>{o}</label>)}</div>;
  if(q.type==="YesNo")return <div className="mt-3 flex gap-4"><label className="flex items-center gap-2 text-xs"><input type="radio" name={q.id} checked={value==="Yes"} onChange={()=>putAnswer(q.id,"Yes")} className="accent-[#08777B]"/> نعم</label><label className="flex items-center gap-2 text-xs"><input type="radio" name={q.id} checked={value==="No"} onChange={()=>putAnswer(q.id,"No")} className="accent-[#08777B]"/> لا</label></div>;
  const type=q.type==="Number"?"number":q.type==="Date"?"date":q.type==="Email"?"email":q.type==="Phone"?"tel":"text";
  return <input type={type} value={String(value)} onChange={e=>putAnswer(q.id,e.target.value)} className={field} style={fieldStyle}/>;
 };
 return <><SiteHeader/><main className="min-h-[75vh]" style={{backgroundColor:theme.backgroundColor,color:theme.textColor,fontFamily,backgroundImage:theme.backgroundImageUrl?"linear-gradient(rgba(247,245,238,.78),rgba(247,245,238,.78)),url("+JSON.stringify(theme.backgroundImageUrl)+")":undefined,backgroundSize:"cover",backgroundPosition:"center"}}>
  <section className="px-5 py-12 text-white lg:px-8" style={{backgroundColor:theme.primaryColor}}><div className="mx-auto max-w-4xl"><Link href={"/events/"+id} className="inline-flex items-center gap-2 text-xs font-bold" style={{color:theme.accentColor}}><ArrowRight size={15}/> العودة للفعالية</Link><div className="eyebrow mt-8">ICE · OUST / REGISTRATION</div>{theme.logoUrl?<img src={theme.logoUrl} alt="Event logo" className="mt-5 max-h-16 max-w-44 object-contain"/>:null}<h1 className="mt-3 text-3xl font-black sm:text-4xl">{form?.eventTitle||"التسجيل في الفعالية"}</h1>{theme.heroImageUrl?<img src={theme.heroImageUrl} alt="Event cover" className="mt-6 max-h-64 w-full object-cover" style={{borderRadius:radius}}/>:null}<p className="mt-3 text-sm" style={{color:"rgba(255,255,255,.72)"}}>أكمل البيانات التالية لإرسال طلب المشاركة.</p></div></section>
  <div className="mx-auto max-w-5xl px-5 py-10">
   {loading?<div className="flex min-h-64 items-center justify-center text-sm text-[#718788]"><LoaderCircle className="ml-2 animate-spin"/> جاري تجهيز نموذج التسجيل...</div>
   :success?<div className="ice-card flex flex-col items-center p-10 text-center" style={{backgroundColor:theme.surfaceColor,borderColor:theme.borderColor,borderRadius:radius}}><CheckCircle2 size={42} style={{color:theme.accentColor}}/><h2 className="mt-5 text-2xl font-black">{theme.successTitle||"تم استلام طلبك"}</h2><p className="mt-3 max-w-lg text-sm leading-8" style={{color:theme.mutedTextColor}}>{theme.successMessage||"تم إرسال بيانات التسجيل بنجاح."}</p><Link href="/events" className="mt-6 px-6 py-3 text-xs font-bold text-white" style={{backgroundColor:theme.primaryColor,borderRadius:radius}}>العودة للفعاليات</Link></div>
   :!form?<div className="ice-card p-8 text-center"><h2 className="text-xl font-extrabold text-[#193B3C]">النموذج غير متاح</h2><p className="mt-3 text-sm text-[#718788]">{error||"قد لا يكون التسجيل مفتوحًا لهذه الفعالية."}</p></div>
   :!form.registrationFormEnabled?<div className="ice-card p-8 text-center"><h2 className="text-xl font-extrabold text-[#193B3C]">التسجيل عن طريق الدعوات</h2><p className="mt-3 text-sm text-[#718788]">هذه الفعالية لا تستخدم نموذج تسجيل عام. يرجى التواصل مع فريق التنظيم للحصول على دعوة.</p></div>
   :<form onSubmit={submit} className="ice-card space-y-7 p-6 sm:p-9" style={{backgroundColor:theme.surfaceColor,borderColor:theme.borderColor,borderRadius:radius,color:theme.textColor}}>
    {error?<div role="alert" className="border border-red-200 bg-red-50 p-3 text-xs leading-6 text-red-700">{error}</div>:null}
    {theme.formLayout==="split"&&theme.formImageUrl?<div className="grid items-center gap-5 md:grid-cols-[.85fr_1.15fr]"><img src={theme.formImageUrl} alt="Registration visual" className="h-52 w-full object-cover" style={{borderRadius:radius}}/><div>{theme.logoUrl?<img src={theme.logoUrl} alt="Event logo" className="mb-4 max-h-12 max-w-40 object-contain"/>:null}<h2 className="text-xl font-extrabold">{theme.formHeading||form.title||"بيانات المشارك"}</h2><p className="mt-2 text-sm leading-7" style={{color:theme.mutedTextColor}}>{theme.formSubheading||form.description||"يرجى إدخال بيانات صحيحة وكاملة."}</p></div></div>:<div>{theme.logoUrl?<img src={theme.logoUrl} alt="Event logo" className="mb-4 max-h-12 max-w-40 object-contain"/>:null}<h2 className="text-xl font-extrabold">{theme.formHeading||form.title||"بيانات المشارك"}</h2><p className="mt-2 text-sm leading-7" style={{color:theme.mutedTextColor}}>{theme.formSubheading||form.description||"يرجى إدخال بيانات صحيحة وكاملة."}</p></div>}
    <div className="grid gap-5 sm:grid-cols-2"><div><label className={label}>الاسم بالكامل *</label><input required value={fullName} onChange={e=>setFullName(e.target.value)} className={field} style={fieldStyle}/></div><div><label className={label}>البريد الإلكتروني *</label><input required type="email" value={email} onChange={e=>setEmail(e.target.value)} className={field} style={fieldStyle}/></div><div><label className={label}>رقم الهاتف{hasPhone?" *":""}</label><input type="tel" required={hasPhone} value={phone} onChange={e=>setPhone(e.target.value)} className={field} style={fieldStyle}/></div><div><label className={label}>نوع المشاركة *</label><select required value={affiliation} onChange={e=>handleAffiliationChange(e.target.value)} className={field} style={fieldStyle}><option value="">اختر نوع المشاركة...</option>{form.affiliationOptions?.filter(o=>o.enabled!==false).map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></div></div>
    {selectedOption?.type==="INTERNAL"?<section className="border-t border-[#E8ECE8] pt-6"><h3 className="font-extrabold text-[#193B3C]">بيانات الطالب</h3><div className="mt-4 grid gap-5 sm:grid-cols-2"><div><label className={label}>رقم الطالب *</label><input required value={studentId} onChange={e=>setStudentId(e.target.value)} className={field} style={fieldStyle}/></div><div><label className={label}>الكلية (اختياري)</label><select value={faculty} onChange={e=>setFaculty(e.target.value)} className={field} style={fieldStyle}><option value="">اختر الكلية...</option>{(form.faculties||[]).map((f:any)=><option key={f.id||f.code||f.name} value={f.name||f.label||f.code}>{f.name||f.label||f.code}</option>)}</select></div><div><label className={label}>السنة الدراسية (اختياري)</label><select value={academicYear} onChange={e=>setAcademicYear(e.target.value)} className={field} style={fieldStyle}><option value="">اختر السنة...</option>{(form.academicLevels||[]).map((a:any)=><option key={a.id||a.code||a.name} value={a.name||a.label||a.code}>{a.name||a.label||a.code}</option>)}</select></div></div></section>:null}
    {selectedOption?.type==="EXTERNAL"?<section className="border-t border-[#E8ECE8] pt-6"><h3 className="font-extrabold text-[#193B3C]">بيانات المشارك الخارجي</h3><div className="mt-4 grid gap-5 sm:grid-cols-2"><div><label className={label}>الجهة / الجامعة *</label><input required value={institution} onChange={e=>setInstitution(e.target.value)} className={field} style={fieldStyle}/></div><div><label className={label}>الرقم القومي (14 رقمًا) *</label><input required inputMode="numeric" maxLength={14} value={nationalId} onChange={e=>setNationalId(e.target.value)} className={field} style={fieldStyle}/></div></div><div className="mt-5"><label className={label}>صورة إثبات الهوية (JPG / PNG / WEBP، حتى 5MB) *</label><label className="mt-2 flex cursor-pointer items-center gap-3 border border-dashed border-[#C8D8D1] bg-[#F9FBFA] p-4 text-xs text-[#718788]"><UploadCloud size={19} className="text-[#08777B]"/><span>{idFile? idFile.name : "اختر صورة الهوية أو اسحبها هنا"}</span><input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e=>setIdFile(e.target.files?.[0]||null)}/></label></div></section>:null}
    {selectedOption?.type==="CUSTOM_ACADEMIC"?<section className="border-t border-[#E8ECE8] pt-6"><h3 className="font-extrabold text-[#193B3C]">بيانات جهة المشاركة</h3><div className="mt-4 space-y-5"><div><label className={label}>{selectedOption.codeLabel||"كود الطالب / العضو"} *</label><input required value={customCode} onChange={e=>setCustomCode(e.target.value)} placeholder={selectedOption.codePlaceholder||""} className={field} style={fieldStyle}/>{selectedOption.codeHelpText?<p className="mt-2 text-xs text-[#829495]">{selectedOption.codeHelpText}</p>:<p className="mt-2 text-xs text-[#829495]">أدخل المعرّف الرسمي الخاص بك لدى الجامعة أو الجهة الأكاديمية.</p>}</div><div className="grid gap-5 sm:grid-cols-2"><div><label className={label}>الكلية / القسم *</label>{selectedOption.faculties&&selectedOption.faculties.length>0?<select required value={faculty} onChange={e=>setFaculty(e.target.value)} className={field} style={fieldStyle}><option value="">اختر الكلية أو القسم...</option>{selectedOption.faculties.map(item=><option key={item} value={item}>{item}</option>)}</select>:<input required value={faculty} onChange={e=>setFaculty(e.target.value)} placeholder="مثال: كلية الهندسة" className={field} style={fieldStyle}/>}</div><div><label className={label}>السنة الدراسية *</label>{selectedOption.academicYears&&selectedOption.academicYears.length>0?<select required value={academicYear} onChange={e=>setAcademicYear(e.target.value)} className={field} style={fieldStyle}><option value="">اختر السنة الدراسية...</option>{selectedOption.academicYears.map(item=><option key={item} value={item}>{item}</option>)}</select>:<input required value={academicYear} onChange={e=>setAcademicYear(e.target.value)} placeholder="مثال: السنة الثانية" className={field} style={fieldStyle}/>}</div></div></div></section>:null}
    {form.questions.some(q=>q.systemKey==="gender")?<div className="border-t border-[#E8ECE8] pt-6"><label className={label}>النوع *</label><div className="mt-3 flex gap-5"><label className="flex items-center gap-2 text-xs text-[#526B6B]"><input type="radio" name="gender" value="Male" checked={gender==="Male"} onChange={e=>setGender(e.target.value)} className="accent-[#08777B]"/> ذكر</label><label className="flex items-center gap-2 text-xs text-[#526B6B]"><input type="radio" name="gender" value="Female" checked={gender==="Female"} onChange={e=>setGender(e.target.value)} className="accent-[#08777B]"/> أنثى</label></div></div>:null}
    {customQuestions.length?<div className="border-t border-[#E8ECE8] pt-6"><h3 className="font-extrabold text-[#193B3C]">أسئلة إضافية</h3><div className="mt-5 space-y-5">{customQuestions.map(q=><div key={q.id}><label className={label}>{q.title}{q.required?" *":""}</label>{q.description?<p className="mt-1 text-xs text-[#829495]">{q.description}</p>:null}{renderQuestion(q)}</div>)}</div></div>:null}
    <div className="border-t border-[#E8ECE8] pt-6"><p className="text-[11px] leading-6 text-[#829495]">بإرسال هذا النموذج، أنت تؤكد أن البيانات المدخلة صحيحة وأن فريق تنظيم الفعالية يمكنه استخدامها للتواصل معك بخصوص مشاركتك.</p><button type="submit" disabled={busy} className="mt-5 flex h-12 w-full items-center justify-center gap-2 px-4 text-sm font-bold disabled:opacity-60" style={{backgroundColor:theme.buttonStyle==="outline"?"transparent":theme.primaryColor,color:theme.buttonStyle==="outline"?theme.primaryColor:"#ffffff",border:"1px solid "+theme.primaryColor,borderRadius:theme.buttonStyle==="pill"?"999px":radius}}>{busy?<LoaderCircle size={17} className="animate-spin"/>:""}{theme.submitButtonText||"إرسال طلب التسجيل"}</button></div>
   </form>}
   {theme.footerText?<div className="mt-6 text-center text-[10px]" style={{color:theme.mutedTextColor}}>{theme.footerText}</div>:null}
  </div>
 </main><SiteFooter/></>;
}
