import type { Decimal } from "decimal.js";
import {
  earthworksDivision,
  concreteWorks,
  masonryWorks,
} from "@bunyan/boq-library";
import type { UnitId } from "@bunyan/units";
import type { ConcreteEntry } from "../concrete/model.ts";
import type { MasonryEntry } from "../masonry/model.ts";
import type { State } from "../clearing/state.ts";
import { boq, D, type Material, type NewEntry } from "./store.ts";
type Labels = readonly { path: string; label: readonly [string, string] }[];

const MaterialDecimal = D.clone({ precision: 96 });
const snapshot = (x: unknown) =>
  JSON.stringify(x, (_, v) => (typeof v === "bigint" ? String(v) : v));
export function construction(x: ConcreteEntry | MasonryEntry): NewEntry {
  const concrete = "mix" in x;
  const model = concrete ? concreteWorks : masonryWorks;
  const q = "quantity" in x.result ? x.result.quantity : x.result;
  const item = x.draft.item;
  const f = "fields" in x.draft ? x.draft.fields : x.draft.f;
  const detail = [
    f.variant,
    f.application,
    f.description,
    f.diameterMm && item.id === "steel" ? "Ø" + f.diameterMm + " mm" : "",
    f.thickness ? f.thickness + " cm" : "",
    concrete ? x.mix?.ratio : f.mortar,
  ]
    .filter(Boolean)
    .join(" · ");
  const materials: Material[] = [];
  function add(
    materialId: string,
    name: string,
    unit: UnitId,
    supply: Decimal.Value,
    percent = q.wastagePercentage,
    variant = "",
    net?: Decimal.Value,
  ) {
    const s = new MaterialDecimal(supply);
    materials.push({
      materialId,
      name,
      unit,
      variant,
      netQuantity:
        net === undefined
          ? s.mul(100).div(new D(percent).plus(100)).toFixed()
          : new D(net).toFixed(),
      wastePercentage: String(percent),
      supplyQuantity: s.toFixed(),
      quantityBasis: "inclusive",
    });
  }
  let formula = "Q = gross − deductions";
  if (concrete) {
    if (x.mix) {
      add("cement", "سمنت", "kg", x.mix.cementKg);
      add("sand", "رمل", "m3", x.mix.sandM3);
      add("gravel", "حصى", "m3", x.mix.gravelM3);
      formula += "; Vdry = Vwet × " + x.mix.dryFactor;
    } else if (x.row.itemId === "steel") {
      add(
        "steel",
        "حديد التسليح",
        "t",
        q.total,
        q.wastagePercentage,
        "Ø" + x.row.inputs.diameterMm,
      );
      formula += "; kg/m = d²/162.2";
    }
  } else {
    const { units, mortar: m } = x.result;
    if (units)
      add(
        item.id,
        item.arabicName,
        "each",
        units.orderCount,
        units.basis === "inclusive440" ? 0 : q.wastagePercentage,
        [
          x.row.variant,
          x.row.thicknessCm,
          "grade" in x.row ? x.row.grade : "",
        ].join(" "),
        units.net,
      );
    if (m && "wet" in m) {
      const w = m.wet.wastagePercentage;
      if (m.cementKg) {
        add("cement", "سمنت", "kg", m.cementKg, w);
        add("sand", "رمل", "m3", m.sandM3, w);
      } else add("gypsum", "جص", "kg", m.gypsumKg, w);
      formula += "; Vdry = Vwet × 1.33";
    } else if (m?.selected)
      add(
        "adhesive",
        "لاصق",
        "kg",
        m.selected.kg.total,
        m.selected.kg.wastagePercentage,
      );
    else if (m)
      formula +=
        "; adhesive range only (kg): " + m.min.kg.total + "–" + m.max.kg.total;
  }
  const included = concrete && !x.result.separatelyBillable;
  return {
    categoryId: model.categoryId,
    libraryItemId: item.id,
    version: model.version,
    calculatorId: concrete ? "concrete" : "masonry",
    recordId: x.id,
    elementId: x.row.rowId,
    source: "calculator",
    ar: item.arabicName + " · " + detail,
    en: item.englishName + " · " + detail,
    unit: concreteWorks.units[x.row.unit],
    gross: q.gross.toFixed(),
    deductions: q.deductions.toFixed(),
    waste: String(q.wastagePercentage),
    materials,
    status: "review",
    reference:
      "iraqiStandardCode" in item
        ? String(item.iraqiStandardCode ?? "")
        : (f.clause ?? ""),
    method: f.clause ?? f.billing ?? "",
    inputs: snapshot(x.row),
    formula,
    snapshot: snapshot(x),
    ...(included
      ? {
          payable: "0",
          reason: "Included in concrete",
          evidence: f.clause || "billing",
        }
      : {}),
  };
}
const keys = {
  lines: "",
  soilLines: "topsoil",
  footingLines: "footings",
  stripLines: "strip",
  raftLines: "raft",
  trenchLines: "trench",
  compactionLines: "compaction",
  fillLines: "backfill",
  bulkLines: "bulk",
} as const;
type Key = keyof typeof keys;
const earthUnits: Record<string, UnitId> = {
  m2: "boq.m2",
  m3: "boq.m3",
  kg: "boq.kg",
  t: "boq.t",
  lm: "boq.lm",
  each: "boq.each",
  trip: "boq.trip",
  ls: "boq.ls",
};
function read(x: string) {
  return new D(
    x
      .trim()
      .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
      .replace("٫", "."),
  ).toFixed();
}
export function earth(
  key: Key,
  line: State[Key][number],
  routes: Labels = [],
): NewEntry {
  const soil = "zones" in line ? line : null;
  const path = soil?.grading
    ? "grading"
    : soil?.rock
      ? "rock"
      : soil?.subbase
        ? "subbase"
        : soil?.imported
          ? "imported"
          : soil?.floor
            ? "underfloor"
            : keys[key];
  const route = routes.find((r) => r.path === "/takeoff/" + path);
  const detail =
    (soil?.zones.join(", ") ?? ("work" in line ? line.work : "")) +
    " · " +
    line.unit;
  const engineering = line.engineering ?? read(line.actual);
  const gross = line.before ?? engineering;
  const materials: Material[] = (line.supplies ?? []).map((m) => ({
    materialId: "fill-" + m.id,
    name: m.id,
    variant: m.kind,
    unit: "m3",
    netQuantity: m.loose,
    supplyQuantity: m.loose,
    quantityBasis: "inclusive",
    specification: "Loose",
  }));
  return {
    categoryId: earthworksDivision.id,
    materials,
    deductions: new D(gross).minus(engineering).toFixed(),
    calculatorId: path || "clearing",
    recordId: line.id,
    elementId: detail,
    source: "accepted",
    ar: (route?.label[0] ?? "تنظيف الموقع") + " · " + detail,
    en: (route?.label[1] ?? "Site clearing") + " · " + detail,
    unit: earthUnits[line.unit]!,
    gross,
    actual: read(line.actual),
    payable: read(line.accepted),
    reason: line.approval,
    evidence: line.contract,
    reference: line.contract,
    status: "review",
    method: soil?.basis ?? line.unit,
    inputs: line.audit,
    snapshot: snapshot(line),
    formula: line.engineering
      ? "Qnet = gross − deductions; Qpay = accepted"
      : "Q = actual; Qpay = accepted",
  };
}
export function earthEntries(
  previous: State | null,
  patch: Partial<State>,
  routes: Labels,
) {
  const batch: NewEntry[] = [];
  for (const key of Object.keys(keys) as Key[])
    for (const line of patch[key] ?? [])
      if (!previous?.[key].some((old) => old === line))
        batch.push(earth(key, line, routes));
  return batch;
}
export function transferEarth(
  previous: State,
  patch: Partial<State>,
  routes: Labels,
) {
  const batch = earthEntries(previous, patch, routes);
  if (batch.length) boq.addBOQItem(batch);
}
