"use client";
import * as React from "react";
import Link from "next/link";
import {usePathname,useRouter} from "next/navigation";
import {CalendarDays,LayoutDashboard,MapPinned,Settings,Ticket,ClipboardList,LogOut,LoaderCircle} from "lucide-react";
import {apiFetch} from "@/lib/api-client";
const nav=[{href:"/admin",label:"لوحة التحكم",icon:LayoutDashboard},{href:"/admin/events",label:"إدارة الفعاليات",icon:CalendarDays},{href:"/admin/venues",label:"قوالب القاعات",icon:MapPinned},{href:"/admin/registrations",label:"التسجيلات",icon:ClipboardList},{href:"/admin/tickets",label:"التذاكر والحضور",icon:Ticket},{href:"/admin/settings",label:"الإعدادات",icon:Settings}];
export default function AdminLayout({children}:{children:React.ReactNode}){
 const pathname=usePathname(),router=useRouter(),isLogin=pathname==="/admin/login";
 const [checking,setChecking]=React.useState(!isLogin),[user,setUser]=React.useState<{name?:string;email?:string}|null>(null);
 React.useEffect(()=>{if(isLogin){setChecking(false);return;}let active=true;apiFetch<{data:{name?:string;email?:string}|null}>("/auth/me").then(r=>{if(active){setUser(r.data);setChecking(false);}}).catch(()=>{if(active)router.replace("/admin/login");});return()=>{active=false;};},[isLogin,pathname,router]);
 if(isLogin)return <>{children}</>;
 if(checking)return <div className="flex min-h-screen items-center justify-center bg-[#F7F5EE] text-sm text-[#718788]"><LoaderCircle className="ml-2 animate-spin" size={18}/> جارٍ التحقق من صلاحية الدخول...</div>;
 const logout=async()=>{try{await apiFetch("/auth/logout",{method:"POST"});}finally{router.replace("/admin/login");}};
 return <div className="admin-shell" dir="rtl">
  <aside className="admin-sidebar fixed right-0 top-0 z-30 hidden h-screen w-[260px] flex-col px-5 py-7 lg:flex">
   <Link href="/events" className="mb-10 flex items-center gap-3 border-b border-white/10 pb-7"><div className="flex h-11 w-11 items-center justify-center bg-[#D6A943] text-[#073F40]"><CalendarDays size={22}/></div><div><div className="text-sm font-black tracking-[.14em]">EVENTS</div><div className="mt-1 text-[10px] text-white/45">EVENTS PORTAL</div></div></Link>
   <div className="mb-3 px-3 text-[10px] font-bold tracking-widest text-[#D6A943]">مساحة الإدارة</div><nav className="space-y-1">{nav.map(item=><Link key={item.href} href={item.href} className={"admin-nav-link "+(pathname===item.href||pathname.startsWith(item.href+"/")?"active":"")}><item.icon size={17}/>{item.label}</Link>)}</nav>
   <div className="mt-auto border-t border-white/10 pt-5"><div className="px-3 pb-3 text-xs text-white/75">{user?.name||user?.email||"مسؤول النظام"}</div><button onClick={()=>void logout()} className="admin-nav-link w-full text-right"><LogOut size={17}/>تسجيل الخروج</button><Link href="/events" className="admin-nav-link">↩ العودة للفعاليات</Link><div className="mt-4 px-3 text-[10px] text-white/35">EVENTS Portal</div></div>
  </aside>
  <div className="min-h-screen lg:mr-[260px]"><header className="flex items-center justify-between border-b border-[#DDE5E1] bg-white px-5 py-4 lg:px-8"><div><div className="text-sm font-extrabold text-[#193B3C]">إدارة الفعاليات</div><div className="mt-1 text-[10px] text-[#829495]">المنظمون · التسجيلات · المقاعد · التذاكر</div></div><Link href="/events" className="text-xs font-bold text-[#08777B]">عرض الفعاليات ↗</Link></header>
   <div className="border-b border-[#DDE5E1] bg-white px-4 py-3 lg:hidden"><div className="mb-2 text-xs text-[#718788]">{user?.name||user?.email}</div><nav className="flex gap-2 overflow-x-auto">{nav.map(item=><Link key={item.href} href={item.href} className="whitespace-nowrap rounded border border-[#DDE5E1] px-3 py-2 text-[11px] font-bold text-[#315456]">{item.label}</Link>)}</nav><button onClick={()=>void logout()} className="mt-3 text-xs font-bold text-[#08777B]">تسجيل الخروج</button></div>
   <main className="mx-auto max-w-[1440px] p-5 lg:p-8">{children}</main>
  </div>
 </div>;
}
