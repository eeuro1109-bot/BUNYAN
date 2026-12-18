import type { Translate } from "../preferences.tsx";
const states: Record<string, string> = {
  pending: "بانتظار المراجعة",
  approved: "مقبول هندسياً",
  rejected: "مرفوض",
  calculated: "محسوب",
  transferred: "مرحّل",
  awaiting_calculator: "بانتظار حاسبة",
  written: "مكتوب",
  measured: "مقاس",
  inferred: "مستنتج",
  manual: "يدوي",
  unknown: "غير معلوم",
};
export const statusText = (s: string, t: Translate) =>
  t(states[s] ?? s, s.replaceAll("_", " "));
