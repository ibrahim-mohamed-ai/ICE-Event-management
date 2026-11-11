import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "ICE | Event Management",
  description: "منصة إدارة الفعاليات والأنشطة — مركز الابتكار والإبداع وريادة الأعمال بجامعة العبور."
};
export default function RootLayout({children}:{children:React.ReactNode}) {
  return <html lang="ar" dir="rtl"><body>{children}</body></html>;
}
