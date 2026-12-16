import { D, num, requireValue as check, type Num } from "../common.ts";
import {
  densityReading,
  targetDensity,
  relativeCompaction,
  positive,
  nonnegative,
  type DensityInput,
} from "./physics.ts";

export const compactionReferences = {
  civil: "م.ب.ع 300",
  roads: "المواصفات العامة العراقية للطرق والجسور",
  standard: ["ASTM D698", "AASHTO T99"],
  modified: ["ASTM D1557", "AASHTO T180"],
  sandCone: "ASTM D1556",
  nuclear: "ASTM D6938",
} as const;
export type Evidence = {
  number: string;
  edition: string;
  clause: string;
  source: string;
  status: "verified" | "review" | "unavailable";
  adoption: string;
};
export function documented(ref: Evidence | undefined) {
  return (
    !!ref &&
    ref.status === "verified" &&
    [ref.number, ref.edition, ref.clause, ref.source, ref.adoption].every((s) =>
      s.trim(),
    )
  );
}
export type Acceptance = "pass" | "fail" | "insufficient";
export type Oversize = {
  reference: Evidence;
  sieveMm: string;
  dryPercent: string;
} & (
  | {
      method: "additiveVolumes";
      coarseDensity: string;
      coarseMoisture?: string;
    }
  | {
      method: "certified";
      correctedDry: string;
      correctedMoisture?: string;
      report: string;
    }
);
export type Fraction = "whole" | "fine";
function corrected(
  dry: Num,
  w: Num | null,
  o: Oversize | undefined,
  trace: string[],
) {
  if (!o) return { dry, w };
  check(
    documented(o.reference),
    "يلزم سند معتمد لتصحيح الحبيبات الكبيرة",
    "Approved oversize correction procedure required",
  );
  num(o.sieveMm);
  const p = num(o.dryPercent).div(100),
    fine = new D(1).minus(p);
  check(
    p.lt(1),
    "نسبة الحبيبات الكبيرة أقل من 100%",
    "Oversize fraction must be below 100%",
  );
  if (o.method === "certified") {
    check(o.report.trim(), "أدخل تقرير التصحيح", "Enter correction report");
    const value = num(o.correctedDry);
    trace.push("ρ corrected = " + value + " kg/m³ · " + o.report);
    return { dry: value, w: nonnegative(o.correctedMoisture) };
  }
  check(
    o.method === "additiveVolumes",
    "طريقة تصحيح غير معروفة",
    "Unknown correction method",
  );
  const coarse = num(o.coarseDensity);
  const value = new D(1).div(fine.div(dry).add(p.div(coarse)));
  trace.push(
    "ρ whole = 1 / (" +
      fine +
      " / " +
      dry +
      " + " +
      p +
      " / " +
      coarse +
      ") = " +
      value +
      " kg/m³",
  );
  const wc = nonnegative(o.coarseMoisture);
  const moisture = w && wc ? w.mul(fine).add(wc.mul(p)) : null;
  if (moisture)
    trace.push(
      "w whole = " +
        w +
        " × " +
        fine +
        " + " +
        wc +
        " × " +
        p +
        " = " +
        moisture +
        " %",
    );
  return { dry: value, w: moisture };
}
export type ProctorInput = {
  id: string;
  lot: string;
  method: "standard" | "modified";
  reference: Evidence;
  fraction: Fraction;
  correction?: Oversize;
  points: DensityInput[];
  mode: "laboratory" | "fit";
  maximum?: string;
  optimum?: string;
};
type Point = { w: Num; dry: Num };
function fitPeak(points: Point[], trace: string[]) {
  if (points.length < 3) return null;
  const i = points.reduce(
    (best, p, j) => (p.dry.gt(points[best]!.dry) ? j : best),
    0,
  );
  const l = points[i - 1],
    m = points[i]!,
    r = points[i + 1];
  if (!l || !r || points.some((p, j) => j !== i && p.dry.eq(m.dry)))
    return null;
  // Centred three-point interpolation around the unique measured interior peak.
  const a1 = m.dry.minus(l.dry).div(m.w.minus(l.w)),
    a2 = r.dry.minus(m.dry).div(r.w.minus(m.w));
  const a = a2.minus(a1).div(r.w.minus(l.w)),
    b = a1.minus(a.mul(l.w.minus(m.w)));
  if (!a.lt(0)) return null;
  const w = m.w.minus(b.div(a.mul(2)));
  if (w.lt(l.w) || w.gt(r.w)) return null;
  function evaluate(x: Num) {
    const t = x.minus(m.w);
    return a.mul(t).add(b).mul(t).add(m.dry);
  }
  const dry = evaluate(w);
  trace.push(
    "u = w − " + m.w + " · ρ = " + a + "u² + " + b + "u + " + m.dry,
    "OMC = " +
      m.w +
      " − " +
      b +
      " / (2 × " +
      a +
      ") = " +
      w +
      " % · MDD = " +
      dry +
      " kg/m³",
  );
  const curve = Array.from({ length: 61 }, (_, j) => {
    const x = l.w.add(r.w.minus(l.w).mul(j).div(60));
    return { w: x, dry: evaluate(x) };
  });
  return { w, dry, curve, limits: [l.w, r.w], a, b, origin: m };
}
function verifyMethod(
  ref: Evidence,
  method: "standard" | "modified" | "sandCone" | "nuclear" | "other",
) {
  const code = ref.number.toUpperCase().replace(/[\s.-]/g, "");
  const known = Object.entries(compactionReferences).filter(
    ([k]) => k !== "civil" && k !== "roads",
  );
  for (const [k, list] of known)
    for (const name of [list].flat()) {
      if (code.startsWith(name.replace(/\s/g, "")))
        check(
          k === method,
          "طريقة الفحص لا تتطابق مع رقم المرجع",
          "Test method and standard designation disagree",
        );
    }
}
export function proctorCurve(lab: ProctorInput) {
  const trace: string[] = [];
  check(
    ["fine", "whole"].includes(lab.fraction) &&
      lab.id.trim() &&
      lab.lot.trim() &&
      ["standard", "modified"].includes(lab.method) &&
      ["laboratory", "fit"].includes(lab.mode),
    "تحقق من هوية وطريقة بروكتور",
    "Check Proctor identity and method",
  );
  verifyMethod(lab.reference, lab.method);
  check(
    !lab.correction || lab.fraction === "fine",
    "لا تصحح العينة الكاملة مرتين",
    "Do not correct whole-material results twice",
  );
  const points = lab.points
    .map((p) => {
      const { w, dry } = densityReading(p, trace);
      check(
        w && dry,
        "أكمل رطوبة وكثافة كل نقطة مختبرية",
        "Complete moisture and density for each laboratory point",
      );
      return { w, dry };
    })
    .sort((a, b) => a.w.cmp(b.w));
  check(
    points.every((p, i) => !i || p.w.gt(points[i - 1]!.w)),
    "رطوبات مختبرية مكررة، افصل العينات أو استخدم متوسطاً معتمداً",
    "Duplicate moisture points. Separate samples or use an approved average",
  );
  const fit = lab.mode === "fit" ? fitPeak(points, trace) : null;
  const maximum =
    lab.mode === "fit" ? (fit?.dry ?? null) : positive(lab.maximum);
  const optimum =
    lab.mode === "fit" ? (fit?.w ?? null) : nonnegative(lab.optimum);
  const result = maximum
    ? corrected(maximum, optimum, lab.correction, trace)
    : null;
  return {
    id: lab.id,
    lot: lab.lot,
    method: lab.method,
    points,
    fit,
    maximum: result?.dry ?? null,
    optimum: result ? result.w : optimum,
    rawMaximum: maximum,
    rawOptimum: optimum,
    fraction: lab.correction ? "whole" : lab.fraction,
    trace,
  };
}
export type FieldReading = {
  id: string;
  date: string;
  location: string;
  layer: string;
  lot: string;
  labId: string;
  method: "sandCone" | "nuclear" | "other";
  reference: Evidence;
  fraction: Fraction;
  measurement: DensityInput;
  correction?: Oversize;
};
export type CompactionLimits = {
  reference: Evidence;
  required: string;
  minMoisture?: string;
  maxMoisture?: string;
};
export function compactionQuality(
  lab: ProctorInput,
  limits: CompactionLimits,
  readings: FieldReading[],
) {
  const result = proctorCurve(lab);
  const required = positive(limits.required),
    min = nonnegative(limits.minMoisture),
    max = nonnegative(limits.maxMoisture);
  check(
    !min || !max || min.lte(max),
    "حدود الرطوبة متعارضة",
    "Moisture limits reversed",
  );
  const target =
    required && result.maximum ? targetDensity(result.maximum, required) : null;
  if (target)
    result.trace.push(
      "ρ target = " +
        result.maximum +
        " × " +
        required +
        " / 100 = " +
        target +
        " kg/m³",
    );
  check(
    new Set(readings.map((r) => r.id.trim())).size === readings.length,
    "معرّفات فحص مكررة",
    "Duplicate field test IDs",
  );
  const tests = readings.map((r) => {
    check(
      ["fine", "whole"].includes(r.fraction) &&
        r.id.trim() &&
        r.lot === lab.lot &&
        r.labId === lab.id &&
        ["sandCone", "nuclear", "other"].includes(r.method),
      "اربط الفحص بنفس الدفعة ومرجع بروكتور",
      "Match field test to its lot and Proctor record",
    );
    verifyMethod(r.reference, r.method);
    if (r.date)
      check(
        /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
          Number.isFinite(Date.parse(r.date)) &&
          new Date(r.date).toISOString().slice(0, 10) === r.date,
        "تاريخ فحص غير صالح",
        "Invalid field test date",
      );
    check(
      !r.correction || r.fraction === "fine",
      "لا تكرر تصحيح الحبيبات",
      "Duplicate oversize correction",
    );
    const trace: string[] = [],
      sample = densityReading(r.measurement, trace);
    const adjusted = sample.dry
      ? corrected(sample.dry, sample.w, r.correction, trace)
      : null;
    const same = result.fraction === (r.correction ? "whole" : r.fraction);
    const rc =
      same && adjusted && result.maximum
        ? relativeCompaction(adjusted.dry, result.maximum)
        : null;
    if (rc)
      trace.push(
        "RC = " +
          adjusted!.dry +
          " / " +
          result.maximum +
          " × 100 = " +
          rc +
          " %",
      );
    const evidence = !!(
      r.location.trim() &&
      r.date &&
      r.layer.trim() &&
      documented(r.reference) &&
      documented(lab.reference) &&
      documented(limits.reference)
    );
    const moisture = adjusted ? adjusted.w : sample.w;
    const checks: (boolean | null)[] = [
      rc && required ? rc.gte(required) : null,
    ];
    if (min) checks.push(moisture ? moisture.gte(min) : null);
    if (max) checks.push(moisture ? moisture.lte(max) : null);
    const status: Acceptance =
      !same || !evidence
        ? "insufficient"
        : checks.includes(false)
          ? "fail"
          : checks.includes(null)
            ? "insufficient"
            : "pass";
    return { record: r, sample, adjusted, rc, same, evidence, status, trace };
  });
  const status: Acceptance = tests.some((t) => t.status === "fail")
    ? "fail"
    : tests.length && tests.every((t) => t.status === "pass")
      ? "pass"
      : "insufficient";
  return { lab: result, tests, status, target };
}
