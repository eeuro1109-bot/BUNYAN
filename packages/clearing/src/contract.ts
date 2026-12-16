import { D, requireValue as check } from "./common.ts";
export const scopes = [
  "plants",
  "roots",
  "load",
  "haul",
  "disposal",
  "holes",
] as const;
export type Scope = (typeof scopes)[number];
export const sources = [
  "civil",
  "roads",
  "special",
  "boq",
  "contract",
  "drawings",
  "engineer",
] as const;
export type Source = (typeof sources)[number];
export type DocumentRule = {
  source: Source;
  clause: string;
  priority: string;
  scope: Scope;
  decision: "included" | "separate";
};
export function resolveScope(
  road: boolean,
  scope: Scope,
  rules: DocumentRule[],
) {
  const relevant = rules.filter((r) => r.scope === scope);
  if (!relevant.length) return null;
  for (const r of relevant) {
    check(
      road || r.source !== "roads",
      "R2 للطرق والجسور فقط",
      "R2 is road and bridge specific",
    );
    check(
      r.clause.trim() && /^[1-9]\d{0,3}$/.test(r.priority),
      "أدخل السند وأولوية العقد",
      "Provide clause and contract priority",
    );
  }
  const first = Math.min(...relevant.map((r) => Number(r.priority)));
  const highest = relevant.filter((r) => Number(r.priority) === first);
  check(
    new Set(highest.map((r) => r.decision)).size === 1,
    "تعارض في الوثائق بنفس الأولوية",
    "Conflicting equal priority documents",
  );
  return highest[0]!;
}
export type Line = {
  id: string;
  work: Scope | "clearing";
  unit: string;
  planned: string;
  actual: string;
  accepted: string;
  contract: string;
  approval: string;
  exception: string;
};
export function quantity(raw: string) {
  const value = raw
    .trim()
    .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
    .replaceAll("٫", ".");
  check(
    /^[0-9]{1,60}(?:\.[0-9]{1,120})?$/.test(value),
    "أدخل كمية عشرية غير سالبة",
    "Enter a nonnegative decimal quantity",
  );
  return new D(value);
}
export function approve(
  line: Line,
  existing: Line[],
  included: boolean,
  reserved: string[] = [],
) {
  check(
    !existing.some((l) => l.work === line.work),
    "العمل منقول مسبقاً",
    "Work already transferred",
  );
  validatePayment(line, included, [...reserved, ...existing.map((l) => l.id)]);
  return { ...line };
}
export function validatePayment(
  line: Omit<Line, "work"> & { work: Line["work"] | "compaction" },
  included: boolean,
  reserved: string[],
) {
  check(
    line.id.trim() && line.contract.trim() && line.approval.trim(),
    "أدخل رمز البند وسند العقد وقبول المهندس",
    "Item, contract and approval references required",
  );
  check(
    !reserved.some((id) => id.trim() === line.id.trim()),
    "البند منقول مسبقاً",
    "Item already transferred",
  );
  if (included)
    check(
      line.exception.trim() && line.exception.trim() !== line.contract.trim(),
      "يلزم سند استثناء مستقل موثّق",
      "Separate documented exception required",
    );
  check(
    ["m2", "m3", "kg", "t", "lm", "each", "trip", "ls"].includes(line.unit),
    "وحدة غير صالحة",
    "Invalid unit",
  );
  const actual = quantity(line.actual),
    accepted = quantity(line.accepted),
    planned = quantity(line.planned);
  check(
    accepted.gt(0),
    "أدخل كمية مقبولة موجبة",
    "Positive accepted quantity required",
  );
  check(
    accepted.lte(actual),
    "المقبول يتجاوز المنفذ",
    "Accepted exceeds executed",
  );
  if (["trip", "each"].includes(line.unit))
    check(
      [actual, accepted, planned].every((q) => q.isInteger()),
      "الوحدة تتطلب عدداً صحيحاً",
      "Whole counts required",
    );
  check(
    line.unit !== "trip" || line.work === "haul",
    "النقلات للنقل فقط",
    "Trips are for hauling only",
  );
}
