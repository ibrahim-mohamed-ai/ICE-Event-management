"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, ClipboardList } from "lucide-react";

const links = [
  { href: "/events", label: "الفعاليات" },
  { href: "/calendar", label: "تقويم الفعاليات" },
];

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 border-b border-[#DDE5E1] bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-5 px-5 py-3.5 lg:px-8">
        <Link href="/events" className="flex shrink-0 items-center gap-3" aria-label="منصة الفعاليات">
          <span className="flex h-11 w-11 items-center justify-center bg-[#073F40] text-[#E6C87D]">
            <CalendarDays size={22} />
          </span>
          <span>
            <span className="block text-base font-black tracking-[.12em] text-[#073F40]">EVENTS</span>
            <span className="mt-0.5 block text-[10px] font-semibold text-[#718788]">منصة الفعاليات</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-8 md:flex">
          {links.map((link) => {
            const active = pathname === link.href || pathname.startsWith(link.href + "/");
            return (
              <Link
                key={link.href}
                href={link.href}
                className={"border-b-2 py-2 text-sm font-bold transition-colors hover:text-[#08777B] " + (active ? "border-[#D6A943] text-[#08777B]" : "border-transparent text-[#315456]")}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <Link href="/admin" className="inline-flex shrink-0 items-center gap-2 bg-[#073F40] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#08777B]">
          <ClipboardList size={15} />
          <span className="hidden sm:inline">دخول المنظمين</span>
          <span className="sm:hidden">المنظمون</span>
        </Link>
      </div>

      <nav className="flex gap-6 overflow-x-auto border-t border-[#EEF1EE] px-5 py-2.5 md:hidden">
        {links.map((link) => (
          <Link key={link.href} href={link.href} className="whitespace-nowrap text-xs font-bold text-[#315456]">
            {link.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
