import { Decimal } from "decimal.js";
import { netQuantity } from "./concrete-engine.ts";
import { masonryWorks, type MasonryWorksState } from "./masonry.ts";

const D = Decimal.clone({ precision: 64 });
type Rows = MasonryWorksState["rowsByItem"];
export type MasonryRow = NonNullable<Rows[keyof Rows]>[number];
type Wall = Exclude<MasonryRow, { itemId: "dpc" }>;

// Project estimates pending verification. Rates already account for joints.
export const masonryRates = {
  status: "review",
  minimumOpeningM2: 0.1,
  brick: {
    jointMm: 10,
    perM3: 376,
    inclusivePerM3: 440,
    perM2: 47,
    wetPerM3: 0.25,
    wetPerPartitionM2: 0.03,
  },
  block: { jointMm: 15, perM2: 12.5, wetPerM2: 0.025 },
  aac: { jointMm: 3, perM2: 8.33, minKgPerM2: 1.5, maxKgPerM2: 2, bagKg: 25 },
  mortar: {
    dryFactor: 1.33,
    cementKgPerM3: 1400,
    bagKg: 50,
    gypsumKgPerWetM3: 1000,
  },
} as const;
export type MasonryOptions = {
  brickSupply?: "inclusive440" | "percentage";
  adhesiveKgPerM2?: number;
  unitsPerMeasuredUnit?: number;
  wetMortarM3PerMeasuredUnit?: number;
};
function positive(x: number) {
  if (!Number.isFinite(x) || x <= 0)
    throw new RangeError("Expected a positive dimension or rate");
  return new D(x);
}
function count(n: number) {
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError("Invalid count");
  return n;
}
function checkRow(row: MasonryRow) {
  const item = masonryWorks.items.find((x) => x.id === row.itemId);
  if (!item || !item.allowedUnits.some((u) => u === row.unit))
    throw new RangeError("Invalid masonry item or unit");
  const variant = item.variants.find((v) => v.name === row.variant);
  if (
    !variant ||
    ("grade" in variant &&
      (!("grade" in row) || row.grade !== variant.grade)) ||
    ("grades" in variant &&
      (!("grade" in row) || !variant.grades.some((g) => g === row.grade)))
  )
    throw new RangeError("Invalid variant or grade");
  if (
    "applications" in item &&
    !(
      "application" in row &&
      item.applications.some(
        (a) => a.name === row.application && a.unit === row.unit,
      )
    )
  )
    throw new RangeError("Invalid application unit");
  if (
    ("minThicknessCm" in item && row.thicknessCm < item.minThicknessCm) ||
    ("thicknessesCm" in item &&
      !item.thicknessesCm.some((t) => t === row.thicknessCm))
  )
    throw new RangeError("Invalid thickness");
  if (row.itemId === "hollow-clay" && !row.contractClause.trim())
    throw new RangeError("Missing measurement clause");
  return item;
}

// Deduction counts cover the entire row. Enter distinct in-wall portions only.
export function masonryQuantities(row: MasonryRow) {
  const item = checkRow(row);
  const length = positive(row.lengthM).mul(count(row.count));
  const thickness = positive(row.thicknessCm).div(100);
  const area = length.mul(
    positive(row.itemId === "dpc" ? row.widthM : row.heightM),
  );
  const volume = area.mul(thickness);
  let removedArea = new D(0),
    removedVolume = new D(0);
  const ids = new Set<string>();
  if (row.itemId !== "dpc")
    for (const d of row.deductions) {
      const id = d.id.trim();
      if (!id || ids.has(id) || !masonryWorks.deductionTypes.includes(d.kind))
        throw new RangeError("Invalid or repeated deduction");
      ids.add(id);
      const face = positive(d.widthM).mul(positive(d.heightM));
      const depth = positive(d.thicknessCm).div(100);
      const n = count(d.count);
      if (
        d.widthM > row.lengthM ||
        d.heightM > row.heightM ||
        depth.gt(thickness)
      )
        throw new RangeError("Deduction outside wall");
      const opening = d.kind === "فتحة باب" || d.kind === "فتحة شباك";
      if (opening && face.lt(masonryRates.minimumOpeningM2)) continue;
      removedArea = removedArea.plus(face.mul(n));
      removedVolume = removedVolume.plus(face.mul(n).mul(depth));
    }
  const waste = row.wastagePercentage ?? item.wastagePercentage ?? 0;
  const areaM2 = netQuantity(area, removedArea, waste);
  const volumeM3 = netQuantity(volume, removedVolume, waste);
  const quantity =
    row.unit === "م³"
      ? volumeM3
      : row.unit === "م²"
        ? areaM2
        : netQuantity(length, 0, waste);
  return { unit: row.unit, quantity, areaM2, volumeM3 };
}

