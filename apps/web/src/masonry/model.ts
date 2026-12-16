import {
  masonryWorks,
  calculateMasonryRow,
  netQuantity,
  type MasonryRow,
  type MasonryOptions,
} from "@bunyan/boq-library";
export const items = masonryWorks.items;
export type Item = (typeof items)[number];
export type Fields = Record<string, string>;
export type Draft = { item: Item; f: Fields; holes: Fields[] };
export function start(item: Item): Draft {
  const variant = item.variants[0];
  return {
    item,
    holes: [],
    f: {
      variant: variant.name,
      application: "applications" in item ? item.applications[0].name : "",
      unit: item.unit,
      count: "1",
      thickness:
        "thicknessesCm" in item
          ? String(item.thicknessesCm[0])
          : item.id === "clay-bearing"
            ? "24"
            : "",
      grade: "ب",
      waste: String(item.wastagePercentage ?? 0),
      mortarWaste: String(item.mortarWastagePercentage ?? 0),
      mortar: item.defaultMortar ?? "",
      supply: "inclusive440",
      adhesive: "",
    },
  };
}
export function config({ item, f }: Draft) {
  const variant = item.variants.find((v) => v.name === f.variant)!;
  const app =
    "applications" in item
      ? item.applications.find((a) => a.name === f.application)
      : undefined;
  const unit = app?.unit ?? f.unit!;
  const brick = item.id === "clay-bearing" || f.variant === "طابوق طيني نظيف";
  const inclusive = brick && Number(f.thickness) >= 24;
  const custom =
    item.id === "natural-stone" ||
    item.id === "hollow-clay" ||
    (item.id === "facing-brick" &&
      !inclusive &&
      !(brick && Number(f.thickness) === 12));
  const gypsum = f.variant === "قاطع داخلي" || f.application === "قواطع داخلية";
  return {
    variant,
    unit,
    inclusive,
    custom,
    gypsum,
    defaultMortar:
      app && "defaultMortar" in app
        ? app.defaultMortar
        : "defaultMortar" in variant
          ? variant.defaultMortar
          : (item.defaultMortar ?? ""),
  };
}
function read(x: string | undefined, zero = false) {
  if (!x?.trim()) throw Error("missing");
  const n = Number(x);
  if (!Number.isFinite(n) || n < 0 || (!zero && !n)) throw Error("invalid");
  return n;
}
export function calculate(draft: Draft, id: string) {
  const { item, f, holes } = draft;
  const { variant, unit, inclusive, custom } = config(draft);
  const thicknessCm = read(f.thickness);
  const base = {
    rowId: id,
    itemId: item.id,
    unit,
    variant: f.variant,
    lengthM: read(f.length),
    count: read(f.count),
    thicknessCm,
    wastagePercentage: read(f.waste, true),
  };
  const options: MasonryOptions = {};
  if (inclusive)
    options.brickSupply =
      f.supply === "percentage" ? "percentage" : "inclusive440";
  if (custom) {
    options.unitsPerMeasuredUnit = read(f.units);
    options.wetMortarM3PerMeasuredUnit = read(f.wet);
  }
  if (item.id === "aac" && f.adhesive)
    options.adhesiveKgPerM2 = read(f.adhesive);
  const row = (
    item.id === "dpc"
      ? { ...base, widthM: read(f.width) }
      : {
          ...base,
          grade: "grade" in variant ? variant.grade : f.grade,
          application: f.application,
          contractClause: f.clause ?? "",
          heightM: read(f.height),
          mortar: f.mortar,
          mortarWastagePercentage: read(f.mortarWaste, true),
          deductions: holes.map((h, i) => ({
            id: String(i),
            kind: h.kind,
            widthM: read(h.width),
            heightM: read(h.height),
            count: read(h.count),
            thicknessCm: h.partial === "yes" ? read(h.depth) : thicknessCm,
          })),
        }
  ) as MasonryRow;
  const result = calculateMasonryRow(row, options);
  if (!result.quantity.net.gt(0)) throw Error("deduction");
  return { id, draft, row, options, result };
}
export type MasonryEntry = ReturnType<typeof calculate>;
type Amount = MasonryEntry["result"]["quantity"]["net"];
export function metrics(rows: MasonryEntry[]) {
  const data = new Map<string, { value: Amount; unit: string }>();
  function add(k: string, v: Amount, u: string) {
    data.set(k, {
      unit: u,
      value: (data.get(k)?.value ?? netQuantity(0, 0, 0).net).plus(v),
    });
  }
  for (const { result: r, row } of rows) {
    if (r.units)
      add(
        row.itemId === "aac"
          ? "الثرمستون"
          : row.itemId === "concrete-block"
            ? "البلوك"
            : row.itemId === "natural-stone"
              ? "الحجر"
              : row.itemId === "hollow-clay"
                ? "الكتل الفخارية"
                : row.variant === "طابوق رملي جيري"
                  ? "الطابوق الرملي الجيري"
                  : "الطابوق الطيني",
        r.units.orderCount,
        "قطعة",
      );
    const m = r.mortar;
    if (!m) continue;
    if ("bags50Kg" in m && m.bags50Kg) {
      add("السمنت", m.bags50Kg, "كيس 50 كغم");
      add("الرمل", m.sandM3, "م³");
    } else if ("gypsumTon" in m) add("الجص", m.gypsumTon, "طن");
    else {
      add("اللاصق · أدنى", (m.selected ?? m.min).bags25Kg, "كيس 25 كغم");
      add("اللاصق · أعلى", (m.selected ?? m.max).bags25Kg, "كيس 25 كغم");
    }
  }
  const low = data.get("اللاصق · أدنى"),
    high = data.get("اللاصق · أعلى");
  if (low && high && low.value.eq(high.value)) {
    data.delete("اللاصق · أدنى");
    data.delete("اللاصق · أعلى");
    data.set("اللاصق", low);
  }
  return [...data];
}
