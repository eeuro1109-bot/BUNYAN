import type { Category } from "./model.ts";

// Stable internal BUNYAN identifiers. The order of the array never allocates a code.
function division(code: string, ar: string, en: string): Category {
  return Object.freeze({
    id: "division-" + code,
    code,
    parentId: null,
    name: Object.freeze({ ar, en }),
  });
}

export const earthworksDivision = division(
  "02",
  "الأعمال الترابية والحفريات والردم",
  "Earthworks, excavation and backfilling",
);
export const divisions: readonly Category[] = Object.freeze([
  division(
    "01",
    "الأعمال التحضيرية والمساحية",
    "Preliminary works and surveying",
  ),
  earthworksDivision,
  division("03", "أعمال الأسس والركائز", "Foundations and piling"),
  division("04", "الأعمال الخرسانية", "Concrete works"),
  division("05", "المنشآت المعدنية", "Metal structures"),
  division("06", "أعمال البناء بالطابوق والبلوك", "Brick and block masonry"),
  division(
    "07",
    "أعمال التسطيح والعزل",
    "Roofing, waterproofing and insulation",
  ),
  division("08", "أعمال الإنهاءات والتشطيبات", "Finishes and fit-out"),
  division("09", "الأبواب والشبابيك والواجهات", "Doors, windows and façades"),
  division("10", "الأعمال الصحية", "Plumbing and sanitary works"),
  division("11", "الأعمال الميكانيكية والتكييف", "Mechanical works and HVAC"),
  division("12", "الأعمال الكهربائية", "Electrical works"),
  division(
    "13",
    "الاتصالات والأنظمة الذكية",
    "Communications and smart systems",
  ),
  division("14", "أنظمة مكافحة الحريق", "Firefighting systems"),
  division("15", "الطرق والجسور والأنفاق", "Roads, bridges and tunnels"),
  division(
    "16",
    "السدود والري والمنشآت المائية",
    "Dams, irrigation and hydraulic structures",
  ),
  division("17", "المجاري والبنية التحتية", "Sewerage and infrastructure"),
  division("18", "المنشآت الصناعية", "Industrial facilities"),
  division(
    "19",
    "الأعمال الخارجية وتنسيق المواقع",
    "External works and landscaping",
  ),
  division(
    "20",
    "الفحوصات والسيطرة النوعية",
    "Inspections and quality control",
  ),
  division(
    "21",
    "الاختبارات والتشغيل والتسليم",
    "Testing, commissioning and handover",
  ),
  division("22", "الأعمال المؤقتة والسلامة", "Temporary works and safety"),
  division(
    "23",
    "البنود المالية والتعاقدية",
    "Financial and contractual items",
  ),
]);