export function mortarBreakdown(
  wetM3: Decimal.Value,
  kind: "1:3" | "1:4" | "gypsum",
  waste = 10,
) {
  const wet = netQuantity(wetM3, 0, waste);
  const rates = masonryRates.mortar;
  const dryM3 = wet.total.mul(rates.dryFactor);
  if (kind === "gypsum") {
    const gypsumKg = wet.total.mul(rates.gypsumKgPerWetM3);
    return { kind, wet, dryM3, gypsumKg, gypsumTon: gypsumKg.div(1000) };
  }
  if (kind !== "1:3" && kind !== "1:4")
    throw new RangeError("Unknown mortar ratio");
  const sandParts = kind === "1:3" ? 3 : 4;
  const cementKg = dryM3.mul(rates.cementKgPerM3).div(1 + sandParts);
  return {
    kind,
    wet,
    dryM3,
    cementKg,
    bags50Kg: cementKg.div(rates.bagKg),
    sandM3: dryM3.mul(sandParts).div(1 + sandParts),
  };
}

export function adhesiveBreakdown(
  areaM2: Decimal.Value,
  kgPerM2?: number,
  waste = 10,
) {
  const { minKgPerM2, maxKgPerM2, bagKg } = masonryRates.aac;
  const area = netQuantity(areaM2, 0, 0).net;
  function demand(rate: number) {
    const kg = netQuantity(area.mul(positive(rate)), 0, waste);
    return { kgPerM2: rate, kg, bags25Kg: kg.total.div(bagKg) };
  }
  return {
    kind: "adhesive" as const,
    min: demand(minKgPerM2),
    max: demand(maxKgPerM2),
    selected: kgPerM2 === undefined ? null : demand(kgPerM2),
  };
}

function materialRates(row: Wall, q: ReturnType<typeof masonryQuantities>) {
  const { brick, block, aac } = masonryRates;
  const area = q.areaM2.net,
    volume = q.volumeM3.net;
  if (row.itemId === "concrete-block")
    return { units: area.mul(block.perM2), wet: area.mul(block.wetPerM2) };
  if (row.itemId === "aac") return { units: area.mul(aac.perM2) };
  if (
    row.itemId === "clay-bearing" ||
    row.itemId === "clay-partition" ||
    row.variant === "طابوق طيني نظيف"
  ) {
    if (row.thicknessCm >= 24)
      return {
        units: volume.mul(brick.perM3),
        inclusive: volume.mul(brick.inclusivePerM3),
        wet: volume.mul(brick.wetPerM3),
      };
    if (row.thicknessCm === 12)
      return {
        units: area.mul(brick.perM2),
        wet: area.mul(brick.wetPerPartitionM2),
      };
    return { wet: volume.mul(brick.wetPerM3) };
  }
  return {};
}

export function calculateMasonryRow(
  row: MasonryRow,
  options: MasonryOptions = {},
) {
  const q = masonryQuantities(row);
  const result = { rowId: row.rowId, itemId: row.itemId, ...q };
  if (row.itemId === "dpc") return { ...result, units: null, mortar: null };
  const rates = materialRates(row, q);
  const net =
    options.unitsPerMeasuredUnit === undefined
      ? rates.units
      : q.quantity.net.mul(positive(options.unitsPerMeasuredUnit));
  const inclusive =
    options.unitsPerMeasuredUnit === undefined &&
    options.brickSupply !== "percentage"
      ? rates.inclusive
      : undefined;
  const total =
    inclusive ?? net?.plus(net.mul(q.quantity.wastagePercentage).div(100));
  const units =
    net && total
      ? {
          net,
          total,
          waste: total.minus(net),
          basis: inclusive ? "inclusive440" : "percentage",
          orderCount: total.ceil(),
        }
      : null;
  const waste = row.mortarWastagePercentage ?? 10;
  if (row.itemId === "aac") {
    if (row.mortar !== "مونة لاصقة للثرمستون")
      throw new RangeError("Expected AAC adhesive");
    return {
      ...result,
      units,
      mortar: adhesiveBreakdown(q.areaM2.net, options.adhesiveKgPerM2, waste),
    };
  }
  const wet =
    options.wetMortarM3PerMeasuredUnit === undefined
      ? rates.wet
      : q.quantity.net.mul(positive(options.wetMortarM3PerMeasuredUnit));
  if (!wet) return { ...result, units, mortar: null };
  const kind =
    row.mortar === "مونة جص"
      ? "gypsum"
      : row.mortar === "مونة سمنت ورمل 1:3"
        ? "1:3"
        : row.mortar === "مونة سمنت ورمل 1:4"
          ? "1:4"
          : null;
  if (
    !kind ||
    (kind === "gypsum" &&
      row.variant !== "قاطع داخلي" &&
      !("application" in row && row.application === "قواطع داخلية"))
  )
    throw new RangeError("Invalid mortar for application");
  return { ...result, units, mortar: mortarBreakdown(wet, kind, waste) };
}
