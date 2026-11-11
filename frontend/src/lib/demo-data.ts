export type DemoEvent = {
  id:string; title:string; category:string; date:string; time:string; location:string;
  color:"gold"|"teal"|"blue"|"purple"; description:string; featured?:boolean;
};
export const demoEvents:DemoEvent[] = [
 {id:"ice-01",title:"ملتقى الابتكار وريادة الأعمال",category:"فعاليات داخلية",date:"2026-11-14",time:"10:00 ص",location:"مركز ICE",color:"gold",description:"يوم يجمع أصحاب الأفكار والمشروعات لمشاركة التجارب وبناء فرص تعاون جديدة.",featured:true},
 {id:"ice-02",title:"ورشة تطوير المنتجات",category:"ورش عمل",date:"2026-11-16",time:"12:00 م",location:"قاعة الابتكار",color:"teal",description:"ورشة تطبيقية حول تحويل الفكرة إلى منتج قابل للاختبار."},
 {id:"ice-03",title:"مسابقة الحلول الذكية",category:"مسابقات داخلية",date:"2026-11-18",time:"11:00 ص",location:"الحرم الجامعي",color:"purple",description:"تحدٍ طلابي لتقديم حلول عملية لمشكلات واقعية."},
 {id:"ice-04",title:"ملتقى الشراكات المجتمعية",category:"فعاليات خارجية",date:"2026-11-23",time:"01:00 م",location:"مركز المؤتمرات",color:"blue",description:"لقاء للتواصل مع المؤسسات والشركاء واستكشاف فرص التعاون."},
 {id:"ice-05",title:"معسكر بناء الشركات الناشئة",category:"دورات تدريبية",date:"2026-11-26",time:"09:30 ص",location:"مركز ICE",color:"gold",description:"برنامج مكثف للتعلم بالممارسة وتطوير نماذج الأعمال."}
];
export const eventCategories=[
 {name:"الأعياد والفعاليات الرسمية",color:"#D3A23B"},{name:"الأنشطة التعليمية",color:"#268AA0"},
 {name:"الأنشطة الترفيهية",color:"#9073B6"},{name:"فعاليات داخلية",color:"#279B87"},
 {name:"فعاليات خارجية",color:"#5489C5"},{name:"مسابقات داخلية",color:"#D98C3E"},
 {name:"مسابقات خارجية",color:"#C09A37"},{name:"ورش عمل",color:"#9073B6"},{name:"دورات تدريبية",color:"#279B87"}
];
