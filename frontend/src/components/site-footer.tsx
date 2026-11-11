import Link from "next/link";
export function SiteFooter(){return <footer className="bg-[#052F30] text-white">
 <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 md:grid-cols-[1.3fr_1fr_1fr] lg:px-8">
  <div><div className="text-xl font-black tracking-widest text-[#D6A943]">ICE <span className="text-white">/ OUST</span></div><p className="mt-4 max-w-sm text-sm leading-8 text-white/65">مركز الابتكار والإبداع وريادة الأعمال بجامعة العبور للعلوم والتكنولوجيا. من الفكرة إلى التأثير.</p></div>
  <div><p className="text-sm font-bold text-[#D6A943]">روابط سريعة</p><div className="mt-4 flex flex-col gap-3 text-sm text-white/70"><Link href="/events">الفعاليات</Link><Link href="/calendar">التقويم الجامعي</Link><Link href="/admin">بوابة الإدارة</Link></div></div>
  <div><p className="text-sm font-bold text-[#D6A943]">الجامعة</p><p className="mt-4 text-sm leading-7 text-white/70">جامعة العبور للعلوم والتكنولوجيا<br/>Obour University for Science and Technology</p><a href="https://oust.edu.eg" target="_blank" rel="noreferrer" className="mt-3 inline-block text-xs font-bold text-[#D6A943]">oust.edu.eg ↗</a></div>
 </div><div className="border-t border-white/10 px-5 py-4 text-center text-[11px] text-white/45">© {new Date().getFullYear()} ICE · OUST. All rights reserved.</div>
</footer>}
