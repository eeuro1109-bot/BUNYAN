import { D, num, fmt, sum, requireValue as check, type Num } from "./common.ts";
import { raftExcavation } from "./raft.ts";
import type { Footing } from "./footing.ts";
import { soilTruck, soilTrips } from "./topsoil.ts";
import { priorCells, type Prior } from "./strip.ts";
import { volume, subtract, adjacent, type Cell } from "./solids.ts";
type Layer = Footing["layers"][number];
const zero = new D(0);
export const destination = () => ({ id: "", ...soilTruck() });
export type Destination = ReturnType<typeof destination>;
export type BulkPrior = {
  pits: Prior[];
  strips: Prior[];
  rafts: Prior[];
  cells: Cell[];
  unmapped: boolean;
};
export function sections(f: Footing, text: string, mid: boolean, wet: boolean) {
  const lines = text.trim().split(/\n+/);
  const n = f.layers.length;
  const stations = lines.map((line) => {
    const values = line
      .trim()
      .split(/[\s,،]+/)
      .map((s, i) => num(s, true, i === 0));
    check(
      values.length === 2 + n * (wet ? 2 : 1),
      "أكمل مساحة الردم والحفر لكل طبقة حسب ترتيبها",
      "Enter fill and each layer cut area in order",
    );
    const cut = values.slice(2, 2 + n),
      below = values.slice(2 + n);
    check(
      below.every((x, i) => x.lte(cut[i]!)),
      "المساحة المغمورة تتجاوز الحفر",
      "Submerged area exceeds excavation",
    );
    return { x: values[0]!, fill: values[1]!, cut, below };
  });
  const step = mid ? 2 : 1;
  check(
    stations.length > step && (stations.length - 1) % step === 0,
    "أكمل المقاطع الطرفية والوسطية",
    "Complete end and midpoint sections",
  );
  const trace: string[] = [];
  const intervals = stations
    .filter((_, i) => i % step === 0 && i > 0)
    .map((end, i) => {
      const start = stations[i * step]!,
        middle = mid ? stations[i * step + 1] : null;
      const length = end.x.minus(start.x);
      check(
        length.gt(0) && (!middle || middle.x.eq(start.x.add(length.div(2)))),
        "رتّب المحطات تصاعدياً وضع المقطع الوسطي في المنتصف",
        "Use increasing chainages and true midpoint stations",
      );
      const integrate = (label: string, get: (s: typeof end) => Num) => {
        const a = get(start),
          b = get(end),
          m = middle ? get(middle) : null;
        const result = length
          .mul(a.add(b).add(m ? m.mul(4) : zero))
          .div(m ? 6 : 2);
        trace.push(
          label +
            " = " +
            fmt(length) +
            " × (" +
            fmt(a) +
            (m ? " + 4 × " + fmt(m) : "") +
            " + " +
            fmt(b) +
            ") / " +
            (m ? 6 : 2) +
            " = " +
            fmt(result) +
            " m³",
        );
        return result;
      };
      return {
        fill: integrate("Fill", (s) => s.fill),
        cut: f.layers.map((_, k) => integrate("V" + (k + 1), (s) => s.cut[k]!)),
        below: wet ? integrate("V wet", (s) => sum(s.below)) : zero,
      };
    });
  const layers = f.layers.map((r, k) => ({
    key: f.id + " / " + (k + 1),
    r,
    bank: sum(intervals.map((i) => i.cut[k]!)),
  }));
  const bank = sum(layers.map((l) => l.bank)),
    soil = sum(layers.filter((l) => l.r.kind === "soil").map((l) => l.bank));
  const below = sum(intervals.map((i) => i.below));
  return {
    stations,
    trace,
    layers,
    bank,
    soil,
    rock: bank.minus(soil),
    fill: sum(intervals.map((i) => i.fill)),
    below: wet ? below : null,
    above: wet ? bank.minus(below) : null,
    unknown: wet ? zero : bank,
    raw: bank,
    overlap: zero,
    deducted: zero,
    excludedVolume: zero,
  };
}
export function balance({
  key,
  r,
  bank,
}: {
  key: string;
  r: Layer;
  bank: Num;
}) {
  const ratio = r.reuse ? num(r.reuse, true).div(100) : null;
  check(
    !ratio || ratio.lte(1),
    "نسبة صلاحية الاستخدام من 0 إلى 100",
    "Reuse must be between 0 and 100%",
  );
  const loose = r.swell ? bank.mul(num(r.swell, true).div(100).plus(1)) : null;
  const tons = r.density ? bank.mul(num(r.density)).div(1000) : null;
  const reuse = loose && ratio ? loose.mul(ratio) : null,
    reuseMass = tons && ratio ? tons.mul(ratio) : null;
  return {
    key,
    r,
    bank,
    loose,
    tons,
    reuse,
    reuseMass,
    disposal: loose && reuse ? loose.minus(reuse) : null,
    disposalMass: tons && reuseMass ? tons.minus(reuseMass) : null,
  };
}
export type BulkInput = {
  forms: Footing[];
  exclusions: string;
  mode: string;
  stations: string;
  wet: boolean;
  confirmed: boolean;
};
export function bulkExcavation(s: BulkInput, prior: BulkPrior) {
  const spatial = s.mode === "spatial";
  check(
    s.forms.length && s.forms[0]!.id.trim(),
    "أدخل معرّف المنطقة",
    "Enter zone ID",
  );
  check(
    s.confirmed || (spatial && !prior.unmapped),
    "أكد استبعاد الكميات السابقة غير المحددة مكانياً",
    "Confirm unlocated previous work has been excluded",
  );
  const data = spatial
    ? raftExcavation(
        s.forms,
        s.confirmed,
        prior.pits,
        prior.strips,
        prior.rafts,
        { exclusions: s.exclusions, prior: prior.cells },
      )
    : sections(s.forms[0]!, s.stations, s.mode === "prism", s.wet);
  const layers = data.layers.filter((l) => l.bank.gt(0)).map(balance);
  return { data, ...materialTotals(layers) };
}
export function materialTotals(layers: ReturnType<typeof balance>[]) {
  const total = (
    k: "loose" | "tons" | "reuse" | "disposal" | "reuseMass" | "disposalMass",
  ) => (layers.every((l) => l[k]) ? sum(layers.map((l) => l[k]!)) : null);
  return {
    layers,
    loose: total("loose"),
    tons: total("tons"),
    reuse: total("reuse"),
    reuseMass: total("reuseMass"),
    disposal: total("disposal"),
    disposalMass: total("disposalMass"),
  };
}
export function bulkHaul(
  layers: ReturnType<typeof balance>[],
  destinations: Destination[],
) {
  const targets = new Map(destinations.map((d) => [d.id.trim(), d]));
  check(
    !targets.has("") && targets.size === destinations.length,
    "أدخل معرفاً فريداً لكل وجهة",
    "Unique destination identifiers required",
  );
  const groups = new Map<
    string,
    { id: string; group: string; use: string; volume: Num; mass: Num }
  >();
  for (const l of layers)
    for (const use of ["reuse", "disposal"] as const) {
      const volume = l[use],
        mass = use === "reuse" ? l.reuseMass : l.disposalMass;
      check(
        volume && mass,
        "أكمل الكثافات والانتفاخ ونسب الاستخدام",
        "Complete density, swell and reuse",
      );
      if (volume.isZero()) continue;
      const id = (use === "reuse" ? l.r.reuseTarget : l.r.dumpTarget).trim();
      check(
        targets.has(id),
        "حدّد وجهة كل كمية منقولة",
        "Assign each transported quantity a destination",
      );
      const group = l.r.group.trim() || l.key;
      const key = JSON.stringify([use, id, !!l.r.group.trim(), group]);
      const current = groups.get(key) ?? {
        id,
        group,
        use,
        volume: zero,
        mass: zero,
      };
      current.volume = current.volume.add(volume);
      current.mass = current.mass.add(mass);
      groups.set(key, current);
    }
  const loads = [...groups.values()].map((g) => ({
    ...g,
    ...soilTrips(g.volume, g.mass, targets.get(g.id)!),
  }));
  return {
    loads,
    trips: sum(loads.map((l) => l.trips)),
    km: sum(loads.map((l) => l.km)),
  };
}

// A later transfer must not re-bill a solid already booked as bulk excavation.
export function checkBulkOverlap(
  saved: Cell[],
  kind: string,
  forms: Footing[],
) {
  if (!saved.length) return;
  const group = [{ forms, mapped: true }];
  const current =
    kind === "raft"
      ? raftExcavation(forms, true, [], [], [], { exclusions: "", prior: [] })
          .netCells
      : kind === "isolated"
        ? priorCells(group, [], [0, 0, 0])
        : priorCells([], group, [0, 0, 0]);
  for (const cell of current)
    for (const other of saved) {
      if (!adjacent(cell, other)) continue;
      check(
        volume(cell) -
          subtract(cell, other).reduce((s, c) => s + volume(c), 0) <
          1e-8,
        "يتداخل الحفر مع حجم منقول ضمن الحفر العام",
        "Excavation overlaps previously billed bulk work",
      );
    }
}
