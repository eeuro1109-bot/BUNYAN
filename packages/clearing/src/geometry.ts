import clip, { type Pair, type MultiPolygon } from "polygon-clipping";
import { createEngine } from "@bunyan/calculations";
import { input } from "@bunyan/units";
import {
  D,
  pi,
  num,
  requireValue as check,
  sum,
  fmt,
  unique,
  type Row,
  type Num,
} from "./common.ts";

const engine = createEngine([
  {
    id: "clearing.rectangle",
    version: 1,
    inputs: ["L", "W"].map((name) => ({
      name,
      unit: "m",
      basis: "engineering",
      min: "0",
      exclusiveMin: true,
    })),
    steps: [
      {
        name: "A",
        unit: "m2",
        basis: "engineering",
        left: "L",
        op: "*",
        right: "W",
      },
    ],
    outputs: ["A"],
  },
]);
export const expressions = {
  direct: "A",
  field: "A",
  rectangle: "L × W",
  square: "a²",
  triangle: "b × h / 2",
  heron: "√(s(s−a)(s−b)(s−c))",
  trapezoid: "(a + b) × h / 2",
  circle: "πr²",
  ellipse: "πab",
  polygon: "½ |Σ(xᵢyᵢ₊₁ − xᵢ₊₁yᵢ)|",
  road: "L × W",
  stations: "Σ (Wᵢ + Wᵢ₊₁) ΔL / 2",
};
function pairs(text: string, polygon: boolean) {
  const lines = text.trim().split(/\n|;/);
  check(
    lines.length <= 500,
    "الحد 500 نقطة لكل منطقة",
    "Maximum 500 points per zone",
  );
  return lines.map((line) => {
    const parts = line.trim().split(/[\s,،]+/);
    check(
      parts.length === 2,
      "أدخل زوجاً من الأرقام في كل سطر",
      "Two numbers per line",
    );
    return parts.map((v) => num(v, true, polygon)) as [Num, Num];
  });
}
function cross([x, y]: Pair, [a, b]: Pair, [c, d]: Pair) {
  return new D(a)
    .minus(x)
    .mul(new D(d).minus(y))
    .minus(new D(b).minus(y).mul(new D(c).minus(x)));
}
function shoelace(r: Pair[]) {
  return sum(r.map((p, i) => cross(r[0]!, p, r[(i + 1) % r.length]!)))
    .abs()
    .div(2);
}
export function validatePolygon(r: Pair[]) {
  const same = (a: Pair, b: Pair) => a[0] === b[0] && a[1] === b[1];
  if (r.length > 1 && same(r[0]!, r.at(-1)!)) r.pop();
  check(
    r.length >= 3 && new Set(r.map((p) => p.join(","))).size === r.length,
    "يلزم 3 رؤوس مختلفة على الأقل دون تكرار",
    "Need at least three distinct vertices, no duplicates",
  );
  const next = (i: number) => r[(i + 1) % r.length]!;
  for (let i = 0; i < r.length; i++) {
    const a = r[i]!,
      b = next(i),
      p = next(i + 1);
    if (cross(a, b, p).isZero())
      check(
        (b[0] - a[0]) * (p[0] - b[0]) + (b[1] - a[1]) * (p[1] - b[1]) > 0,
        "تراجع في ترتيب الرؤوس",
        "Backtracking edge",
      );
    for (let j = i + 2; j < r.length; j++) {
      if (i === 0 && j === r.length - 1) continue;
      const c = r[j]!,
        d = next(j);
      if (
        [0, 1].some(
          (k) =>
            Math.max(a[k]!, b[k]!) < Math.min(c[k]!, d[k]!) ||
            Math.max(c[k]!, d[k]!) < Math.min(a[k]!, b[k]!),
        )
      )
        continue;
      check(
        cross(a, b, c)
          .mul(cross(a, b, d))
          .gt(0) ||
          cross(c, d, a)
            .mul(cross(c, d, b))
            .gt(0),
        "تقاطع ذاتي أو تماس غير صالح",
        "Self-intersection or invalid touch",
      );
    }
  }
}
export function clippedArea(polys: MultiPolygon) {
  return sum(
    polys.map(([outer, ...holes]) =>
      shoelace(outer!).minus(sum(holes.map(shoelace))),
    ),
  );
}
export function area(r: Row) {
  const result = (value: Num, formula: string, ring?: Pair[]) => ({
    value,
    formula,
    ring,
  });
  const { shape } = r;
  if (shape === "polygon") {
    check(
      r.confirmed,
      "أكد الإحداثيات المترية المستوية المشتركة",
      "Confirm common projected metric coordinates",
    );
    const ring = pairs(r.points, true).map(
      (pair) =>
        pair.map((n) => {
          const value = n.toNumber();
          check(
            n.eq(value),
            "دقة الإحداثيات تتجاوز نطاق القص",
            "Coordinate precision exceeds clipping limits",
          );
          return value;
        }) as Pair,
    );
    validatePolygon(ring);
    const A = shoelace(ring);
    check(A.gt(0), "مضلع صفري", "Zero polygon");
    return result(
      A,
      expressions.polygon +
        " · " +
        ring.map((p) => "(" + p.join(", ") + ")").join(" → "),
      ring,
    );
  }
  if (shape === "stations") {
    const points = pairs(r.points, false);
    check(
      points.length >= 2 && points.every((p) => p[1].gt(0)),
      "محطتان على الأقل بعروض موجبة",
      "At least two positive widths",
    );
    const terms: string[] = [];
    const value = sum(
      points.slice(1).map(([x, w], i) => {
        const [prev, v] = points[i]!,
          dx = x.minus(prev);
        check(dx.gt(0), "يجب أن تتزايد المحطات", "Stations must increase");
        terms.push(`(${v} + ${w}) × ${dx} / 2`);
        return v.add(w).mul(dx).div(2);
      }),
    );
    return result(value, terms.join(" + "));
  }
  const a = num(r.a);
  if (shape === "direct" || shape === "field") return result(a, a.toString());
  if (shape === "circle") return result(pi.mul(a.pow(2)), `π × ${a}²`);
  if (shape === "square") return result(a.pow(2), `${a}²`);
  const b = num(r.b);
  if (shape === "rectangle" || shape === "road") {
    const q = engine.run("clearing.rectangle", 1, {
      L: input(a.toFixed(), "m"),
      W: input(b.toFixed(), "m"),
    }).results[0]!.value;
    return result(new D(q.numerator).div(q.denominator), `${a} × ${b}`);
  }
  if (shape === "triangle") return result(a.mul(b).div(2), `${a} × ${b} / 2`);
  if (shape === "ellipse") return result(pi.mul(a).mul(b), `π × ${a} × ${b}`);
  const c = num(r.c);
  if (shape === "trapezoid")
    return result(a.add(b).mul(c).div(2), `(${a} + ${b}) × ${c} / 2`);
  const s = a.add(b).add(c).div(2);
  check(
    shape === "heron" && [a, b, c].every((x) => x.lt(s)),
    "تحقق من متباينة المثلث",
    "Invalid triangle sides",
  );
  return result(
    s.mul(s.minus(a)).mul(s.minus(b)).mul(s.minus(c)).sqrt(),
    `s=(${a}+${b}+${c})/2=${s}; √(${s} × ${s.minus(a)} × ${s.minus(b)} × ${s.minus(c)})`,
  );
}

