import { Decimal } from "decimal.js";
import { concreteWorks, type ConcreteWorksState } from "./concrete.ts";

const D = Decimal.clone({ precision: 64 });
type Rows = ConcreteWorksState["rowsByItem"];
export type ConcreteRow = NonNullable<Rows[keyof Rows]>[number];
type Steel = Extract<ConcreteRow, { itemId: "steel" }>["inputs"];
const steel = concreteWorks.items.find((item) => item.id === "steel")!;
const blinding = concreteWorks.items.find((item) => item.id === "blinding")!;

function value(x: Decimal.Value) {
  if (typeof x === "string" && !/^\d+(\.\d+)?$/.test(x))
    throw new TypeError("Expected decimal");
  const n = new D(x);
  if (!n.isFinite() || n.lt(0))
    throw new RangeError("Expected nonnegative value");
  return n;
}
function positive(x: Decimal.Value) {
  const n = value(x);
  if (n.isZero()) throw new RangeError("Expected positive value");
  return n;
}
function count(x: number) {
  if (!Number.isSafeInteger(x) || x < 1) throw new RangeError("Invalid count");
  return x;
}
export function concreteArea(lengthM: number, widthM: number, n = 1) {
  return positive(lengthM).mul(positive(widthM)).mul(count(n));
}
export function concreteVolume(
  lengthM: number,
  widthM: number,
  heightM: number,
  n = 1,
) {
  return concreteArea(lengthM, widthM, n).mul(positive(heightM));
}
export function netQuantity(
  gross: Decimal.Value,
  deductions: Decimal.Value,
  wastagePercentage: number,
) {
  const net = value(gross).minus(value(deductions));
  if (net.lt(0)) throw new RangeError("Deductions exceed gross quantity");
  const waste = net.mul(value(wastagePercentage)).div(100);
  return {
    gross: value(gross),
    deductions: value(deductions),
    net,
    wastagePercentage,
    waste,
    total: net.plus(waste),
  };
}

export const concreteMixRatios = [
  "1:2:4",
  "1:1.5:3",
  "1:3:6",
  "1:4:8",
] as const;
export function concreteMix(
  wetM3: Decimal.Value,
  ratio: string,
  dryFactor: 1.54 | 1.52 = 1.54,
) {
  const parts = ratio.split(":");
  if (parts.length !== 3 || ![1.54, 1.52].includes(dryFactor))
    throw new RangeError("Invalid mix");
  const [cement, sand, gravel] = parts.map((p) => positive(p.trim())) as [
    Decimal,
    Decimal,
    Decimal,
  ];
  const wetVolume = value(wetM3);
  const dryM3 = wetVolume.mul(dryFactor);
  const sum = cement.plus(sand).plus(gravel);
  const cementKg = dryM3.mul(cement).mul(1400).div(sum);
  return {
    ratio,
    dryFactor,
    wetM3: wetVolume,
    dryM3,
    cementKg,
    cementTon: cementKg.div(1000),
    bags50Kg: cementKg.div(50),
    sandM3: dryM3.mul(sand).div(sum),
    gravelM3: dryM3.mul(gravel).div(sum),
  };
}

export function rebarWeight(bar: Steel) {
  if (!steel.diametersMm.includes(bar.diameterMm))
    throw new RangeError("Unsupported diameter");
  const squared = positive(bar.diameterMm).pow(2);
  const lengthM = positive(bar.lengthM).mul(count(bar.count));
  return {
    kgPerM: squared.div("162.2"),
    ton: lengthM.mul(squared).div(162200),
  };
}
export function rebarSchedule(
  bars: readonly Steel[],
  wastagePercentage: number = steel.wastagePercentage,
) {
  const weights = new Map<number, Decimal>();
  for (const bar of bars) {
    const prior = weights.get(bar.diameterMm) ?? new D(0);
    weights.set(bar.diameterMm, prior.plus(rebarWeight(bar).ton));
  }
  const byDiameter = steel.diametersMm.map((diameterMm) => ({
    diameterMm,
    ...netQuantity(weights.get(diameterMm) ?? 0, 0, wastagePercentage),
  }));
  return {
    unit: "طن",
    byDiameter,
    ...netQuantity(
      byDiameter.reduce((sum, row) => sum.plus(row.net), new D(0)),
      0,
      wastagePercentage,
    ),
  };
}

type Contact = { lengthM: number; widthM: number; count: number } & (
  | { kind: "column"; heightM: number }
  | { kind: "foundation"; thicknessM: number }
  | { kind: "beam"; exposedHeightM: number }
  | { kind: "flat" }
);
export function formworkArea(face: Contact) {
  const l = positive(face.lengthM),
    w = positive(face.widthM),
    n = count(face.count);
  switch (face.kind) {
    case "flat":
      return l.mul(w).mul(n);
    case "beam":
      return l.mul(w.plus(positive(face.exposedHeightM).mul(2))).mul(n);
    case "column":
    case "foundation":
      return l
        .plus(w)
        .mul(2)
        .mul(positive(face.kind === "column" ? face.heightM : face.thicknessM))
        .mul(n);
    default:
      throw new RangeError("Unknown contact geometry");
  }
}

