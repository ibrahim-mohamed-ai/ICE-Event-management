import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Events | منصة الفعاليات",
  description: "منصة مخصصة لاستكشاف الفعاليات، والتسجيل فيها، ومتابعة التذاكر والحضور.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="ar" dir="rtl" suppressHydrationWarning><body>{children}</body></html>;
}
