import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="bg-[#052F30] text-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-7 px-5 py-10 sm:flex-row sm:items-center sm:justify-between lg:px-8">
        <div>
          <div className="text-lg font-black tracking-[.16em] text-[#E6C87D]">EVENTS</div>
          <p className="mt-2 max-w-lg text-xs leading-6 text-white/60">
            منصة مخصصة لاكتشاف الفعاليات والتسجيل ومتابعة التذاكر والحضور.
          </p>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-3 text-xs font-semibold text-white/75">
          <Link href="/events" className="transition hover:text-[#E6C87D]">الفعاليات</Link>
          <Link href="/calendar" className="transition hover:text-[#E6C87D]">تقويم الفعاليات</Link>
          <Link href="/admin" className="transition hover:text-[#E6C87D]">دخول المنظمين</Link>
        </nav>
      </div>
      <div className="border-t border-white/10 px-5 py-4 text-center text-[10px] text-white/40">
        © {new Date().getFullYear()} Events Portal. All rights reserved.
      </div>
    </footer>
  );
}
