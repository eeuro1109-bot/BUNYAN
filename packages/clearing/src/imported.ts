import { D, num, sum, fmt, requireValue as check } from "./common.ts";
import { sections } from "./bulk.ts";
import { footing, stratum } from "./footing.ts";
import { fillZone, type FillMaterial } from "./backfill.ts";
import {
  floorGeometry,
  floorBalance,
  type FloorGeometry,
} from "./underfloor.ts";
import { soilTrips } from "./topsoil.ts";

export const delivery = () => ({
  ticket: "",
  date: "",
  received: "",
  accepted: "",
  rejected: "",
});
export const supplyInfo = () => ({
  source: "",
  soil: "",
  uscs: "",
  aashto: "",
  loss: "",
  basis: "",
  localApproval: "",
  rate: "",
  tickets: [] as ReturnType<typeof delivery>[],
});
export type SupplyInfo = ReturnType<typeof supplyInfo>;
export const importSection = () => ({
  id: "",
  material: "",
  method: "average",
  stations: "",
  confirmed: false,
});
export type ImportSection = ReturnType<typeof importSection>;
export const importScope = () => ({
  supply: "",
  haul: "",
  spread: "",
  water: "",
  compact: "",
});
const zero = new D(0);

function stationBlock(s: ImportSection) {
  check(
    s.id.trim() && s.material.trim() && s.confirmed,
    "حدد المنطقة والدفعة وأكد فصل المقاطع",
    "Identify zone and lot and confirm net sections",
  );
  // Integrate cut, gross fill and occupied area with identical station weights.
  const lines = s.stations
    .trim()
    .split(/\n+/)
    .map((line) => {
      const values = line.trim().split(/[\s,،]+/);
      check(
        values.length === 5,
        "أدخل المحطة والحفر والردم والمشغول وأقصى ارتفاع",
        "Enter station, cut, fill, occupied and maximum depth",
      );
      const gross = num(values[2]!, true),
        occupied = num(values[3]!, true),
        height = num(values[4]!, true);
      check(
        occupied.lte(gross) && height.isZero() === gross.isZero(),
        "راجع ارتفاع الردم والمشغول في كل مقطع",
        "Check height and occupancy at each station",
      );
      return { height, text: values.slice(0, 4).join(" ") };
    });
  const { layers, fill, stations, trace } = sections(
    { ...footing(s.id), layers: [stratum(), stratum()] },
    lines.map((l) => l.text).join("\n"),
    s.method === "prism",
    false,
  );
  const gross = layers[0]!.bank,
    occupied = layers[1]!.bank,
    h = lines.reduce((m, l) => D.max(m, l.height), zero);
  const row: FloorGeometry["rows"][number] = {
    z: { ...fillZone(), id: s.id.trim(), material: s.material.trim() },
    gross,
    occupied,
    net: gross.minus(occupied),
    low: zero,
    high: h,
    h,
    area: zero,
    direct: true,
    manual: [],
    original: [],
    cells: [],
    deductions: [],
  };
  return {
    row,
    cut: fill,
    stations: stations.map((v, i) => ({
      x: v.x,
      cut: v.fill,
      gross: v.cut[0]!,
      occupied: v.cut[1]!,
      height: lines[i]!.height,
    })),
    trace: trace.map((line) =>
      line
        .replace(/^Fill/, "Cut")
        .replace(/^V1/, "V fill")
        .replace(/^V2/, "V occupied"),
    ),
  };
}
export function importedGeometry(
  zones: Parameters<typeof floorGeometry>[0],
  elements: Parameters<typeof floorGeometry>[1],
  profiles: ImportSection[],
  saved: Parameters<typeof floorGeometry>[2] = [],
) {
  const ids = [...zones, ...profiles].map((z) => z.id.trim());
  check(
    ids.length && new Set(ids).size === ids.length,
    "أضف منطقة أو مقطعاً بمعرف فريد",
    "Add a uniquely identified zone or section",
  );
  const prepared = zones.map((z) =>
    z.byHeight && (z.shape === "direct" || z.surface === "constant")
      ? {
          ...z,
          existing: num(z.finished, true, true)
            .minus(num(z.heightInput, true))
            .toFixed(),
        }
      : z,
  );
  const base = prepared.length
    ? floorGeometry(prepared, elements, saved)
    : null;
  const blocks = profiles.map(stationBlock);
  const rows = [...(base?.rows ?? []), ...blocks.map((b) => b.row)];
  return {
    blocks,
    rows,
    floors: base?.floors ?? [],
    masks: base?.masks ?? [],
    cells: base?.cells ?? [],
    net: sum(rows.map((r) => r.net)),
    gross: sum(rows.map((r) => r.gross)),
    occupied: sum(rows.map((r) => r.occupied)),
    cut: sum(blocks.map((b) => b.cut)).add(base?.cut ?? zero),
  };
}
export type ImportedGeometry = ReturnType<typeof importedGeometry>;

