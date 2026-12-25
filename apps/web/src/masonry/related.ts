import { z } from "zod";
import { D, pi, sum, type Num } from "@bunyan/clearing";
import { units, type UnitId } from "@bunyan/units";
import { concreteVolume, formworkArea, rebarWeight } from "@bunyan/boq-library";
import { library } from "../library/catalog.ts";
import type { NewEntry, Material, BOQEntry } from "../boq/store.ts";
import {
  schema,
  geometry,
  integer,
  metric,
  positive,
  optional,
  check,
  zero,
  type Cells,
  type Wall,
} from "./brickwork.ts";
import { takeoff, fmt } from "./takeoff.ts";
import { catalogue, groups, type Section } from "./relatedCatalog.ts";

export const sheet = z.object({
  id: z.uuid(),
  section: z.enum(["works", "repair", "tests"]),
  a: z.record(z.string(), z.string()),
  faces: z.array(z.record(z.string(), z.string())),
});
export type Sheet = z.infer<typeof sheet>;
export const freshSheet = (section: Section): Sheet => ({
  id: crypto.randomUUID(),
  section,
  a: { method: "direct", u: "mm", billing: "separate" },
  faces: [],
});
export function readSheets(scope: string) {
  return sheet
    .array()
    .parse(
      JSON.parse(localStorage.getItem("bunyan.wallwork.v1:" + scope) ?? "[]"),
    );
}
export function readWalls(scope: string) {
  return ["brickwork", "blockwork"].flatMap((k) =>
    schema
      .array()
      .parse(
        JSON.parse(
          localStorage.getItem("bunyan." + k + ".v1:" + scope) ?? "[]",
        ),
      ),
  );
}
export const symbols = [
  "m",
  "m2",
  "m3",
  "kg",
  "t",
  "each",
  "boq.pack",
  "boq.pallet",
  "boq.sample",
  "boq.test",
  "h",
  "d",
  "boq.ls",
  "boq.trip",
  "L",
] as const;
export const unitOptions = Object.fromEntries(
  symbols.map((u) => [u, units[u].name.ar]),
);
export const methods: Record<string, [string, string[], string[]]> = {
  component: ["فصل دفع مادة من حصر الجدار", [], []],
  direct: ["كمية إجمالية مباشرة", [], ["qty"]],
  wall: ["وجه أو طبقة من الجدار", ["m2", "m3"], []],
  length: ["أطوال متكررة", ["m"], ["l", "n"]],
  surface: ["مساحة مع مردات الزوايا", ["m2"], ["l", "h", "returns", "n"]],
  prism: ["منشور أو طبقة", ["m3"], ["l", "b", "h", "n"]],
  lintel: [
    "فتحة وارتكازان",
    ["m", "m3", "each", "kg", "t"],
    ["span", "left", "right", "n"],
  ],
  arch: ["قطاع حلقي", ["m", "m2", "m3"], ["ri", "ro", "angle", "n"]],
  grid: [
    "توزيع بين طرفين بتباعد أقصى",
    ["each", "m", "kg", "t"],
    ["span", "dx", "rise", "dy", "n"],
  ],
  strip: ["قطاع أو رابط خطي", ["kg", "t"], ["l", "linear", "n"]],
  steel: [
    "تسليح · علاقة d²/162.2 التقريبية",
    ["kg", "t"],
    ["l", "diameter", "n"],
  ],
  beam: ["قالب العتب · قاع وجانبان", ["m2"], ["l", "b", "h", "n"]],
  column: ["قالب العمود · أربعة أوجه", ["m2"], ["l", "b", "h", "n"]],
  seal: [
    "فاصل أو تكحيل بمقطع مستطيل",
    ["m", "m3", "boq.pack"],
    ["l", "b", "h", "n"],
  ],
  packs: ["حزم أو طبليات", ["boq.pack", "boq.pallet"], ["pieces", "capacity"]],
  time: ["مدة استخدام أو إيجار", ["h", "d"], ["duration", "n"]],
  output: ["ساعات من إنتاجية موثقة", ["h"], ["work", "productivity"]],
  lab: ["عدد العينات والفحوصات", ["boq.test", "boq.sample", "each"], []],
};
export const labels: Record<string, string> = {
  qty: "الإجمالي",
  l: "الطول",
  b: "العرض",
  h: "الارتفاع / العمق",
  n: "العدد",
  returns: "الطول الإضافي للمردات لكل نسخة",
  span: "البحر الصافي",
  left: "ارتكاز يسار",
  right: "ارتكاز يمين",
  ri: "نصف القطر الداخلي",
  ro: "نصف القطر الخارجي",
  angle: "زاوية القطاع °",
  dx: "أقصى تباعد أفقي",
  dy: "أقصى تباعد رأسي",
  rise: "المسافة الرأسية بين الطرفين",
  linear: "كغم/م",
  diameter: "قطر ملم",
  duration: "مدة الوحدة",
  work: "حجم العمل",
  productivity: "إنتاجية في الساعة",
  pieces: "عدد القطع",
  capacity: "سعة الوحدة بالقطع",
};
export const normalized = (v?: string) =>
  v?.normalize("NFKC").trim().toLowerCase() || "";
