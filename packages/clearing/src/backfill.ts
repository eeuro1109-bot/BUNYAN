import { D, num, sum, fmt, requireValue as check, type Num } from "./common.ts";
import {
  loft,
  cut,
  adjacent,
  subtract,
  volume,
  type Cell,
  type P,
} from "./solids.ts";
import { priorCells, type Prior } from "./strip.ts";
import { raftExcavation } from "./raft.ts";
import { soilTruck, soilTrips } from "./topsoil.ts";

export const fillZone = () => ({
  id: "",
  foundation: "isolated",
  source: "box",
  item: "",
  material: "",
  x: "",
  y: "",
  length: "",
  width: "",
  bottom: "",
  top: "",
  gross: "",
  occupied: "",
  confirmed: false,
});
export const embedded = () => ({
  kind: "foundation",
  x: "",
  y: "",
  bottom: "",
  length: "",
  width: "",
  height: "",
  axis: "x",
});
export const fillMaterial = () => ({
  aggregate: undefined as import("./subbase.ts").Aggregate | undefined,
  supply: undefined as import("./imported.ts").SupplyInfo | undefined,
  id: "",
  kind: "",
  compacted: "",
  bank: "",
  loose: "",
  lift: "",
  proctor: "",
  report: "",
  max: "",
  required: "",
  optimum: "",
  field: "",
  fieldMoisture: "",
  state: "dry",
  moisture: "",
  target: "",
  waterDensity: "",
  available: "",
  reuse: "",
  approval: "",
  haul: "",
  haulMoisture: "",
  truck: soilTruck(),
});
export type FillMaterial = ReturnType<typeof fillMaterial>;
type Zone = ReturnType<typeof fillZone>;
type Element = ReturnType<typeof embedded>;
export type FillSource = { id: string; kind: string; audit: string };
const signed = (s: string) => num(s, true, true);
const zero = new D(0);
const total = (cells: Cell[]) => sum(cells.map((c) => new D(volume(c))));
function box(
  r: Pick<Element, "x" | "y" | "length" | "width">,
  low: Num,
  high: Num,
) {
  const x = signed(r.x),
    y = signed(r.y),
    a = x.add(num(r.length)),
    b = y.add(num(r.width));
  const ring = (z: Num): P[] =>
    [
      [x, y],
      [a, y],
      [a, b],
      [x, b],
    ].map(([u, v]) => [+u!, +v!, +z]);
  return loft(ring(low), ring(high));
}
export function solid(e: Element) {
  const z = signed(e.bottom);
  if (e.kind !== "pipe") return box(e, z, z.add(num(e.height)));
  // Equal-area regular polygon preserves the full circular cross-sectional area.
  const n = 96,
    r = +num(e.width) / 2,
    rad = r * Math.sqrt((2 * Math.PI) / n / Math.sin((2 * Math.PI) / n)),
    x = +signed(e.x),
    y = +signed(e.y);
  const ring = (d: number) =>
    Array.from({ length: n }, (_, i): P => {
      const angle = (2 * Math.PI * i) / n,
        a = rad * Math.cos(angle),
        h = +z + r + rad * Math.sin(angle);
      return e.axis === "x" ? [x + d, y + a, h] : [x + a, y + d, h];
    });
  return loft(ring(0), ring(+num(e.length)));
}
export function remove(cells: Cell[], mask: Cell) {
  return cells.flatMap((c) => (adjacent(c, mask) ? subtract(c, mask) : [c]));
}
function sourceCells(source: FillSource) {
  const p = JSON.parse(source.audit) as Prior;
  check(
    p.mapped,
    "يلزم حفر موقّع أو إدخال يدوي صافٍ",
    "Locate excavation or enter net survey manually",
  );
  return source.kind === "raft"
    ? raftExcavation(p.forms, true, [], [], [], { prior: [], exclusions: "" })
        .netCells
    : priorCells(
        source.kind === "isolated" ? [p] : [],
        source.kind === "strip" ? [p] : [],
        [0, 0, 0],
      );
}
function clip(c: Cell, z: Num, above: boolean) {
  return cut(c, { normal: [0, 0, 1], points: [[0, 0, +z]], kind: "other" })[
    above ? 1 : 0
  ];
}
export function fillGeometry(
  zones: Zone[],
  elements: Element[],
  sources: FillSource[],
  saved: Cell[] = [],
) {
  const masks = elements.map(solid),
    used: Cell[] = [];
  check(
    zones.length &&
      new Set(zones.map((z) => z.id.trim())).size === zones.length,
    "معرّف متكرر",
    "Duplicate zone ID",
  );
  const rows = zones.map((z) => {
    const low = signed(z.bottom),
      high = signed(z.top),
      h = high.minus(low);
    check(
      h.gt(0) && z.id.trim() && z.material.trim(),
      "أدخل معرّفي المنطقة والمادة ومنسوب نهاية أعلى من القاع",
      "Enter zone and material IDs and a finish above the base",
    );
    if (z.source === "manual") {
      const gross = num(z.gross),
        occupied = num(z.occupied, true);
      check(
        z.confirmed && occupied.lte(gross),
        "أكد حدود الحصر اليدوي وتحقق من الاستقطاعات",
        "Confirm manual boundaries and check deductions",
      );
      return {
        z,
        low,
        high,
        h,
        gross,
        occupied,
        net: gross.minus(occupied),
        cells: [] as Cell[],
        original: [] as Cell[],
        deductions: [] as Num[],
      };
    }
    const src = sources.find((s) => s.id === z.item && s.kind === z.foundation);
    check(
      z.source === "box" || src,
      "حدد بند الحفر السابق",
      "Select prior excavation",
    );
    const raw =
      z.source === "box"
        ? [box(z, low, high)]
        : sourceCells(src!)
            .map((c) => clip(clip(c, low, true), high, false))
            .filter((c) => volume(c) > 1e-10);
    const original: Cell[] = [];
    for (const c of raw)
      original.push(...original.reduce((p, m) => remove(p, m), [c]));
    const gross = total(original);
    check(
      gross.gt(0),
      "لا يقع الحفر بين المنسوبين",
      "No excavation within the elevation range",
    );
    let cells = original;
    const deductions = masks.map((m) => {
      const before = total(cells);
      cells = remove(cells, m);
      return D.max(0, before.minus(total(cells)));
    });
    const net = total(cells);
    for (const mask of [...saved, ...used]) {
      check(
        net.minus(total(remove(cells, mask))).lte("1e-8"),
        "تداخل مع ردم آخر. افصل حدود المناطق أو المناسيب",
        "Overlapping backfill. Separate zones or elevation ranges",
      );
    }
    used.push(...cells);
    return {
      z,
      low,
      high,
      h,
      gross,
      occupied: D.max(0, gross.minus(net)),
      net,
      cells,
      original,
      deductions,
    };
  });
  return {
    rows,
    cells: used,
    gross: sum(rows.map((r) => r.gross)),
    net: sum(rows.map((r) => r.net)),
    occupied: sum(rows.map((r) => r.occupied)),
  };
}
const percent = (v: string) => num(v, true).div(100);
export function fillBalance(
  geometry: ReturnType<typeof fillGeometry>,
  materials: FillMaterial[],
) {
  const ids = materials.map((m) => m.id.trim());
  check(
    !ids.includes("") &&
      new Set(ids).size === ids.length &&
      geometry.rows.every((r) => ids.includes(r.z.material.trim())),
    "حدّد مادة فريدة لكل رمز واربط المناطق بها",
    "Assign each zone a valid unique material code",
  );
  return materials.map((m) => {
    const rows = geometry.rows.filter(
        (r) => r.z.material.trim() === m.id.trim(),
      ),
      v = sum(rows.map((r) => r.net));
    check(
      rows.length && m.kind,
      "حدد النوع واربط المادة بمنطقة",
      "Choose a type and assign material to a zone",
    );
    const trace: string[] = [];
    const max = m.max ? num(m.max) : null,
      required = m.required ? num(m.required) : null;
    if (max || required || m.field || m.optimum) {
      check(
        m.proctor && max && required,
        "أكمل نوع بروكتور والكثافة القصوى ونسبة الحدل المطلوبة",
        "Complete Proctor method, maximum density and required compaction",
      );
      if (m.optimum) num(m.optimum, true);
    }
    const target = max && required ? max.mul(required).div(100) : null;
    if (target)
      trace.push(
        "ρ target = " + max + " × " + required + " / 100 = " + fmt(target),
      );
    const field = m.field ? num(m.field) : null;
    const sampleMoisture = m.supply ? m.fieldMoisture : m.moisture;
    const dry =
      field && m.state === "wet"
        ? field.div(percent(sampleMoisture).add(1))
        : field;
    if (field && m.state === "wet")
      trace.push(
        "ρ dry = " +
          field +
          " / (1 + " +
          sampleMoisture +
          "/100) = " +
          fmt(dry!),
      );
    const rc = dry && max ? dry.div(max).mul(100) : null;
    if (rc)
      trace.push(
        "RC = " + fmt(dry!) + " / " + max + " × 100 = " + fmt(rc) + "%",
      );
    const density = m.compacted ? num(m.compacted) : target;
    check(
      density && (!target || density.gte(target)),
      "أدخل كثافة جافة محدولة تحقق الهدف أو استخدم هدف بروكتور",
      "Enter a compacted dry density meeting the target or use the Proctor target",
    );
    const mass = v.mul(density),
      looseDensity = num(m.loose),
      loose = mass.div(looseDensity),
      bank = m.aggregate && !m.bank ? null : mass.div(num(m.bank));
    trace.push(
      "M dry = " + fmt(v) + " × " + fmt(density) + " = " + fmt(mass) + " kg",
      "V loose = " +
        fmt(mass) +
        " / " +
        m.loose +
        " = " +
        fmt(loose) +
        " m³" +
        (bank
          ? " · V bank = " +
            fmt(mass) +
            " / " +
            m.bank +
            " = " +
            fmt(bank) +
            " m³"
          : ""),
    );
    const lift = num(m.lift),
      lifts = rows.map((r) => {
        const count = r.h.div(lift).ceil(),
          last = count.isZero() ? zero : r.h.minus(count.minus(1).mul(lift));
        if (count.gt(0))
          trace.push(
            r.z.id +
              " · N = ⌈" +
              fmt(r.h) +
              " / " +
              lift +
              "⌉ = " +
              count +
              " · t last = " +
              fmt(r.h) +
              " − " +
              count.minus(1) +
              " × " +
              lift +
              " = " +
              fmt(last) +
              " m",
          );
        return {
          id: r.z.id,
          count,
          last,
          lift,
          loose: lift.mul(density).div(looseDensity),
          lastLoose: last.mul(density).div(looseDensity),
        };
      });
    const w = m.moisture ? percent(m.moisture) : null;
    const delta = m.target ? percent(m.target).minus(w ?? zero) : null;
    check(!delta || w, "أدخل الرطوبة الفعلية", "Enter actual moisture");
    const water = delta ? mass.mul(D.max(0, delta)) : null;
    const rhoWater = m.waterDensity ? num(m.waterDensity) : null;
    check(!water?.gt(0) || rhoWater, "أدخل كثافة الماء", "Enter water density");
    const waterVolume = water
      ? water.isZero()
        ? zero
        : water.div(rhoWater!)
      : null;
    if (water)
      trace.push(
        "M water = " +
          fmt(mass) +
          " × max(0, " +
          m.target +
          " − " +
          m.moisture +
          ") / 100 = " +
          fmt(water) +
          " kg" +
          (water.gt(0)
            ? " · V = " +
              fmt(water) +
              " / " +
              m.waterDensity +
              " = " +
              fmt(waterVolume!) +
              " m³"
            : ""),
      );
    const available = m.available || m.reuse ? num(m.available, true) : null,
      ratio = available ? percent(m.reuse) : null;
    check(
      !ratio || ratio.lte(1),
      "نسبة الصلاحية من 0 إلى 100",
      "Reuse must be 0–100%",
    );
    const reusable = available && ratio ? available.mul(ratio) : null;
    const imported = reusable ? D.max(0, mass.minus(reusable)) : null,
      surplus = reusable ? D.max(0, reusable.minus(mass)) : null,
      used = reusable ? D.min(mass, reusable) : null;
    if (reusable)
      trace.push(
        "M reusable = " +
          available +
          " × " +
          m.reuse +
          " / 100 = " +
          fmt(reusable) +
          " kg · M import = max(0, " +
          fmt(mass) +
          " − " +
          fmt(reusable) +
          ") = " +
          fmt(imported!) +
          " kg · M surplus = max(0, " +
          fmt(reusable) +
          " − " +
          fmt(mass) +
          ") = " +
          fmt(surplus!) +
          " kg",
      );
    const cargo =
      m.haul === "import"
        ? imported
        : m.haul === "reuse"
          ? used
          : m.haul === "surplus"
            ? surplus
            : mass;
    check(
      !m.haul || cargo,
      "أكمل موازنة المادة للنقل",
      "Complete material balance before haulage",
    );
    const wet = m.haul
      ? cargo!.mul(percent(m.haulMoisture).add(1)).div(1000)
      : null;
    const trips = wet
      ? soilTrips(cargo!.div(looseDensity), wet, m.truck)
      : null;
    if (trips)
      trace.push(
        "M wet = " +
          fmt(cargo!) +
          " × (1 + " +
          m.haulMoisture +
          "/100) / 1000 = " +
          fmt(wet!) +
          " t · N = " +
          trips.trace,
      );
    return {
      m,
      v,
      mass,
      bank,
      loose,
      importedLoose: imported?.div(looseDensity),
      usedLoose: used?.div(looseDensity),
      lifts,
      rc,
      target,
      passed: rc ? rc.gte(required!) : null,
      water,
      waterVolume,
      drying: delta?.lt(0),
      reusable,
      used,
      imported,
      surplus,
      wet,
      trips,
      trace,
    };
  });
}