export function receipts(materials: FillMaterial[], reserved: string[] = []) {
  const keys = new Set(reserved);
  return materials.flatMap((m) =>
    (m.supply?.tickets ?? []).map((t) => {
      const ticket = t.ticket.trim();
      check(
        ticket && t.date.trim() && !keys.has(ticket),
        "رقم وصل فريد وتاريخ مطلوبان",
        "Unique delivery ticket and date required",
      );
      keys.add(ticket);
      const received = num(t.received),
        accepted = num(t.accepted, true),
        rejected = num(t.rejected, true),
        pending = received.minus(accepted).minus(rejected);
      check(
        pending.gte(0),
        "المقبول والمرفوض يتجاوزان المورّد",
        "Accepted plus rejected exceeds received",
      );
      return {
        ticket,
        date: t.date,
        source: m.supply!.source,
        lot: m.id,
        received,
        accepted,
        rejected,
        pending,
      };
    }),
  );
}
export function importedBalance(g: FloorGeometry, materials: FillMaterial[]) {
  const lots = materials.map((m) => {
    const s = m.supply;
    if (m.aggregate)
      check(
        s?.source.trim() &&
          m.aggregate.use &&
          m.aggregate.kind &&
          m.aggregate.grade.trim() &&
          m.proctor &&
          m.max &&
          m.required,
        "أكمل الاستخدام والمادة والصنف والمصدر وبروكتور ونسبة الحدل",
        "Complete use, material, class, source, Proctor and RC",
      );
    else
      check(
        s?.source.trim() &&
          s.soil.trim() &&
          m.available.trim() &&
          m.proctor &&
          m.max &&
          m.required,
        "أكمل المصدر ونوع التربة وبروكتور والحدل والمتاح المحلي، أدخل صفرًا عند عدم توفره",
        "Complete source, soil type, Proctor, RC and available local mass. Enter zero if none",
      );
    if (m.compacted) num(m.compacted);
    return {
      ...m,
      field: m.field || m.compacted,
      state: m.field ? m.state : "dry",
      kind: m.aggregate?.kind ?? "import",
      available: m.aggregate ? "" : m.available,
      compacted: "",
      haul: "",
    };
  });
  return floorBalance(g, lots).map((r, i) => {
    const m = materials[i]!,
      s = m.supply!,
      target = r.target!,
      net = m.aggregate ? r.mass : r.imported!;
    const loss = num(s.loss, true).div(100);
    check(
      loss.lt(1),
      "الفاقد من صفر إلى أقل من 100%",
      "Loss must be in [0,100%)",
    );
    const supply = net.div(new D(1).minus(loss)),
      lost = supply.minus(net);
    const bank = m.aggregate && !m.bank ? null : supply.div(num(m.bank)),
      loose = supply.div(num(m.loose)),
      compacted = supply.div(target);
    const swell =
      bank && supply.gt(0) ? loose.div(bank).minus(1).mul(100) : null;
    const shrink =
      bank && supply.gt(0)
        ? new D(1).minus(compacted.div(bank)).mul(100)
        : null;
    const wet = m.haul
      ? supply.mul(num(m.haulMoisture, true).div(100).add(1)).div(1000)
      : null;
    const trips = wet ? soilTrips(loose, wet, m.truck) : null;
    const hours = s.rate ? r.v.div(num(s.rate)) : null;
    const trace = r.trace.filter(
      (l) => !l.startsWith("V loose") && !l.startsWith("M reusable"),
    );
    const factor = target.div(num(m.loose));
    trace.push(
      m.aggregate
        ? "K = " + fmt(target) + " / " + m.loose + " = " + fmt(factor)
        : "M imported = max(0, " +
            fmt(r.mass) +
            " − " +
            m.available +
            ") = " +
            fmt(net) +
            " kg",
      "M supply = " +
        fmt(net) +
        " / (1 − " +
        s.loss +
        "/100) = " +
        fmt(supply) +
        " kg · ΔM = " +
        fmt(lost) +
        " kg",
      (bank
        ? "V bank = " +
          fmt(supply) +
          " / " +
          m.bank +
          " = " +
          fmt(bank) +
          " m³ · "
        : "") +
        "V loose = " +
        fmt(supply) +
        " / " +
        m.loose +
        " = " +
        fmt(loose) +
        " m³",
    );
    if (!m.aggregate && swell && shrink && bank)
      trace.push(
        "S = (" +
          fmt(loose) +
          " / " +
          fmt(bank) +
          " − 1) × 100 = " +
          fmt(swell) +
          "% · Shrink = (1 − (" +
          fmt(supply) +
          " / " +
          fmt(target) +
          ") / " +
          fmt(bank) +
          ") × 100 = " +
          fmt(shrink) +
          "%",
      );
    if (wet && trips)
      trace.push(
        "M wet = " +
          fmt(supply) +
          " × (1 + " +
          m.haulMoisture +
          "/100) / 1000 = " +
          fmt(wet) +
          " t · N = " +
          trips.trace +
          " · D = " +
          fmt(trips.trips) +
          " × " +
          m.truck.distance +
          " = " +
          fmt(trips.km) +
          " km",
      );
    if (hours)
      trace.push(
        "T = " + fmt(r.v) + " / " + s.rate + " = " + fmt(hours) + " h",
      );
    return {
      ...r,
      m,
      trace,
      bank,
      loose,
      supply,
      factor,
      lost,
      compacted,
      swell,
      shrink,
      wet,
      trips,
      hours,
      placed: net.div(target),
    };
  });
}
export type ImportedLot = ReturnType<typeof importedBalance>[number];
