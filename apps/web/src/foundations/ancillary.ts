import { z } from "zod";
import { D, pi, num, type Num } from "@bunyan/clearing";
import { units, type UnitId } from "@bunyan/units";
import { divisions } from "@bunyan/boq-library";
import { library, allCategories } from "../library/catalog.ts";
import type { NewEntry, Material } from "../boq/store.ts";
import { families } from "./ancillaryCatalog.ts";

const cells = z.record(z.string(), z.string());
export const record = z.object({
  id: z.uuid(),
  data: cells,
  components: z.array(z.string()),
  materials: z.array(cells),
  piles: z.array(z.uuid()),
});
export type Work = z.infer<typeof record>;
export const blank = (): Work => ({
  id: crypto.randomUUID(),
  data: { method: "direct" },
  components: [],
  materials: [],
  piles: [],
});
export const works = Object.entries(families).flatMap(
  ([family, { division, items }]) =>
    items.map(([code, ar, en, unit = "each", route]) => ({
      family,
      category: divisions.find((c) => c.code === division)!.id,
      id: "ancillary-" + code,
      ar,
      en,
      unit,
      route,
      testing: division === "20",
    })),
);
export const methods: Record<string, [string, UnitId | null, string[]]> = {
  direct: ["إدخال مباشر", null, ["qty"]],
  run: ["أطوال متكررة", "m", ["length", "n"]],
  cut: ["قطع من فرق المناسيب", "m", ["head", "cut", "n"]],
  area: ["مساحة مستطيلة", "m2", ["length", "width", "n"]],
  skin: [
    "عزل القاع والجوانب",
    "m2",
    ["baseArea", "perimeter", "height", "returns", "n"],
  ],
  lining: ["سطح أسطواني", "m2", ["diameter", "length", "n"]],
  block: ["منشور أو طبقة", "m3", ["length", "width", "height", "n"]],
  layer: ["مساحة × سماكة", "m3", ["area", "height", "n"]],
  cylinder: ["مقطع دائري", "m3", ["diameter", "length", "n"]],
  head: ["إزالة رأس دائري رأسي", "m3", ["diameter", "head", "cut", "n"]],
  section: ["مساحة مقطع × طول", "m3", ["section", "length", "n"]],
  mass: ["وزن من حجم وكثافة", "kg", ["volume", "density"]],
  plate: [
    "وزن صفيحة أو منشور",
    "kg",
    ["length", "width", "height", "density", "n"],
  ],
  linear: ["وزن من طول", "kg", ["length", "linearMass", "n"]],
  pump: ["تصريف مقاس × ساعات التشغيل", "m3", ["flow", "hours", "n"]],
  hours: ["ساعات معدات", "h", ["hours", "n"]],
  tests: ["فحوصات / عينات متكررة", "each", ["n", "repeat"]],
  programme: [
    "فحص ركائز تجريبية وعاملة",
    "each",
    ["trial", "working", "repeat"],
  ],
};
export const labels: Record<string, string> = {
  qty: "الكمية",
  length: "الطول المحوري م",
  width: "العرض م",
  height: "السماكة أو الارتفاع م",
  diameter: "القطر م",
  head: "منسوب الرأس م",
  cut: "منسوب القطع م",
  n: "العدد",
  repeat: "التكرار لكل وحدة",
  trial: "التجريبية المفحوصة",
  working: "العاملة المطلوب فحصها",
  area: "المساحة م²",
  baseArea: "مساحة القاع المشمولة م²",
  perimeter: "طول الجوانب م",
  returns: "مساحة مردات الزوايا م²",
  section: "مساحة المقطع م²",
  volume: "الحجم الكلي م³",
  density: "الكثافة كغم/م³",
  linearMass: "وزن المتر كغم/م",
  hours: "ساعات لكل معدة",
  flow: "التصريف للمضخة م³/ساعة",
};
export const stages = ["توريد", "تنفيذ", "نقل", "فحص", "أعمال مؤقتة"];
export const countKinds = ["عدد", "عينة", "مجموعة فحوصات"];
export const unitsList = [
  "m",
  "m2",
  "m3",
  "kg",
  "t",
  "h",
  "each",
  "boq.trip",
  "boq.ls",
] as const;
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
const text = (s?: string) => s?.trim() || "";
const norm = (s: string) =>
  s.trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
