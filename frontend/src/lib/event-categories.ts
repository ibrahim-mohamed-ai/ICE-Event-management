export const EVENT_CATEGORIES = [
  { name: "الأعياد والجوائز الرسمية", color: "#D3A23B" },
  { name: "الأنشطة التعليمية", color: "#268AA0" },
  { name: "الأنشطة الترفيهية", color: "#9073B6" },
  { name: "فعاليات داخلية", color: "#279B87" },
  { name: "فعاليات خارجية", color: "#5489C5" },
  { name: "مسابقات داخلية", color: "#D98C3E" },
  { name: "مسابقات خارجية", color: "#C09A37" },
  { name: "ورش عمل", color: "#9073B6" },
  { name: "دورات تدريبية", color: "#279B87" },
] as const;

export function categoryColor(category?: string | null): string {
  return EVENT_CATEGORIES.find((item) => item.name === category)?.color || "#08777B";
}
