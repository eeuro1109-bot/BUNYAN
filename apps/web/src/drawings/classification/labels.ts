import type { Translate } from "../../preferences.tsx";
import { library } from "../../library/catalog.ts";
import { choices } from "../bridge.ts";
import type { Candidate } from "./model.ts";
const titles: Record<string, string> = {
  element: "عنصر",
  dimension: "قياس",
  quantity: "عدد أو كمية",
  material: "مادة أو مواصفة",
  grade: "رتبة مادة",
  axis: "محور",
  level: "منسوب",
  scale: "مقياس رسم",
  sheet: "رقم اللوحة",
  revision: "إصدار",
  note: "ملاحظة",
  schedule: "جدول",
  legend: "مفتاح رموز",
  space: "غرفة أو منطقة",
  unknown: "معلومة غير مصنفة",
  manual: "اختيار المهندس",
  unclassified: "غير مصنّف",
  ambiguous: "ملتبس · يتطلب مراجعة",
  suggested: "اقتراح بانتظار الاعتماد",
  correction: "تصحيح يدوي محفوظ",
  direct: "تسمية موثقة",
  geometry: "مسار متجهي عند الموضع",
  context: "سياق اللوحة أو الطابق",
  nearby: "نص قريب",
  conflict: "أدلة متعارضة",
  insufficient: "أدلة غير كافية",
  unavailable: "لا تتوفر حاسبة مرتبطة",
  metadata: "بيانات وصفية",
  dictionary: "قاموس المشروع",
  vision: "الرؤية",
  vector: "متجهات",
  mapping: "قاموس أو مفتاح رموز",
};
export function caption(k: string, t: Translate) {
  return t(titles[k] ?? k, k.replaceAll("_", " "));
}
export function targetName(
  x: Pick<Candidate, "category_id" | "library_item_id">,
  t: Translate,
) {
  const c = library.getCategory(x.category_id),
    item = choices(x.category_id).find((v) => v.id === x.library_item_id);
  return c
    ? [c.code, t(c.name.ar, c.name.en), item ? t(item.ar, item.en) : null]
        .filter(Boolean)
        .join(" · ")
    : t("رابط غير متاح", "Unavailable link");
}