export function site(rows: Row[], confirmed: boolean) {
  unique(rows);
  const all = rows.map((row) => ({ ...area(row), row }));
  const manual = (excluded: boolean) =>
    sum(
      all
        .filter((x) => !x.ring && !!x.row.reason === excluded)
        .map((x) => x.value),
    );
  function union(excluded: boolean) {
    const shapes = all
      .filter((x) => x.ring && !!x.row.reason === excluded)
      .map((x) => [[...x.ring!, x.ring![0]!]]);
    return shapes.length ? clip.union(shapes[0]!, ...shapes.slice(1)) : [];
  }
  const boundary = union(false),
    outside = union(true);
  check(
    !outside.length || boundary.length,
    "الاستقطاع بالإحداثيات يحتاج حدود موقع بالإحداثيات",
    "Polygon exclusions require a site polygon",
  );
  check(
    confirmed || all.every((x) => x.ring),
    "أكد عدم التداخل واحتواء الاستقطاعات اليدوية",
    "Confirm disjoint manual areas and contained deductions",
  );
  const mapped = clippedArea(boundary);
  const overlap = outside.length
    ? clippedArea(clip.intersection(boundary, outside))
    : new D(0);
  const gross = mapped.add(manual(false)),
    deduction = overlap.add(manual(true));
  check(
    gross.gt(0) && deduction.lte(gross),
    "تحقق من حدود الموقع ومجموع الاستقطاعات",
    "Invalid boundary or excess deductions",
  );
  const net = gross.minus(deduction);
  return {
    all,
    outside,
    gross,
    deduction,
    net,
    trace: `∪ = ${fmt(mapped)} + ${fmt(manual(false))}; ∩ = ${fmt(overlap)} + ${fmt(manual(true))}; ${fmt(gross)} − ${fmt(deduction)} = ${fmt(net)} m²`,
  };
}
