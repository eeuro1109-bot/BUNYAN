import type { Translate } from "../preferences.tsx";
const states: Record<string, string> = {
  pending: "بانتظار المراجعة",
  approved: "مقبول هندسياً",
  rejected: "مرفوض",
  calculated: "محسوب",
  transferred: "مرحّل",
  awaiting_inputs: "بانتظار إعدادات الحساب",
  awaiting_calculator: "بانتظار حاسبة",
  written: "مكتوب",
  measured: "مقاس",
  inferred: "مستنتج",
  manual: "يدوي",
  unknown: "غير معلوم",
};
export const statusText = (s: string, t: Translate) =>
  t(states[s] ?? s, s.replaceAll("_", " "));

import type { Analysis, Element } from "./schema.ts";
type Sheet = NonNullable<Analysis["sheets"]>[number];
export function pageDetails(a: Analysis, t: Translate) {
  const byPage = new Map<number, Set<Element>>();
  for (const e of a.extracted_elements)
    for (const p of [...e.source_references, ...e.field_evidence]) {
      if (!byPage.has(p.page)) byPage.set(p.page, new Set());
      byPage.get(p.page)!.add(e);
    }
  const text = new Map(a.page_index?.map((p) => [p.page, p.marks.length]));
  return (a.sheets ?? []).map((s) => {
    const elements = [...(byPage.get(s.page) ?? [])];
    const mode = (s: Sheet) => {
      if (s.ocr?.words.length)
        return (
          "OCR · " +
          (s.processing === "vision"
            ? t("تحليل بصري ونصوص محلية", "Vision and local text")
            : t(
                "قراءة محلية بانتظار مراجعة العناصر",
                "Local transcription for element review",
              ))
        );
      switch (s.processing) {
        case "partial":
          return t(
            "تحليل جزئي · راجع المناطق",
            "Partial analysis · check regions",
          );
        case "vision":
          return t("تحليل بصري ونصي", "Visual and text analysis");
        case "image":
          return t("صورة بانتظار التحليل البصري", "Image awaiting vision");
        case "failed":
          return t(
            "تعذرت قراءة الصفحة. أعد المحاولة",
            "Page read failed. Retry",
          );
        case "fallback":
          return t("تعذّر التحليل البصري. نصوص فقط", "Vision failed. Text only");
        case "text":
          if (a.cad) return t("نصوص وكيانات CAD", "CAD text and entities");
          return t("نصوص فقط", "Text only");
        default:
          return t("لم تُسجّل طريقة القراءة", "Method not recorded");
      }
    };
    const reason =
      !elements.length && s.processing !== "failed" && s.processing !== "image"
        ? !s.ocr?.words.length &&
          !text.get(s.page) &&
          s.processing !== "vision" &&
          s.processing !== "partial"
          ? t(
              "لا نص قابل للاستخراج. استخدم OCR أو التحليل البصري أو الإدخال اليدوي",
              "No selectable text. Use OCR, vision or manual entry",
            )
          : t(
              "لم تتوفر أدلة كافية لربط البيانات بعنصر",
              "No unambiguous element associations",
            )
        : "";
    const notes = s.unresolved
      ? t(
          "بيانات غير مرتبطة أو ناقصة الوحدات",
          "Unlinked or incomplete measurements",
        ) +
        " · " +
        s.unresolved
      : "";
    return {
      ...s,
      elements,
      message: [mode(s), reason, notes].filter(Boolean).join(" — "),
    };
  });
}

export function regionLabel(value: string, t: Translate) {
  const names: Record<string, string> = {
    overview: "اللوحة كاملة",
    tile: "جزء مكبّر",
    focus: "تفصيل دقيق",
    plan: "مسقط",
    section: "مقطع",
    elevation: "واجهة",
    detail: "تفصيل",
    schedule: "جدول",
    notes: "ملاحظات",
    grid: "محاور",
    title: "عنوان اللوحة",
    legend: "مفتاح الرموز",
    scale: "مقياس الرسم",
    other: "أخرى",
    done: "مكتمل",
    cached: "مستعاد",
    failed: "تعذّر",
    skipped: "معلّق",
    located: "محدد في اللوحة",
  };
  return t(names[value] ?? value, value);
}
