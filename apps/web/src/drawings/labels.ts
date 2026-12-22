import type { Translate } from "../preferences.tsx";
const labels: Record<string, string> = {
  category_id: "باب الأعمال",
  library_item_id: "بند المكتبة",
  geometry: "الشكل والإحداثيات",
  properties: "الخصائص الإضافية",
  openings: "الفتحات",
  workLeftM: "مسافة العمل يساراً (م)",
  workRightM: "مسافة العمل يميناً (م)",
  workFrontM: "مسافة العمل أماماً (م)",
  workBackM: "مسافة العمل خلفاً (م)",
  size: "الأبعاد المكتوبة",
  size_review: "ترتيب الأبعاد يحتاج مراجعة",
  area: "المساحة",
  volume: "الحجم",
  massFlow: "التدفق الكتلي",
  energy: "الطاقة",
  stress: "الإجهاد",
  time: "الزمن",
  spacing: "التباعد",
  mass: "الكتلة",
  density: "الكثافة",
  pressure: "الضغط",
  flow: "التدفق",
  force: "القوة",
  power: "القدرة",
  drawing_type: "نوع اللوحة",
  sheet_number: "رقم اللوحة",
  revision: "الإصدار",
  scale: "مقياس الرسم",
  original_unit: "وحدة الرسم",
  structural_system: "النظام الإنشائي",
  contactAreaM2: "مساحة التلامس م²",
  inclinedLengthM: "الطول المائل م",
  riserM: "القائمة م",
  treadM: "النائمة م",
  stepCount: "عدد الدرجات",
  landingVolumeM3: "حجم البسطة م³",
  pieceM3: "حجم القطعة م³",
  sectionM2: "مساحة المقطع م²",
  voidVolumeM3: "حجم الفراغات م³",
  adhesive: "معدل اللاصق",
  units: "معدل الوحدات",
  wet: "معدل المونة الرطبة",
  Edit: "تعديل",
  Approved: "قبول للمراجعة الهندسية",
  Rejected: "رفض",
  Sheet: "تعديل اللوحة",
  Text: "فهرسة النصوص",
  AI: "تحليل بصري",
  PDF: "قراءة نصوص اللوحات",
  Upload: "رفع مخطط",
  New: "جديد",
  Replace: "استبدال",
  Import: "استيراد",
  Transfer: "ترحيل",
  length: "الطول",
  width: "العرض",
  height: "الارتفاع",
  thickness: "السماكة",
  depth: "العمق",
  diameter: "القطر",
  count: "العدد",
  tag_or_name: "وسم العنصر الفريد",
  element_type: "نوع العنصر",
  floor_level: "الطابق",
  material_spec: "المواصفة",
  variant: "النوع",
  ratio: "نسبة الخلط",
  factor: "معامل الحجم الجاف",
  waste: "الهدر %",
  grade: "الصنف",
  clause: "السند",
  mortar: "المونة",
  mortarWaste: "هدر المونة %",
  unit: "الوحدة",
  application: "الاستخدام",
  threshold: "حد الخصم م²",
  billing: "الدفع",
  level: "المنسوب م",
  profile: "شكل الحفر",
  material: "رمز المادة",
  occupied: "المشغول م³",
  direction: "القطع أو الردم",
  existing: "المنسوب الطبيعي",
  design: "منسوب التصميم",
  ground: "منسوب الأرض",
  rockTop: "أعلى الصخر",
  rockBottom: "أسفل الصخر",
  wall: "جدار الأنبوب م",
  bedding: "الفرشة م",
  invert: "القاع الداخلي",
  endInvert: "القاع النهائي",
  endGround: "الأرض عند النهاية",
  slopeX: "الميل X %",
  slopeY: "الميل Y %",
  leftHV: "يسار H:V",
  rightHV: "يمين H:V",
  frontHV: "أمام H:V",
  backHV: "خلف H:V",
};
export function label(field: string, t: Translate): string {
  const k =
    field === "original_unit"
      ? field
      : field
          .replace(/^(?:drawing|dimensions_m|additional_properties)\./, "")
          .replace(/_(header|unit)$/, "")
          .replace(/^(?!size_review$)(.+)_review$/, "$1");
  const title = t(
    Object.hasOwn(labels, k) ? labels[k]! : k.replaceAll("_", " "),
    k.replaceAll("_", " "),
  );
  return (
    title +
    (field.endsWith("_review") && field !== "size_review"
      ? t(" · يحتاج مراجعة", " · review needed")
      : field.endsWith("_header")
        ? t(" · عنوان العمود", " · header")
        : field.endsWith("_unit") && field !== "original_unit"
          ? t(" · وحدة الرسم", " · units")
          : "")
  );
}
export function issueLabel(v: string, t: Translate) {
  const i = v.lastIndexOf(" · ") + 3;
  return (
    v.slice(0, i) +
    v
      .slice(i)
      .split(", ")
      .map((k) => label(k, t))
      .join(t("، ", ", "))
  );
}
