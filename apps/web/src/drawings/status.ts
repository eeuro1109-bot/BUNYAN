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
import type { Profile } from "./vector/model.ts";
export function vectorStatus(v: Profile | undefined, t: Translate) {
  if (!v) return t("لم يُفحص", "Not scanned");
  return (
    {
      ready: t("مسارات أصلية", "Native paths"),
      partial: t("قراءة جزئية", "Partial"),
      empty: t("لا مسارات ظاهرة", "No visible paths"),
      raster: t("صفحة مصوّرة", "Raster page"),
      limit: t("تجاوز حد التعقيد", "Complexity limit"),
      failed: t("تعذّرت القراءة", "Read failed"),
    }[v.state] +
    " · " +
    v.count
  );
}

export function pageDetails(
  a: Analysis,
  t: Translate,
  available?: { vision: boolean; ocr: string; vector: boolean },
) {
  const byPage = new Map<number, Set<Element>>();
  for (const e of a.extracted_elements)
    for (const p of [...e.source_references, ...e.field_evidence]) {
      if (!byPage.has(p.page)) byPage.set(p.page, new Set());
      byPage.get(p.page)!.add(e);
    }
  const text = new Map(a.page_index?.map((p) => [p.page, p.marks.length]));
  return (a.sheets ?? []).map((s) => {
    const elements = [...(byPage.get(s.page) ?? [])];
    const idle = t("لم يُشغّل", "Not run"),
      unknown = t("غير مسجّل", "Unrecorded"),
      failed = t("تعذّر", "Failed");
    const present = t("متاح", "Available"),
      absent = t("غير متاح", "Unavailable");
    const marks = text.get(s.page) ?? 0;
    const confirmed = s.ocr?.words.filter(
      (w) => w.review === "confirmed" && w.raw,
    ).length;
    const vision = s.regions?.filter(
      (r) => r.state === "done" || r.state === "cached",
    ).length;
    const supported = (origin: "vision" | "ocr" | "pdf") =>
      elements.filter((e) =>
        e.field_evidence.some((f) => f.page === s.page && f.origin === origin),
      ).length;
    const used = t("عناصر مرتبطة", "Linked elements");
    const textState =
      s.textFailed || s.processing === "failed"
        ? failed
        : s.textRead || marks
          ? t("نصوص", "Marks") + " " + marks
          : s.textRead === false || s.processing === "image"
            ? idle
            : unknown;
    const visionState =
      s.processing === "fallback"
        ? failed
        : s.processing === "partial" ||
            s.regions?.some(
              (r) => r.state === "failed" || r.state === "skipped",
            )
          ? t("جزئي", "Partial")
          : vision || s.processing === "vision"
            ? t("مكتمل", "Completed")
            : idle;
    const ocrState = s.ocr
      ? [
          s.ocr.regions.some((r) => r.state === "failed") ? failed : null,
          t("كلمات", "Words") + " " + s.ocr.words.length,
          t("مؤكدة", "Confirmed") + " " + confirmed,
          used + " " + supported("ocr"),
        ]
          .filter(Boolean)
          .join(" · ")
      : idle;
    const mode = [
      t("نص", "Text") +
        " · " +
        textState +
        (a.cad ? "" : " · " + used + " " + supported("pdf")),
      "OCR · " + ocrState,
      "Vector · " + vectorStatus(s.vector, t),
      a.cad
        ? "CAD Geometry · " +
          (s.cadEntities == null ? unknown : String(s.cadEntities)) +
          (s.coordinateUnit
            ? " · " +
              t("وحدة الإحداثيات", "Coordinate unit") +
              " " +
              s.coordinateUnit
            : "") +
          " · " +
          used +
          " " +
          elements.filter(
            (e) => e.cad && e.source_references[0]?.page === s.page,
          ).length
        : null,
      "Vision · " +
        [
          visionState,
          vision != null
            ? t("مناطق ناجحة", "Successful regions") + " " + vision
            : null,
          used + " " + supported("vision"),
        ]
          .filter(Boolean)
          .join(" · "),
      available
        ? t("التوفر الآن", "Current availability") +
          " · Vision " +
          (available.vision ? present : absent) +
          " · Vector " +
          (available.vector ? present : absent) +
          " · OCR " +
          (available.ocr === "ready"
            ? present
            : available.ocr === "failed"
              ? absent
              : available.ocr === "starting"
                ? t("جارٍ التحميل", "Loading")
                : t("لم يُفحص", "Unchecked"))
        : null,
    ]
      .filter(Boolean)
      .join(" | ");
    const reason =
      !elements.length && s.processing !== "failed" && s.processing !== "image"
        ? !a.cad &&
          !s.vector?.count &&
          !s.ocr?.words.length &&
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
      message: [mode, reason, notes].filter(Boolean).join(" — "),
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
