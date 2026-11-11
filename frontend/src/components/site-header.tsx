"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
const links=[{href:"/",label:"الرئيسية"},{href:"/events",label:"الفعاليات"},{href:"/calendar",label:"التقويم الجامعي"},{href:"/about",label:"عن المركز"}];
export function SiteHeader(){
 const pathname=usePathname();
 return <header className="relative z-20 border-b border-[#e6e2d8] bg-[#F7F5EE]">
  <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-5 py-5 lg:px-8">
   <Link href="/" className="flex items-center gap-3" aria-label="ICE OUST home">
    <div className="flex h-12 w-12 items-center justify-center rounded-sm bg-[#073F40] text-xl font-black tracking-tight text-[#D6A943]">ICE</div>
    <div className="leading-tight"><div className="text-sm font-extrabold tracking-wide text-[#073F40]">INNOVATION, CREATIVITY &</div><div className="text-sm font-extrabold tracking-wide text-[#073F40]">ENTREPRENEURSHIP CENTER</div><div className="mt-1 text-[10px] font-bold tracking-[.35em] text-[#C49A37]">O U S T</div></div>
   </Link>
   <nav className="hidden items-center gap-8 md:flex">{links.map(link=><Link key={link.href} href={link.href} className={"text-sm font-semibold transition-colors hover:text-[#08777B] "+(pathname===link.href?"text-[#08777B]":"text-[#315456]")}>{link.label}</Link>)}</nav>
   <div className="flex items-center gap-3"><Link href="/admin" className="hidden border border-[#073F40]/25 px-4 py-2 text-xs font-bold text-[#073F40] transition hover:bg-[#073F40] hover:text-white sm:inline-flex">دخول الإدارة ↗</Link><span className="border-r border-[#E2DED4] pr-3 text-xs font-bold tracking-wide text-[#315456]" aria-label="اللغة الحالية: العربية">AR</span></div>
  </div>
  <div className="flex gap-5 overflow-x-auto border-t border-[#e6e2d8] px-5 py-3 md:hidden">{links.map(link=><Link key={link.href} href={link.href} className="whitespace-nowrap text-xs font-semibold text-[#315456]">{link.label}</Link>)}</div>
 </header>;
}