const dec = (n: Num) => n.toSignificantDigits(48).toFixed();
const asNumber = (n: Num) => {
  check(n.eq(n.toNumber()), "الدقة تتجاوز مجال حاسبة الخرسانة");
  return n.toNumber();
};
const unitOf = (u?: string) => {
  check(u && symbols.some((x) => x === u), "حدد وحدة القياس");
  return u as UnitId;
};
export const needsDeduction = (a: Cells) =>
  [
    "wallwork-8100",
    "wallwork-8101",
    "wallwork-8102",
    "wallwork-8105",
    "wallwork-8106",
  ].includes(a.item ?? "");
function lab(s: Sheet, trace: string[]) {
  const { a } = s,
    L = metric(a.u);
  const samples = integer(a.samples),
    tests = integer(a.tests);
  trace.push("العينات " + samples + " · الفحوصات " + tests);
  if (a.mode === "bloom") {
    check(s.faces.length, "أضف الأوجه المقاسة");
    const areas = s.faces.map((f) => {
      const face = L(f.l).mul(L(f.h)),
        affected = optional(f.affected);
      check(
        f.affected && affected.lte(face),
        "أدخل المساحة المتأثرة بالمتر المربع ضمن مساحة الوجه",
      );
      return { face, affected };
    });
    const face = sum(areas.map((f) => f.face)),
      affected = sum(areas.map((f) => f.affected));
    trace.push(
      "التزهر المقاس = " +
        fmt(affected) +
        " / " +
        fmt(face) +
        " × 100 = " +
        fmt(affected.div(face).mul(100)) +
        " %",
    );
  }
  if (a.mode === "strength" || a.mode === "void") {
    const gross = positive(a.grossSection),
      net =
        a.mode === "void" || a.areaBasis === "net"
          ? positive(a.netSection)
          : null;
    check(!net || net.lte(gross), "المقطع الصافي أكبر من الإجمالي");
    if (a.mode === "void")
      trace.push(
        "الفراغات المقطعية = (1 − " +
          net +
          " / " +
          gross +
          ") × 100 = " +
          fmt(new D(1).sub(net!.div(gross)).mul(100)) +
          " %",
      );
    else {
      check(a.areaBasis, "حدد أساس مساحة الضغط من طريقة الفحص");
      const load = positive(a.load),
        area = net ?? gross;
      trace.push(
        "مقاومة على المساحة " +
          (net ? "الصافية" : "الإجمالية") +
          " = " +
          load +
          " × 1000 / " +
          area +
          " = " +
          fmt(load.mul(1000).div(area)) +
          " MPa",
      );
    }
  }
  if (a.result)
    trace.push(
      [a.result, a.resultUnit, a.labClass].filter(Boolean).join(" · "),
    );
  return { samples, tests };
}
export function measure(s: Sheet, wall?: Wall) {
  const { a } = s,
    d = catalogue.find((i) => i.id === a.item),
    group = groups[a.group ?? ""];
  check(
    group &&
      group.section === s.section &&
      (d?.group === a.group || (a.item === "custom" && a.description?.trim())),
    "حدد المجموعة والفقرة",
  );
  const method = methods[a.method ?? ""],
    unit = unitOf(a.unit);
  check(
    method && (!method[1].length || method[1].includes(unit)),
    "اختر وحدة متوافقة مع الطريقة",
  );
  const L = metric(a.u),
    x = (k: string) => L(a[k]),
    n = method[2].includes("n") ? integer(a.n) : new D(1);
  const trace: string[] = [],
    materials: Material[] = [];
  const labResult = s.section === "tests" ? lab(s, trace) : null;
  let gross: Num,
    cut = optional(a.cut),
    addition = zero(),
    seal: Num | null = null,
    length: Num | null = null,
    count: Num | null = null,
    packages: Num | null = null;
  const mass = (v: Num) => (unit === "t" ? v.div(1000) : v);
  const linear = (l: Num) =>
    unit === "m" ? l : mass(l.mul(positive(a.linear)));
  const prism = (l: Num) =>
    new D(
      concreteVolume(
        asNumber(l),
        asNumber(x("b")),
        asNumber(x("h")),
        n.toNumber(),
      ).toFixed(),
    );
  switch (a.method) {
    case "component": {
      check(wall, "اختر جداراً");
      const components = takeoff(wall).items.filter(
        (m) => materialKey(m) === a.component,
      );
      check(
        components.length && components[0]!.unit === unit,
        "حدد مادة الجدار ووحدتها",
      );
      gross = sum(components.map((m) => new D(m.netQuantity)));
      cut = zero();
      trace.push("مادة من حصر الجدار؛ التجهيز مسجل مرة واحدة في بند الجدار");
      break;
    }
    case "direct":
      gross = positive(a.qty);
      break;
    case "wall": {
      check(wall && wall.id === a.wall, "حدد جداراً محفوظاً");
      const g = geometry(wall),
        parts = a.layer ? g.parts.filter((p) => p.layer === a.layer) : g.parts;
      if (parts.length) {
        const count = integer(wall.a.count);
        check(
          a.layer || unit === "m3" || g.layers.length === 1,
          "اختر طبقة واحدة لقياس الوجه",
        );
        gross = sum(parts.map((p) => (unit === "m2" ? p.area : p.volume))).mul(
          count,
        );
        cut = gross.minus(
          sum(parts.map((p) => (unit === "m2" ? p.netArea : p.netVolume))).mul(
            count,
          ),
        );
      } else {
        check(!a.layer && a.wall === wall.id, "راجع طبقة الجدار");
        const v = unit === "m2" ? g.area : g.volume;
        check(v, "مساحة الجدار غير متاحة");
        gross = v;
        cut = zero();
      }
      trace.push(
        "من الجدار " + wall.a.code + " · " + (a.layer || "جميع الأجزاء"),
      );
      break;
    }
    case "length":
      gross = length = x("l").mul(n);
      break;
    case "surface":
      gross = x("l")
        .add(a.returns ? L(a.returns, true) : 0)
        .mul(x("h"))
        .mul(n);
      trace.push("(L + مردات) × H × N");
      break;
    case "prism":
      gross = prism(x("l"));
      trace.push("L × B × H × N");
      break;
    case "lintel": {
      const l = x("span").add(L(a.left, true)).add(L(a.right, true));
      length = l.mul(n);
      gross = unit === "each" ? n : unit === "m3" ? prism(l) : linear(length);
      trace.push("(بحر + ارتكاز يسار + يمين) × N = " + fmt(length) + " m");
      break;
    }
    case "arch": {
      const r = L(a.ri, true),
        R = x("ro"),
        angle = positive(a.angle);
      check(R.gt(r) && angle.lte(360), "راجع القطاع الحلقي");
      length = pi.mul(angle).div(180).mul(R.add(r)).div(2).mul(n);
      gross =
        unit === "m"
          ? length
          : length.mul(R.sub(r)).mul(unit === "m3" ? x("b") : 1);
      trace.push("θ × (R+r)/2 × N = " + fmt(length) + " m");
      break;
    }
    case "grid": {
      const line = (k: string, h: string) =>
        L(a[k], true).div(x(h)).ceil().add(1);
      count = line("span", "dx").mul(line("rise", "dy")).mul(n);
      if (unit === "each") gross = count;
      else {
        length = count.mul(x("l"));
        gross = linear(length);
      }
      trace.push("(⌈X/dx⌉+1)(⌈Y/dy⌉+1) N = " + count);
      break;
    }
    case "strip":
      length = x("l").mul(n);
      gross = linear(length);
      break;
    case "steel": {
      const diameter = positive(a.diameter).toNumber();
      const steel = rebarWeight({
        diameterMm: diameter as Parameters<typeof rebarWeight>[0]["diameterMm"],
        lengthM: asNumber(x("l")),
        count: n.toNumber(),
      });
      gross = mass(new D(steel.ton.toFixed()).mul(1000));
      trace.push("L × N × " + fmt(new D(steel.kgPerM.toFixed())) + " kg/m");
      break;
    }
    case "beam":
    case "column": {
      const face = {
        lengthM: asNumber(x("l")),
        widthM: asNumber(x("b")),
        count: n.toNumber(),
      };
      gross = new D(
        formworkArea(
          a.method === "beam"
            ? { ...face, kind: "beam", exposedHeightM: asNumber(x("h")) }
            : { ...face, kind: "column", heightM: asNumber(x("h")) },
        ).toFixed(),
      );
      trace.push(a.method === "beam" ? "L(B+2H)N" : "2(L+B)HN");
      break;
    }
    case "seal": {
      length = x("l").mul(n);
      seal = length.mul(x("b")).mul(x("h"));
      if (a.packMl) packages = seal.mul(1000000).div(positive(a.packMl)).ceil();
      if (unit === "boq.pack") check(packages, "أدخل حجم العبوة");
      gross = unit === "m" ? length : unit === "m3" ? seal : packages!;
      trace.push(
        "V = " +
          fmt(length) +
          " × " +
          x("b") +
          " × " +
          x("h") +
          " = " +
          fmt(seal) +
          " m³",
      );
      break;
    }
    case "packs":
      gross = integer(a.pieces).div(integer(a.capacity)).ceil();
      break;
    case "time":
      gross = positive(a.duration).mul(n);
      break;
    case "output":
      gross = positive(a.work).div(positive(a.productivity));
      trace.push("Q / إنتاجية الساعة");
      break;
    case "lab":
      check(labResult, "سجل الفحص غير متاح");
      gross = unit === "boq.sample" ? labResult.samples : labResult.tests;
      break;
    default:
      throw Error("حدد طريقة الحصر");
  }
  if (unit === "m2" && (a.lap || a.seam)) {
    addition = x("lap").mul(x("seam"));
    trace.push("إضافة التراكب للتجهيز " + fmt(addition) + " م²");
  }
  const net = gross.sub(cut),
    waste = optional(a.waste),
    supply = net.add(addition).mul(waste.add(100)).div(100);
  check(net.gt(0), "تحقق من الاستقطاعات");
  const actual = a.actual ? optional(a.actual) : null,
    payable = a.billing === "separate" && a.pay ? optional(a.pay) : null;
  if (units[unit].dimension === "count")
    for (const v of [gross, cut, actual, payable])
      check(!v || v.isInteger(), "العدد يجب أن يكون صحيحاً");
  if (unit === "boq.ls")
    check(
      gross.eq(1) &&
        cut.isZero() &&
        waste.isZero() &&
        (!payable || payable.lte(1)),
      "راجع المقطوعية",
    );
  if (a.method === "seal" && seal && length) {
    if (unit === "boq.pack")
      check(cut.eq(0), "اخصم من طول الفاصل قبل حساب العبوات");
    seal = seal.mul(net).div(gross);
    if (unit === "boq.pack")
      check(waste.isZero(), "احسب هدر مادة السد على الحجم قبل التقريب للعبوات");
    if (a.packMl)
      packages = seal
        .mul(1000000)
        .mul(waste.add(100))
        .div(100)
        .div(positive(a.packMl))
        .ceil();
  }
  if (a.material?.trim() && a.method !== "component") {
    const u =
      a.materialMode === "rate"
        ? unitOf(a.materialUnit)
        : a.method === "seal"
          ? "m3"
          : unit;
    const q =
      a.materialMode === "rate" ? net.mul(positive(a.rate)) : (seal ?? net);
    const total =
      a.materialMode === "rate"
        ? supply.mul(positive(a.rate))
        : seal
          ? seal.mul(waste.add(100)).div(100)
          : supply;
    materials.push({
      materialId: normalized(a.material),
      name: a.material.trim(),
      specification: a.spec,
      grade: a.grade,
      variant: a.variant || (a.diameter && a.diameter + " mm"),
      unit: u,
      netQuantity: dec(q),
      supplyQuantity: dec(total),
      wastePercentage: dec(waste),
      quantityBasis: "inclusive",
    });
  }
  const recovered =
    s.section === "repair" && a.recovery
      ? net.mul(optional(a.recovery)).div(100)
      : null;
  check(!recovered || recovered.lte(net), "الاسترجاع يتجاوز كمية الإزالة");
  if (recovered)
    trace.push(
      "مسترجع " + fmt(recovered) + " · متبقٍ " + fmt(net.sub(recovered)),
    );
  trace.push(
    method[0] +
      " · " +
      method[2].map((k) => labels[k] + "=" + a[k]).join("، ") +
      " · " +
      a.u,
    fmt(gross) + " − " + fmt(cut) + " = " + fmt(net) + " " + unit,
    "(" +
      fmt(net) +
      " + " +
      fmt(addition) +
      ") × (1 + " +
      waste +
      "/100) = " +
      fmt(supply),
  );
  const item = d ? library.getItem(d.id) : undefined;
  const reference = [a.standard, a.edition, a.clause, a.refSource]
    .filter(Boolean)
    .join(" · ");
  const zone = wall?.id || a.scope?.trim() || "";
  const work = d?.id ?? "custom-" + normalized(a.description);
  const stage = normalized(a.mark);
  const entry: NewEntry = {
    categoryId: group.category.id,
    libraryItemId: item?.unit === unit ? item.id : "",
    version: item?.version ?? 1,
    calculatorId: "masonry-related",
    recordId: s.id,
    elementId: zone,
    unit,
    ar: [
      d?.name,
      a.description,
      a.mark,
      wall?.a.code,
      a.floor,
      a.zone,
      a.material,
      a.spec,
      a.includes,
      a.excludes,
      a.sample,
      a.date,
      a.lab,
      a.report,
      a.result,
      a.resultUnit,
      a.labClass,
    ]
      .filter(Boolean)
      .join(" · "),
    en: d?.en,
    source: "calculator",
    gross: dec(gross),
    deductions: dec(cut),
    waste: dec(waste),
    supplyAddition: dec(addition),
    actual: actual?.toFixed() ?? null,
    payable: payable?.toFixed() ?? null,
    reason: a.rule,
    evidence: a.source,
    method: method[0],
    reference,
    status: reference ? "review" : "unavailable",
    specification: a.spec,
    materials,
    inputs: JSON.stringify({
      ...s,
      wallSource: wall
        ? {
            id: wall.id,
            code: wall.a.code,
            layer: a.layer,
            hole: wall.holes.find((h) => h.id === a.hole),
            source: wall.a.source,
          }
        : null,
    }),
    formula: trace.join("\n"),
    snapshot: JSON.stringify({
      gross,
      net,
      supply,
      length,
      seal,
      packages,
      recovered,
      labResult,
    }),
    workClaims:
      a.method === "component"
        ? [{ zone, work: a.component!, stage: "material" }]
        : [
            { zone, work, stage },
            ...(needsDeduction(a) && a.hole
              ? [{ zone, work: "embedded", stage: a.hole }]
              : []),
          ],
  };
  return {
    entry,
    trace,
    gross,
    cut,
    net,
    supply,
    actual,
    payable,
    recovered,
    materials,
    packages,
    length,
    seal,
    count,
  };
}