const opt = (v?: string) => (v ? num(v, true) : new D(0));
const fmt = (x: Num) => x.toSignificantDigits(32).toFixed();
function unitOf(v?: string): UnitId {
  check(
    unitsList.some((u) => u === v),
    "حدد وحدة القياس",
  );
  return v as UnitId;
}
function integer(x: Num) {
  check(x.isInteger(), "العدد يجب أن يكون صحيحاً");
  return x;
}
export function measure(w: Work) {
  const { data: a } = w,
    def = works.find((i) => i.id === a.item);
  check(
    def || (a.item === "custom" && text(a.name)),
    "اختر العمل أو اكتب الفقرة المخصصة",
  );
  const method = methods[a.method ?? ""];
  check(method, "حدد طريقة القياس");
  const unit = method[1] ?? unitOf(a.unit);
  const v = (k: string) =>
    num(
      a[k] || "",
      ["baseArea", "returns", "trial", "working", "head", "cut"].includes(k),
      ["head", "cut"].includes(k),
    );
  const count = () => integer(v("n"));
  const rise = () => {
    const h = v("head").minus(v("cut"));
    check(h.gt(0), "منسوب الرأس يجب أن يتجاوز القطع");
    return h;
  };
  const circular = () => pi.mul(v("diameter").pow(2)).div(4);
  const product = (...keys: string[]) =>
    keys.reduce((p, k) => p.mul(k === "n" ? count() : v(k)), new D(1));
  const formulas: Record<string, () => [Num, string]> = {
    direct: () => [v("qty"), "Q"],
    run: () => [product("length", "n"), "L × N"],
    cut: () => [rise().mul(count()), "(Z₁ − Z₂) × N"],
    area: () => [product("length", "width", "n"), "L × B × N"],
    skin: () => [
      product("perimeter", "height")
        .add(v("baseArea"))
        .add(v("returns"))
        .mul(count()),
      "(P × H + A + Aᵣ) × N",
    ],
    lining: () => [pi.mul(product("diameter", "length", "n")), "π × D × L × N"],
    block: () => [product("length", "width", "height", "n"), "L × B × H × N"],
    layer: () => [product("area", "height", "n"), "A × t × N"],
    cylinder: () => [circular().mul(product("length", "n")), "πD²/4 × L × N"],
    head: () => [circular().mul(rise()).mul(count()), "πD²/4 × (Z₁ − Z₂) × N"],
    section: () => [product("section", "length", "n"), "A × L × N"],
    mass: () => [product("volume", "density"), "V × ρ"],
    plate: () => [
      product("length", "width", "height", "density", "n"),
      "L × B × t × ρ × N",
    ],
    linear: () => [product("length", "linearMass", "n"), "L × kg/m × N"],
    pump: () => [product("flow", "hours", "n"), "Q × h × N"],
    hours: () => [product("hours", "n"), "h × N"],
    tests: () => [count().mul(integer(v("repeat"))), "N × r"],
    programme: () => {
      const n = integer(v("trial")).add(integer(v("working")));
      check(
        !w.piles.length || n.eq(w.piles.length),
        "عدد الركائز لا يطابق السجل المحدد",
      );
      return [n.mul(integer(v("repeat"))), "(Nₜ + Nw) × r"];
    },
  };
  const [gross, expression] = formulas[a.method!]!();
  const deduction = opt(a.deduct),
    net = gross.minus(deduction);
  check(net.gt(0), "تحقق من الفتحات والتقاطعات والكمية الصافية");
  const waste = opt(a.waste),
    lap = unit === "m2" ? opt(a.lap).mul(opt(a.seams)) : new D(0);
  if (unit === "m2")
    check(!!a.lap === !!a.seams, "أدخل عرض التراكب وطول خطوط الوصل معاً");
  const rate = waste.add(100).div(100),
    supply = net.add(lap).mul(rate);
  const actual = a.actual ? num(a.actual, true) : null,
    pay = a.pay ? num(a.pay, true) : null;
  if (unit === "each" || unit === "boq.trip")
    for (const q of [gross, deduction, actual, pay]) if (q) integer(q);
  if (unit === "boq.ls")
    check(
      gross.eq(1) &&
        deduction.isZero() &&
        waste.isZero() &&
        (!pay || pay.lte(1)) &&
        (!actual || actual.lte(1)),
      "المقطوعية فقرة واحدة دون هدر",
    );
  const name = def?.ar ?? text(a.name),
    categoryId = a.category || def?.category || "";
  check(
    allCategories().some((c) => c.id === categoryId),
    "حدد الباب",
  );
  const item = def && library.getItem(def.id);
  const dims = method[2].map((k) => labels[k] + " = " + a[k]).join("، ");
  const formula = [
    expression,
    dims,
    ...(unit === "m2" && a.lap
      ? ["التراكب " + a.seams + " × " + a.lap + " = " + fmt(lap)]
      : []),
    "الإجمالي " + fmt(gross) + " − " + fmt(deduction) + " = " + fmt(net),
    "التجهيز (" +
      fmt(net) +
      " + " +
      fmt(lap) +
      ") × " +
      fmt(rate) +
      " = " +
      fmt(supply),
  ].join(" • ");
  const materials: Material[] = w.materials.map((m) => {
    const u = unitOf(m.unit);
    check(
      text(m.name) && !["boq.ls", "boq.trip", "h"].includes(u),
      "تحقق من اسم المادة ووحدتها",
    );
    const q = num(m.quantity || "");
    const basis =
      m.basis === "rate"
        ? net.mul(q)
        : m.basis === "supply"
          ? supply.mul(q)
          : q;
    if (m.basis === "supply") check(!m.waste, "التجهيز يتضمن الهدر مسبقاً");
    if (m.basis !== "total")
      check(text(m.source), "وثّق مصدر معدل استهلاك المادة");
    if (m.used) num(m.used, true);
    const diameter = m.diameter ? num(m.diameter).toFixed() : "";
    return {
      materialId: norm(text(m.name)),
      name: text(m.name),
      grade: text(m.grade),
      variant: diameter ? diameter + " mm" : "",
      specification: text(m.spec),
      unit: u,
      netQuantity: fmt(m.basis === "supply" ? net.mul(q) : basis),
      supplyQuantity: fmt(basis.mul(opt(m.waste).add(100)).div(100)),
      quantityBasis: "inclusive",
      wastePercentage: opt(m.waste).toFixed(),
    };
  });
  if (a.state?.includes("حسب التقرير"))
    check(text(a.result), "أدخل النتيجة المسجلة قبل اختيار حالة التقرير");
  if (a.result)
    check(
      a.date && text(a.lab) && a.state,
      "سجل مصدر النتيجة وتاريخها وحالتها",
    );
  if (a.load) num(a.load);
  const consumed = a.consumed ? num(a.consumed, true) : null;
  const ref = [a.ref, a.version, a.clause].filter(Boolean).join(" · ");
  const scope =
    a.stage === "مركب" ? stages.filter((s) => a[s] === "yes") : [text(a.stage)];
  const components = w.components.map(
    (id) =>
      library.getItem(id)?.name.ar ?? works.find((i) => i.id === id)?.ar ?? id,
  );
  const claims = new Set([def?.id ?? "custom:" + norm(name), ...w.components]);
  const shared: Record<string, string> = {
    "9501": "bulk",
    "9531": "bulk",
    "9532": "rock",
    "9533": "bulk",
    "9502": "imported",
    "9504": "subbase",
    "9505": "compaction",
    "9580": "pile-head",
    "9581": "pile-head",
    "9582": "pile-head",
    "9575": "pile-paint",
    "9589": "pile-bar",
    "9664": "pile-axis",
    "9670": "pile-axis",
    "9601": "shallow-base",
  };
  for (const id of [...claims]) {
    const alias = shared[id.replace("ancillary-", "")];
    if (alias) claims.add(alias);
  }
  const workClaims = [...claims].flatMap((work) =>
    scope.map((stage) => ({ zone: text(a.zone), work, stage })),
  );
  const entry: NewEntry = {
    calculatorId: "ancillary",
    recordId: w.id,
    elementId: text(a.zone),
    categoryId,
    libraryItemId:
      item?.categoryId === categoryId && item.unit === unit ? item.id : "",
    version: item?.version ?? 1,
    ar: [
      name,
      a.zone && !z.uuid().safeParse(a.zone).success ? a.zone : "",
      a.sample,
      a.date,
      a.result,
      a.state,
      a.lab,
      a.load && a.load + " kN",
      a.depth,
      a.location,
      a.stage,
      ...(a.stage === "مركب" ? scope : []),
      ...components,
      a.execution,
      a.material,
      a.spec,
      dims,
      unit === "each" ? a.kind : "",
      a.includes && "يشمل " + a.includes,
      a.excludes && "يستثني " + a.excludes,
      a.note,
    ]
      .filter(Boolean)
      .join(" · "),
    en: def?.en ?? a.name,
    unit,
    gross: fmt(gross),
    deductions: fmt(deduction),
    waste: fmt(waste),
    supplyAddition: fmt(lap),
    workClaims,
    workMembers: w.piles,
    workSample: def?.testing || a.stage === "فحص" ? text(a.sample) : "",
    actual: actual ? fmt(actual) : null,
    payable: pay ? fmt(pay) : null,
    reason: a.reason,
    evidence: a.source,
    method: method[0],
    reference: ref,
    status: ref ? "review" : "unavailable",
    specification: a.spec,
    materials,
    formula,
    inputs: JSON.stringify(w),
    snapshot: JSON.stringify({
      gross,
      net,
      supply,
      actual,
      consumed,
      pay,
      lap,
      waste,
    }),
  };
  return {
    gross,
    consumed,
    net,
    unit,
    supply,
    actual,
    pay,
    formula,
    entry,
    name,
    scope,
    materials,
  };
}
