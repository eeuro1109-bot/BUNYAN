import { D, num, requireValue as check, type Num } from "../common.ts";

// SI input: m, m², m³, kg, kg/m³. Moisture and compaction in percentage points.
export const zero = new D(0);
export const positive = (s?: string) => (s?.trim() ? num(s) : null);
export const nonnegative = (s?: string) => (s?.trim() ? num(s, true) : null);
export const dryDensity = (wet: Num, w: Num) => wet.div(w.div(100).add(1));
export const targetDensity = (max: Num, required: Num) =>
  max.mul(required).div(100);
export const relativeCompaction = (field: Num, max: Num) =>
  field.div(max).mul(100);
export const looseThickness = (t: Num, compacted: Num, loose: Num) =>
  t.mul(compacted).div(loose);
export function liftLayout(height: Num, thickness: Num) {
  check(
    height.gte(0) && thickness.gt(0),
    "تحقق من ارتفاع الردم وسماكة الطبقة",
    "Check fill height and lift thickness",
  );
  const count = height.div(thickness).ceil();
  return {
    count,
    last: count.isZero() ? zero : height.minus(count.minus(1).mul(thickness)),
  };
}
export function moistureWater(mass: Num, deltaFraction: Num, rho: Num | null) {
  const water = mass.mul(D.max(0, deltaFraction));
  check(!water.gt(0) || rho?.gt(0), "أدخل كثافة الماء", "Enter water density");
  return {
    water,
    waterVolume: water.isZero() ? zero : water.div(rho!),
    drying: mass.gt(0) && deltaFraction.lt(0),
  };
}
// Only absorb roundoff from Decimal arithmetic, never a field acceptance tolerance.
export function reconcile(a: Num | null, b: Num | null) {
  if (a && b)
    check(
      a.minus(b).abs().lte(D.max(a.abs(), b.abs()).mul("1e-52")),
      "تعارض القياسات. وحّد العينة والكتلة الجافة والوحدات",
      "Inconsistent measurements. Check sample, dry mass and units",
    );
  return a ?? b;
}
export type MoistureSample = { wetKg: string; dryKg: string };
export type DensityInput = {
  dry?: string;
  wet?: string;
  moisture?: string;
  sample?: MoistureSample;
  wetKg?: string;
  sampleVolume?: string;
};
export function densityReading(input: DensityInput, trace: string[] = []) {
  let w = nonnegative(input.moisture),
    wet = positive(input.wet),
    dry = positive(input.dry);
  if (input.sample) {
    const a = num(input.sample.wetKg),
      b = num(input.sample.dryKg);
    check(
      a.gte(b),
      "كتلة العينة الرطبة أقل من الجافة",
      "Wet sample mass below dry mass",
    );
    w = reconcile(w, a.minus(b).mul(100).div(b));
    trace.push("w = (" + a + " − " + b + ") × 100 / " + b + " = " + w + " %");
  }
  if (input.wetKg || input.sampleVolume) {
    const m = num(input.wetKg ?? ""),
      v = num(input.sampleVolume ?? "");
    wet = reconcile(wet, m.div(v));
    trace.push("ρ wet = " + m + " / " + v + " = " + wet + " kg/m³");
  }
  if (wet && dry && !w) {
    check(
      wet.gte(dry),
      "الكثافة الرطبة أقل من الجافة",
      "Wet density below dry density",
    );
    w = wet.minus(dry).mul(100).div(dry);
  }
  if (wet && w) {
    dry = reconcile(dry, dryDensity(wet, w));
    trace.push("ρ dry = " + wet + " / (1 + " + w + "/100) = " + dry + " kg/m³");
  } else if (dry && w) wet = dry.mul(w.div(100).add(1));
  return { wet, dry, w };
}
export const soilStates = ["bank", "loose", "compacted"] as const;
export type SoilState = (typeof soilStates)[number];
export type SoilInput = DensityInput & { volume?: string };
export type SoilBalanceInput = {
  states: Partial<Record<SoilState, SoilInput>>;
  area?: string;
  height?: string;
  dryKg?: string;
  swellFactor?: string;
  shrinkFactor?: string;
  actualMoisture?: string;
  targetMoisture?: string;
  waterDensity?: string;
  useTargetDensity?: boolean;
};
export function compactionBalance(
  input: SoilBalanceInput,
  target: Num | null = null,
) {
  const trace: string[] = [];
  const read = (k: SoilState) => {
    const v = input.states[k] ?? {};
    const steps: string[] = [];
    const r = densityReading(v, steps);
    trace.push(...steps.map((s) => k + " · " + s));
    return { state: k, ...r, volume: nonnegative(v.volume) };
  };
  const bank = read("bank"),
    loose = read("loose"),
    compacted = read("compacted");
  const states = { bank, loose, compacted };
  const area = positive(input.area);
  let h = nonnegative(input.height);
  if (area && h) {
    compacted.volume = reconcile(compacted.volume, area.mul(h));
    trace.push(
      "V compacted = " + area + " × " + h + " = " + compacted.volume + " m³",
    );
  }
  if (input.useTargetDensity) {
    check(
      target,
      "أكمل بروكتور ونسبة الحدل المطلوبة",
      "Complete Proctor and required compaction",
    );
    compacted.dry = reconcile(compacted.dry, target);
  }
  let mass = nonnegative(input.dryKg);
  const factors = {
    loose: positive(input.swellFactor),
    compacted: positive(input.shrinkFactor),
  };
  // Solve linked volume, density and factor relations in either direction.
  for (let pass = 0; pass < 5; pass++) {
    for (const k of soilStates) {
      const r = states[k];
      if (r.volume && r.dry) mass = reconcile(mass, r.volume.mul(r.dry));
      if (mass && r.dry) r.volume = reconcile(r.volume, mass.div(r.dry));
      if (mass && r.volume?.gt(0)) {
        check(
          mass.gt(0),
          "لا تقبل كتلة جافة صفرية لحجم موجب",
          "Positive volume requires positive dry mass",
        );
        r.dry = reconcile(r.dry, mass.div(r.volume));
      }
      if (r.volume?.isZero()) mass = reconcile(mass, zero);
      if (r.dry && r.w)
        r.wet = reconcile(r.wet, r.dry.mul(r.w.div(100).plus(1)));
      if (r.wet && r.dry && !r.w) {
        check(r.wet.gte(r.dry), "راجع كثافة الحالة", "Check state density");
        r.w = r.wet.div(r.dry).minus(1).mul(100);
      }
    }
    for (const k of ["loose", "compacted"] as const) {
      const r = states[k];
      let factor = factors[k];
      if (bank.dry && r.dry) factor = reconcile(factor, bank.dry.div(r.dry));
      if (bank.volume?.gt(0) && r.volume)
        factor = reconcile(factor, r.volume.div(bank.volume));
      if (factor) {
        check(
          factor.gt(0),
          "معامل التحويل يجب أن يكون موجباً",
          "Conversion factor must be positive",
        );
        if (bank.volume)
          r.volume = reconcile(r.volume, bank.volume.mul(factor));
        if (r.volume)
          bank.volume = reconcile(bank.volume, r.volume.div(factor));
        if (bank.dry) r.dry = reconcile(r.dry, bank.dry.div(factor));
        if (r.dry) bank.dry = reconcile(bank.dry, r.dry.mul(factor));
        factors[k] = factor;
      }
    }
  }
  if (area && compacted.volume) h = reconcile(h, compacted.volume.div(area));
  const swell = factors.loose?.minus(1).mul(100) ?? null,
    shrink = factors.compacted
      ? new D(1).minus(factors.compacted).mul(100)
      : null;
  const ratio =
    loose.volume?.gt(0) && compacted.volume
      ? compacted.volume.div(loose.volume)
      : loose.dry && compacted.dry
        ? loose.dry.div(compacted.dry)
        : factors.loose && factors.compacted
          ? factors.compacted.div(factors.loose)
          : null;
  const reduction = ratio ? new D(1).minus(ratio).mul(100) : null;
  const requiredLoose =
    compacted.volume && ratio ? compacted.volume.div(ratio) : null;
  for (const k of soilStates) {
    const r = states[k];
    if (r.volume && r.dry)
      trace.push(
        "M dry (" +
          k +
          ") = " +
          r.volume +
          " × " +
          r.dry +
          " = " +
          mass +
          " kg",
      );
  }
  for (const k of ["loose", "compacted"] as const) {
    const r = states[k],
      factor = factors[k];
    if (!factor) continue;
    if (bank.volume?.gt(0) && r.volume)
      trace.push(
        "K " +
          k +
          " = " +
          r.volume +
          " / " +
          bank.volume +
          " = " +
          factor +
          " · V = " +
          bank.volume +
          " × " +
          factor +
          " = " +
          r.volume +
          " m³",
      );
    else if (bank.dry && r.dry)
      trace.push("K " + k + " = " + bank.dry + " / " + r.dry + " = " + factor);
  }
  if (swell)
    trace.push("Swell = (" + factors.loose + " − 1) × 100 = " + swell + " %");
  if (shrink)
    trace.push(
      "Shrinkage = (1 − " + factors.compacted + ") × 100 = " + shrink + " %",
    );
  if (reduction)
    trace.push("Reduction = (1 − " + ratio + ") × 100 = " + reduction + " %");
  if (requiredLoose && loose.dry && compacted.dry)
    trace.push(
      "V loose = " +
        compacted.volume +
        " × " +
        compacted.dry +
        " / " +
        loose.dry +
        " = " +
        requiredLoose +
        " m³",
    );
  const actual = nonnegative(input.actualMoisture),
    goal = nonnegative(input.targetMoisture),
    rho = positive(input.waterDensity);
  const water =
    mass && actual && goal
      ? moistureWater(mass, goal.minus(actual).div(100), rho)
      : null;
  if (water) {
    trace.push(
      "M water = " +
        mass +
        " × max(0, " +
        goal +
        " − " +
        actual +
        ") / 100 = " +
        water.water +
        " kg",
    );
    if (rho)
      trace.push(
        "V water = " +
          water.water +
          " / " +
          rho +
          " = " +
          water.waterVolume +
          " m³",
      );
  }
  return {
    states,
    area,
    height: h,
    mass,
    factors,
    swell,
    shrink,
    reduction,
    requiredLoose,
    water,
    trace,
  };
}