type Openings = Extract<ConcreteRow, { itemId: "walls" }>["inputs"]["openings"];
function openingArea(openings: Openings) {
  if (Array.isArray(openings)) {
    if (openings.length) throw new TypeError("Missing opening rule");
    return new D(0);
  }
  if (!openings.clause.trim() || ![0.1, 0.5].includes(openings.thresholdM2))
    throw new RangeError("Invalid opening rule");
  return openings.entries.reduce((sum, o) => {
    const a = concreteArea(o.widthM, o.heightM);
    const n = count(o.count);
    return a.gt(openings.thresholdM2) ? sum.plus(a.mul(n)) : sum;
  }, new D(0));
}

// Openings and voids are per element. Overlap is the remaining distinct
// intersection for the whole row, excluding rebar and small service pipes.
export type ConcreteOverlap = { unit: "م²" | "م³"; quantity: Decimal.Value };
export function calculateConcreteRow(
  row: ConcreteRow,
  overlap?: ConcreteOverlap,
) {
  const item = concreteWorks.items.find((d) => d.id === row.itemId);
  if (!item || !item.allowedUnits.some((u) => u === row.unit))
    throw new RangeError("Invalid item or unit");
  if (
    item.requiredInputs.some((key) => key === "contractClause") &&
    (!("contractClause" in row.inputs) || !row.inputs.contractClause?.trim())
  )
    throw new TypeError("Missing contract clause");
  const n = count(row.inputs.count);
  const waste = row.wastagePercentage ?? item.wastagePercentage ?? 0;
  const finish = (
    gross: Decimal,
    deduction = new D(0),
    unit: ConcreteRow["unit"] = row.unit,
  ) => {
    if (overlap && overlap.unit !== unit)
      throw new RangeError("Overlap unit mismatch");
    const result = netQuantity(
      gross,
      deduction.plus(value(overlap?.quantity ?? 0)),
      waste,
    );
    return {
      rowId: row.rowId,
      itemId: row.itemId,
      unit,
      ...result,
      separatelyBillable:
        row.itemId !== "formwork" || row.inputs.billing === "separate",
    };
  };
  switch (row.itemId) {
    case "steel":
      return finish(rebarWeight(row.inputs).ton);
    case "formwork":
      return finish(
        positive(row.inputs.contactAreaM2).mul(n),
        openingArea(row.inputs.openings).mul(n),
      );
    case "precast":
      if (row.unit === "عدد") return finish(new D(n));
      if (row.unit === "م.ط")
        return finish(positive(row.inputs.lengthM).mul(n));
      return finish(
        concreteVolume(
          row.inputs.lengthM,
          row.inputs.widthM,
          row.inputs.heightM,
          n,
        ),
      );
    case "lintels": {
      const { lengthM, widthM, thicknessM } = row.inputs;
      const volume = concreteVolume(lengthM, widthM, thicknessM, n);
      return finish(row.unit === "م.ط" ? positive(lengthM).mul(n) : volume);
    }
    case "stairs": {
      const s = row.inputs;
      const waist = concreteVolume(s.inclinedLengthM, s.widthM, s.thicknessM);
      const steps = concreteVolume(
        s.riserM,
        s.treadM,
        s.widthM,
        s.stepCount,
      ).div(2);
      return finish(waist.plus(steps).plus(value(s.landingVolumeM3)).mul(n));
    }
    case "columns":
    case "necks-ties": {
      const { lengthM, widthM, heightM } = row.inputs;
      return finish(concreteVolume(lengthM, widthM, heightM, n));
    }
    case "walls": {
      const { lengthM, heightM, thicknessM, openings } = row.inputs;
      return finish(
        concreteVolume(lengthM, heightM, thicknessM, n),
        openingArea(openings).mul(thicknessM).mul(n),
      );
    }
    case "blinding":
    case "foundations":
    case "beams-slabs":
    case "grade-slab": {
      const s = row.inputs;
      const area = concreteArea(s.lengthM, s.widthM, n),
        t = positive(s.thicknessM);
      const rule = blinding.unitRule;
      const unit =
        row.itemId === "blinding"
          ? t.lte(rule.limit)
            ? rule.then
            : rule.otherwise
          : row.unit;
      const holes = "openings" in s ? openingArea(s.openings).mul(n) : new D(0);
      if (unit === "م²") return finish(area, holes, unit);
      const voids =
        "variant" in s && s.variant === "سقف هردي"
          ? value(s.voidVolumeM3).mul(n)
          : 0;
      return finish(area.mul(t), holes.mul(t).plus(voids), unit);
    }
  }
}
