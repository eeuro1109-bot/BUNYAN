import { D, num, sum, requireValue as check, type Num } from "./common.ts";
export const sieve = () => ({ size: "", retained: "", min: "", max: "" });
export const aggregate = () => ({
  use: "",
  kind: "",
  grade: "",
  sample: "",
  pan: "",
  mass: "",
  sieves: [sieve()],
  table: "",
  edition: "",
  source: "",
  status: "review",
  ll: "",
  pl: "",
  piMin: "",
  piMax: "",
  piReference: "",
});
export type Aggregate = ReturnType<typeof aggregate>;
const percent = (s: string) => {
  const n = num(s, true);
  check(
    n.lte(100),
    "النسبة بين صفر و100",
    "Percentage must be between 0 and 100",
  );
  return n;
};
function compare(
  value: Num | null,
  min: string,
  max: string,
  documented: boolean,
  percentage = true,
) {
  const read = percentage ? percent : (v: string) => num(v, true);
  const low = min ? read(min) : null,
    high = max ? read(max) : null;
  check(
    !low || !high || low.lte(high),
    "الحد الأدنى يتجاوز الأعلى",
    "Minimum exceeds maximum",
  );
  return {
    low,
    high,
    passed:
      documented && value && (low || high)
        ? (!low || value.gte(low)) && (!high || value.lte(high))
        : null,
  };
}
export function compliance(results: (boolean | null | undefined)[]) {
  return results.includes(false)
    ? false
    : results.length && results.every((v) => v === true)
      ? true
      : null;
}
export function grading(a: Aggregate) {
  const documented = !!(
    a.status === "verified" &&
    a.grade.trim() &&
    a.source.trim() &&
    a.table.trim() &&
    a.edition.trim()
  );
  const sample = a.mass ? num(a.mass) : null,
    pan = a.pan ? num(a.pan, true) : null;
  const sieves = a.sieves.map((s) => ({
    size: s.size ? num(s.size) : null,
    mass: s.retained ? num(s.retained, true) : null,
  }));
  const complete = !!(
    sample &&
    pan &&
    sieves.length &&
    sieves.every((s) => s.size && s.mass)
  );
  const total = complete ? sum(sieves.map((s) => s.mass!)).add(pan!) : null;
  const balanced = total ? total.eq(sample!) : null;
  let cumulative: Num | null = new D(0);
  const rows = sieves.map(({ size, mass }, i) => {
    const previous = sieves[i - 1]?.size;
    check(
      !size || !previous || size.lt(previous),
      "رتب المناخل تنازلياً دون تكرار",
      "Order sieves largest first without duplicates",
    );
    cumulative = cumulative && mass ? cumulative.add(mass) : null;
    const retained = mass && sample ? mass.mul(100).div(sample) : null;
    const passing =
      sample && cumulative && cumulative.lte(sample)
        ? sample.minus(cumulative).mul(100).div(sample)
        : null;
    const limits = a.sieves[i]!;
    return {
      size,
      mass,
      retained,
      cumulative,
      passing,
      ...compare(passing, limits.min, limits.max, documented && !!balanced),
    };
  });
  let minPassing = new D(100);
  for (const r of rows) {
    if (r.high) minPassing = D.min(minPassing, r.high);
    check(
      !r.low || r.low.lte(minPassing),
      "حدود المار غير متسقة مع ترتيب المناخل",
      "Passing limits conflict with sieve order",
    );
  }
  const ll = a.ll ? num(a.ll, true) : null,
    pl = a.pl ? num(a.pl, true) : null;
  check(
    !ll || !pl || ll.gte(pl),
    "حد اللدونة أعلى من حد السيولة",
    "PL exceeds LL",
  );
  const pi = ll && pl ? ll.minus(pl) : null;
  const plastic = compare(pi, a.piMin, a.piMax, !!a.piReference.trim(), false);
  const required = !!(a.piMin || a.piMax || a.piReference);
  const passed = compliance([
    rows.length >= 2 && a.sample.trim() ? true : null,
    ...rows.map((r) => r.passed),
    ...(required ? [plastic.passed] : []),
  ]);
  return {
    sample,
    pan,
    total,
    balanced,
    rows,
    pi,
    plastic,
    passed,
    documented,
    required,
  };
}
