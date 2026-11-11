"use client";
import * as React from "react";
import {useRouter} from "next/navigation";
import Link from "next/link";
import {LockKeyhole,Mail,ArrowUpLeft,LoaderCircle} from "lucide-react";
import {apiFetch} from "@/lib/api-client";
export default function AdminLoginPage(){
 const router=useRouter();const [email,setEmail]=React.useState("");const [password,setPassword]=React.useState("");const [busy,setBusy]=React.useState(false);const [error,setError]=React.useState("");
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setError("");setBusy(true);try{await apiFetch("/auth/login",{method:"POST",body:JSON.stringify({email,password})});router.replace("/admin");}catch(err){setError(err instanceof Error?err.message:"تعذر تسجيل الدخول.");}finally{setBusy(false);}};
 return <main className="flex min-h-screen items-center justify-center bg-[#F7F5EE] px-5 py-12" dir="rtl"><div className="w-full max-w-md">
  <Link href="/" className="mb-8 inline-flex items-center gap-3"><div className="flex h-12 w-12 items-center justify-center bg-[#073F40] text-lg font-black text-[#D6A943]">ICE</div><div><div className="text-sm font-black tracking-wide text-[#073F40]">ICE / OUST</div><div className="mt-1 text-[10px] font-bold tracking-wider text-[#B38A2F]">EVENT MANAGEMENT</div></div></Link>
  <section className="border border-[#DDE5E1] bg-white p-8 shadow-[0_18px_55px_rgba(7,63,64,.08)] sm:p-10"><div className="eyebrow">ADMINISTRATION PORTAL</div><h1 className="mt-4 text-3xl font-black text-[#193B3C]">تسجيل الدخول</h1><p className="mt-3 text-sm leading-7 text-[#718788]">سجّل الدخول بحساب مسؤول منصة ICE لإدارة الفعاليات والقاعات.</p>
   <form onSubmit={submit} className="mt-8 space-y-5"><div><label htmlFor="email" className="mb-2 block text-xs font-bold text-[#315456]">البريد الإلكتروني</label><div className="flex items-center gap-3 border border-[#DDE5E1] px-3"><Mail size={17} className="text-[#8B9B98]"/><input id="email" type="email" required autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} className="h-12 w-full bg-transparent text-sm text-[#193B3C] outline-none" placeholder="admin@oust.edu.eg"/></div></div>
    <div><label htmlFor="password" className="mb-2 block text-xs font-bold text-[#315456]">كلمة المرور</label><div className="flex items-center gap-3 border border-[#DDE5E1] px-3"><LockKeyhole size={17} className="text-[#8B9B98]"/><input id="password" type="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} className="h-12 w-full bg-transparent text-sm text-[#193B3C] outline-none" placeholder="••••••••••••"/></div></div>
    {error?<div role="alert" className="border border-red-200 bg-red-50 px-4 py-3 text-xs leading-6 text-red-700">{error}</div>:null}
    <button disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 bg-[#073F40] text-sm font-bold text-white transition hover:bg-[#08777B] disabled:opacity-60">{busy?<LoaderCircle size={17} className="animate-spin"/>:""}دخول إلى لوحة الإدارة <ArrowUpLeft size={16}/></button>
   </form></section><p className="mt-6 text-center text-[11px] text-[#8A9691]">ICE · Innovation, Creativity & Entrepreneurship Center · OUST</p>
 </div></main>;
}
