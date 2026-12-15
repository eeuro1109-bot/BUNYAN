import { Decimal } from "decimal.js";
import { input, convert } from "@bunyan/units";
export const D = Decimal.clone({ precision: 60 });
export type Num = Decimal;
export const pi = D.acos(-1);
export function row(id: string) {
  return {
    id,
    shape: "direct",
    reason: "",
    note: "",
    a: "",
    b: "",
    c: "",
    points: "",
    confirmed: false,
    zone: "",
    kind: "general",
    form: "layer",
    thickness: "cm",
    state: "loose",
    swell: "",
    swellSource: "",
    density: "",
    source: "",
    status: "estimate",
    group: "",
    survey: "",
    number: "",
    species: "",
    count: "",
    size: "diameter",
    action: "keep",
    reference: "",
    classification: "",
    clause: "",
    minDiameter: "",
    maxDiameter: "",
    swellStatus: "estimate",
  };
}
export type Row = ReturnType<typeof row>;
export function requireValue(ok: unknown, ar: string, en: string): asserts ok {
  if (!ok) throw new Error(ar + " | " + en);
}
export function num(value: string, zero = false, signed = false) {
  let n: Decimal;
  try {
    const q = input(value.trim(), "ratio");
    n = new D(q.numerator.toString()).div(q.denominator.toString());
    requireValue(n.abs().lte("1e12") && n.dp() <= 15, "حدود", "limits");
  } catch {
    throw Error(
      "أدخل قيمة عشرية صالحة (حتى ١٠¹² و١٥ منزلة) | Enter a decimal up to 1e12 and 15 places",
    );
  }
  requireValue(
    signed || (zero ? n.gte(0) : n.gt(0)),
    "تحقق من إشارة القيمة أو الصفر",
    "Check sign or zero",
  );
  return n;
}
export function metres(value: string, unit: string) {
  requireValue(
    unit === "mm" || unit === "cm" || unit === "m",
    "وحدة غير صالحة",
    "Invalid unit",
  );
  num(value);
  const q = convert(input(value.trim(), unit), "m");
  return new D(q.numerator.toString()).div(q.denominator.toString());
}
export const sum = (values: Num[]) =>
  values.reduce((s, n) => s.add(n), new D(0));
export const fmt = (n: Num) =>
  n.isZero() ? "0" : n.toSignificantDigits(12).toString();
export function unique(rows: Row[]) {
  requireValue(
    rows.every((r) => r.id.trim()) &&
      new Set(rows.map((r) => r.id)).size === rows.length,
    "معرف مكرر",
    "Duplicate ID",
  );
}