export function materialKey(m: Material) {
  return JSON.stringify([
    m.materialId,
    m.grade ?? "",
    m.specification ?? "",
    m.variant ?? "",
    m.unit,
  ]);
}
export const hasWallPart = (a: Cells) => a.wall && a.method === "component";
export function guard(s: Sheet, wall: Wall | undefined, others: Sheet[]) {
  const { a } = s;
  check(
    a.mark?.trim() && a.source?.trim() && (a.scope?.trim() || wall),
    "أدخل الرمز ونطاق القياس والمصدر",
  );
  check(!a.wall || wall, "الجدار المرتبط غير متاح");
  check(
    a.billing === "separate" ||
      a.billing === "reference" ||
      (a.billing === "included" && wall),
    "حدّد طريقة الدفع واربط المشمول بجدار",
  );
  if (a.billing === "reference") check(a.link, "اختر الفقرة المرجعية");
  if (a.method === "component")
    check(
      a.billing === "separate" && wall,
      "تفصيل المادة يتطلب بنداً مستقلاً وجداراً",
    );
  if (wall && needsDeduction(a)) {
    if (wall.a.mode === "geometry") {
      const h = wall.holes.find((h) => h.id === a.hole);
      check(
        h && ["عتبة", "عمود", "جسر", "عنصر مدمج"].includes(h.kind ?? ""),
        "أضف خصم العتب أو العنصر المدمج في الجدار أولاً واربطه",
      );
      check(
        !others.some(
          (o) =>
            o.id !== s.id &&
            o.a.wall === wall.id &&
            o.a.hole === a.hole &&
            needsDeduction(o.a) &&
            o.a.billing !== "reference",
        ),
        "موقع الخصم مربوط مسبقاً",
      );
      if (a.method === "lintel" && h.shape === "rect") {
        const l = metric(a.u),
          m = metric(wall.a.unit);
        const full = l(a.span).add(l(a.left, true)).add(l(a.right, true));
        check(m(h.width).lte(full), "عرض الخصم يتجاوز طول العتب");
      }
    } else
      check(
        a.deductionEvidence?.trim(),
        "وثّق استبعاد حجم العنصر من الكمية المباشرة",
      );
  }
  if (
    s.section === "tests" &&
    (a.result || a.labClass || (a.mode && a.mode !== "manual"))
  ) {
    check(
      a.lab?.trim() && a.date && a.sample?.trim() && a.standard?.trim(),
      "أدخل العينة والتاريخ والجهة وطريقة الفحص",
    );
    if (a.result) check(a.resultUnit?.trim(), "أدخل وحدة النتيجة أو اكتب وصفي");
  }
}
export function wallBill(w: Wall, base: NewEntry, sheets: Sheet[]) {
  const related = sheets.filter((x) => x.a.wall === w.id);
  const entry = {
    ...base,
    materials: [...(base.materials ?? [])],
    workClaims: [...(base.workClaims ?? [])],
  };
  const split = new Set(
    related.filter((s) => hasWallPart(s.a)).map((s) => s.a.component),
  );
  const actual = new Set(entry.materials.map(materialKey));
  for (const key of split)
    check(
      key && actual.has(key),
      "تغيّرت مادة مفصّلة. راجع بنود الجدار قبل ترحيله",
    );
  for (const m of entry.materials) {
    const key = materialKey(m);
    if (split.has(key))
      entry.ar += " · دفع منفصل: " + m.name + " " + (m.variant || "");
    if (!split.has(key) && !entry.workClaims.some((c) => c.work === key))
      entry.workClaims.push({ zone: w.id, work: key, stage: "material" });
  }
  const attached = [];
  for (const s of related) {
    guard(s, w, sheets);
    if (
      s.a.billing === "separate" &&
      s.a.material &&
      s.a.method !== "component"
    ) {
      const standalone = measure(s, w);
      check(
        !standalone.materials.some((m) => actual.has(materialKey(m))),
        "مادة محسوبة ضمن الجدار. استخدم فصل دفع مادة من حصر الجدار.",
      );
    }
    if (s.a.billing !== "included") continue;
    const r = measure(s, w);
    for (const m of r.materials) {
      check(
        !actual.has(materialKey(m)),
        "المادة موجودة في حصر الجدار. راجع المكونات قبل الترحيل",
      );
      entry.materials.push(m);
    }
    entry.workClaims.push(...(r.entry.workClaims ?? []));
    entry.ar += " · يشمل " + r.entry.ar;
    entry.formula +=
      "\n" +
      r.entry.formula +
      " · " +
      s.a.source +
      " · " +
      (r.entry.reference || "مرجع غير موثق");
    attached.push(s);
  }
  entry.inputs = JSON.stringify({ ...w, attached, split: [...split] });
  return entry;
}
export function sourceWall(entry: BOQEntry) {
  if (entry.calculatorId !== "masonry") return;
  try {
    return schema.safeParse(JSON.parse(entry.inputs)).data;
  } catch {
    return;
  }
}
