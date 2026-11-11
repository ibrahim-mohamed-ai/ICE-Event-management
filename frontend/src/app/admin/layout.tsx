import Link from "next/link";
import {CalendarDays,LayoutDashboard,MapPinned,Settings,Ticket,ClipboardList,LogOut} from "lucide-react";
const nav=[
 {href:"/admin",label:"لوحة التحكم",icon:LayoutDashboard},
 {href:"/admin/events",label:"إدارة الفعاليات",icon:CalendarDays},
 {href:"/admin/venues",label:"قوالب القاعات",icon:MapPinned},
 {href:"/admin/registrations",label:"التسجيلات",icon:ClipboardList},
 {href:"/admin/tickets",label:"التذاكر والحضور",icon:Ticket},
 {href:"/admin/settings",label:"الإعدادات",icon:Settings}
];
export default function AdminLayout({children}:{children:React.ReactNode}){
 return <div className="admin-shell" dir="rtl">
  <aside className="admin-sidebar fixed right-0 top-0 z-30 hidden h-screen w-[260px] flex-col px-5 py-7 lg:flex">
   <Link href="/" className="mb-10 flex items-center gap-3 border-b border-white/10 pb-7"><div className="flex h-11 w-11 items-center justify-center bg-[#D6A943] text-sm font-black text-[#073F40]">ICE</div><div><div className="text-sm font-black tracking-wider">ICE / OUST</div><div className="mt-1 text-[10px] text-white/45">EVENT MANAGEMENT</div></div></Link>
   <div className="mb-3 px-3 text-[10px] font-bold tracking-widest text-[#D6A943]">مساحة الإدارة</div>
   <nav className="space-y-1">{nav.map(item=><Link key={item.href} href={item.href} className="admin-nav-link"><item.icon size={17}/>{item.label}</Link>)}</nav>
   <div className="mt-auto border-t border-white/10 pt-5"><Link href="/" className="admin-nav-link"><LogOut size={17}/>العودة للموقع</Link><div className="mt-4 px-3 text-[10px] text-white/35">ICE · OUST Platform</div></div>
  </aside>
  <div className="min-h-screen lg:mr-[260px]"><header className="flex items-center justify-between border-b border-[#DDE5E1] bg-white px-5 py-4 lg:px-8"><div><div className="text-sm font-extrabold text-[#193B3C]">مركز إدارة الفعاليات</div><div className="mt-1 text-[10px] text-[#829495]">Innovation, Creativity & Entrepreneurship Center</div></div><Link href="/" className="text-xs font-bold text-[#08777B]">عرض الموقع ↗</Link></header>
   <div className="border-b border-[#DDE5E1] bg-white px-4 py-3 lg:hidden"><nav className="flex gap-2 overflow-x-auto">{nav.map(item=><Link key={item.href} href={item.href} className="whitespace-nowrap rounded border border-[#DDE5E1] px-3 py-2 text-[11px] font-bold text-[#315456]">{item.label}</Link>)}</nav></div>
   <main className="mx-auto max-w-[1440px] p-5 lg:p-8">{children}</main>
  </div>
 </div>;
}
