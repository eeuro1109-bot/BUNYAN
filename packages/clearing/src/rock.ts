import { D, fmt, num, sum, requireValue as check, type Num } from "./common.ts";
import {
  balance,
  bulkExcavation,
  materialTotals,
  type BulkInput,
  type BulkPrior,
} from "./bulk.ts";
import { stratum, geology, type Footing } from "./footing.ts";
import { rockMesh } from "./raft.ts";
import {
  cut,
  volume,
  adjacent,
  subtract,
  type Cell,
  type Face,
} from "./solids.ts";

export const rockLayer = () => ({
  ...stratum(),
  kind: "rock",
  geology: geology(),
});
export const equipment = () => ({
  basis: "bank",
  rate: "",
  efficiency: "",
  shift: "",
  source: "",
});
export function duration(
  e: ReturnType<typeof equipment>,
  bank: Num,
  loose: Num | null,
) {
  const v = e.basis === "bank" ? bank : loose;
  const eta = num(e.efficiency),
    shift = num(e.shift);
  check(
    v && eta.lte(1) && shift.lte(24),
    "تحقق من الحالة الحجمية والكفاءة وساعات العمل",
    "Check volume basis, efficiency and working hours",
  );
  const rate = num(e.rate).mul(eta),
    hours = v.div(rate);
  return { v, rate, hours, days: hours.div(shift) };
}
type RockInput = BulkInput & {
  compare: boolean;
  surveyed: Footing[];
  soilOnly: boolean;
};
const total = (cells: Cell[]) => sum(cells.map((c) => new D(volume(c))));
const level = (z: number): Face => ({
  normal: [0, 0, 1],
  points: [[0, 0, z]],
  kind: "other",
});
function difference(a: Cell[], b: Cell[]) {
  return a.flatMap((c) => {
    let pieces = [c];
    for (const mask of b) {
      if (!pieces.length) break;
      if (adjacent(c, mask)) pieces = pieces.flatMap((p) => subtract(p, mask));
    }
    return pieces;
  });
}
function clipRock(cells: Cell[], planes: Face[][]) {
  const out: Cell[] = [];
  for (const c of cells)
    for (const mask of planes) {
      if (mask.length > 2 && !adjacent(c, mask)) continue;
      let piece = c;
      for (const face of mask) {
        piece = cut(piece, face)[0];
        if (!piece.length) break;
      }
      if (volume(piece) > 1e-10) out.push(piece);
    }
  return out;
}
function validateLayers(layers: Footing["layers"]) {
  for (const r of layers) {
    const g = r.geology!;
    if (g.ucs) num(g.ucs);
    for (const q of [g.rqd, g.rmr])
      if (q)
        check(
          num(q, true).lte(100),
          "RQD وRMR من 0 إلى 100",
          "RQD and RMR range from 0 to 100",
        );
  }
}
export function rockExcavation(s: RockInput, prior: BulkPrior) {
  const first = s.forms[0]!,
    layers = first.layers;
  validateLayers(layers);
  const trace: string[] = [];
  const spatial = s.mode === "spatial";
  const model = (forms: Footing[]) => {
    const locate =
      s.compare ||
      layers.some((r) => ["grid", "tin"].includes(r.geology!.surface));
    check(
      forms.every(
        (f) =>
          (f.surface !== "constant" || f.ground.trim()) &&
          (!locate || f.outline === "polygon" || (f.cx.trim() && f.cy.trim())),
      ),
      "أدخل المناسيب ومراكز المستطيلات بمرجع مساحي موحد",
      "Enter elevations and rectangle centres in one survey datum",
    );
    const { data } = bulkExcavation(
      { ...s, forms: forms.map((f) => ({ ...f, layers: [stratum()] })) },
      prior,
    );
    if (!("netCells" in data)) throw Error("Spatial model");
    return data;
  };
  const data = spatial
    ? model(s.forms)
    : bulkExcavation(
        {
          ...s,
          forms: [
            { ...first, layers: s.soilOnly ? [...layers, stratum()] : layers },
          ],
        },
        prior,
      ).data;
  const actual = spatial && s.compare ? model(s.surveyed) : null;
  const cells: Cell[] = [],
    built: Cell[] = [];
  const bands = layers.map((r, i) => {
    const g = r.geology!,
      key = "R" + (i + 1);
    if (!("netCells" in data))
      return {
        key,
        r,
        bank: data.layers[i]!.bank,
        cells: [],
        actual: [],
        measured: null,
      };
    let masks: Cell[];
    if (g.surface === "grid" || g.surface === "tin") {
      const tiles: string[] = [];
      masks = rockMesh({ ...first, surface: g.surface, mesh: g.mesh }, tiles);
      tiles.forEach((line, j) =>
        trace.push(key + " · mesh " + (j + 1) + " · " + line.slice(5)),
      );
    } else {
      const top = num(g.top, true, true),
        base =
          g.surface === "depth"
            ? top.minus(num(r.thickness, true))
            : num(g.bottom, true, true);
      check(top.gte(base), "قاع الصخر أعلى من سطحه", "Rock base above top");
      masks = [
        [
          level(top.toNumber()),
          { ...level(base.toNumber()), normal: [0, 0, -1] },
        ],
      ];
      for (const z of data.zones) {
        const v = z.f;
        if (v.surface !== "constant") continue;
        const ground = num(v.ground, true, true),
          bottom = v.byLevel
            ? num(v.bottom, true, true)
            : ground.minus(num(v.depth));
        const upper = ground.minus(v.strip ? num(v.strip, true) : 0);
        const h = D.max(0, D.min(upper, top).minus(D.max(bottom, base)));
        if (
          v.shape === "vertical" &&
          data.zones.length === 1 &&
          data.deducted.isZero()
        ) {
          trace.push(
            key +
              " · V = " +
              fmt(z.baseArea) +
              " × " +
              fmt(h) +
              " = " +
              fmt(z.baseArea.mul(h)) +
              " m³",
          );
        }
        trace.push(
          key +
            " / " +
            v.id +
            " · H = max(0, min(" +
            fmt(upper) +
            ", " +
            fmt(top) +
            ") − max(" +
            fmt(bottom) +
            ", " +
            fmt(base) +
            ")) = " +
            fmt(h) +
            " m",
        );
      }
    }
    const intersect = (source: Cell[], priorCells: Cell[]) => {
      const parts = clipRock(source, masks);
      for (const part of parts) {
        for (const prev of priorCells)
          if (adjacent(prev, part))
            check(
              !clipRock([part], [prev]).length,
              "تداخل صخري داخل الحفر، صحح حدود الطبقات أو الخلايا",
              "Overlapping rock layers or mesh cells inside cut",
            );
        priorCells.push(part);
      }
      return parts;
    };
    const parts = intersect(data.netCells, cells),
      asBuilt = actual ? intersect(actual.netCells, built) : [];
    const bank = total(parts);
    trace.push(key + " · Σ V(cut ∩ rock) = " + fmt(bank) + " m³");
    return {
      key,
      r,
      cells: parts,
      bank,
      actual: asBuilt,
      measured: actual ? total(asBuilt) : null,
    };
  });
  const bank = sum(bands.map((b) => b.bank)),
    soil = s.soilOnly ? D.max(0, data.bank.minus(bank)) : null;
  if (soil)
    trace.push(
      "V soil = " +
        fmt(data.bank) +
        " − " +
        fmt(bank) +
        " = " +
        fmt(soil) +
        " m³",
    );
  const over = actual ? total(difference(built, cells)) : null,
    under = actual ? total(difference(cells, built)) : null;
  const measured = actual ? total(built) : null;
  if (measured && over && under)
    trace.push(
      "V actual = " +
        fmt(bank) +
        " − " +
        fmt(under) +
        " + " +
        fmt(over) +
        " = " +
        fmt(measured) +
        " m³",
    );
  return {
    data,
    ...materialTotals(bands.map(balance)),
    geo: { bands, bank, soil, over, under, measured, cells, trace },
  };
}
export type RockResult = ReturnType<typeof rockExcavation>["geo"];
