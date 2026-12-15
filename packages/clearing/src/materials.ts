import {
  D,
  num,
  metres,
  pi,
  fmt,
  sum,
  unique,
  requireValue as check,
  type Row,
  type Num,
} from "./common.ts";

export function waste(r: Row) {
  if (r.form === "manual") return measured(r, num(r.a), r.a, null);
  const a = num(r.a),
    h = r.form === "layer" ? metres(r.b, r.thickness) : num(r.b);
  let volume: Num, formula: string;
  switch (r.form) {
    case "layer":
    case "prism":
      volume = a.mul(h);
      formula = `${a} × ${h}`;
      break;
    case "cone":
      volume = pi.mul(a.pow(2)).mul(h).div(3);
      formula = `π × ${a}² × ${h} / 3`;
      break;
    case "frustum": {
      const b = num(r.c);
      check(
        b.lte(a),
        "نصف القطر العلوي أكبر من السفلي",
        "Upper radius exceeds lower radius",
      );
      volume = pi
        .mul(h)
        .mul(a.pow(2).add(a.mul(b)).add(b.pow(2)))
        .div(3);
      formula = `π × ${h} × (${a}² + ${a} × ${b} + ${b}²) / 3`;
      break;
    }
    default:
      throw new Error("Invalid form");
  }
  return measured(r, volume, formula, r.form === "layer" ? a : null);
}
function measured(r: Row, volume: Num, formula: string, area: Num | null) {
  check(
    r.state === "loose" || r.state === "original",
    "حدد حالة المخلفات",
    "Select material state",
  );
  const factor =
    r.state === "loose"
      ? new D(1)
      : r.swell
        ? num(r.swell, true).div(100).add(1)
        : null;
  if (r.state === "original" && factor)
    check(r.swellSource.trim(), "أدخل مصدر نسبة التفكيك", "Enter swell source");
  const loose = factor ? volume.mul(factor) : null;
  if (r.density)
    check(
      r.source.trim(),
      "أدخل مصدر الكثافة الحجمية",
      "Enter bulk density source",
    );
  const kg = r.density ? volume.mul(num(r.density)) : null;
  const trace = [`V = ${formula} = ${fmt(volume)} m³`];
  if (kg)
    trace.push(
      `M = ${fmt(volume)} × ${r.density} = ${fmt(kg)} kg = ${fmt(kg.div(1000))} t`,
    );
  if (loose && factor && r.state === "original")
    trace.push(
      `K = 1 + ${r.swell}/100 = ${factor}; Vₗ = ${fmt(volume)} × ${factor} = ${fmt(loose)} m³`,
    );
  return { row: r, volume, loose, kg, trace, area };
}
export function materials(rows: Row[]) {
  unique(rows);
  const ordinary = rows.filter((r) => r.kind !== "hazard");
  const parts = ordinary.map(waste);
  const layers = parts.filter((p) => p.area);
  const area = sum(layers.map((p) => p.area!));
  const layerVolume = sum(layers.map((p) => p.volume));
  const total = (field: "kg" | "loose") =>
    parts.length && parts.every((p) => p[field])
      ? sum(parts.map((p) => p[field]!))
      : null;
  return {
    parts,
    area,
    layerVolume,
    average: area.gt(0) ? layerVolume.div(area) : null,
    volume: sum(parts.map((p) => p.volume)),
    kg: total("kg"),
    loose: total("loose"),
    hazards: rows.filter((r) => r.kind === "hazard"),
  };
}
export const truckDefaults = {
  capacity: "",
  payload: "",
  eta: "",
  out: "",
  back: "",
  source: "",
  status: "estimate",
};
export function haul(
  data: ReturnType<typeof materials>,
  truck: typeof truckDefaults,
) {
  const capacity = num(truck.capacity),
    eta = num(truck.eta),
    payload = num(truck.payload);
  const out = num(truck.out, true),
    back = num(truck.back, true);
  check(eta.lte(1), "معامل الاستغلال أكبر من 1", "Utilization exceeds one");
  const effective = capacity.mul(eta);
  check(
    data.parts.length && data.loose && data.kg,
    "يلزم حجم مفكك وكثافة لكل تجمع عادي",
    "Loose volume and density required for each ordinary load",
  );
  const groups = new Map<string, typeof data.parts>();
  for (const part of data.parts) {
    const id = part.row.group.trim()
      ? "group:" + part.row.group.trim()
      : "load:" + part.row.id;
    groups.set(id, [...(groups.get(id) ?? []), part]);
  }
  const loads = [...groups.values()].map((group) => {
    const volume = sum(group.map((p) => p.loose!)),
      tons = sum(group.map((p) => p.kg!)).div(1000);
    const nv = volume.div(effective).ceil(),
      nw = tons.div(payload).ceil(),
      n = D.max(nv, nw);
    return {
      ids: group.map((p) => p.row.id),
      nv,
      nw,
      n,
      trace: `max(⌈${fmt(volume)}/${fmt(effective)}⌉, ⌈${fmt(tons)}/${payload}⌉) = max(${nv}, ${nw}) = ${n}`,
    };
  });
  const trips = sum(loads.map((g) => g.n));
  return {
    loads,
    effective,
    trips,
    loaded: trips.mul(out),
    round: trips.mul(out.add(back)),
  };
}
export function trees(rows: Row[], road = false) {
  unique(rows);
  check(
    new Set(rows.map((r) => r.number.trim())).size === rows.length,
    "رقم شجرة مكرر",
    "Duplicate tree number",
  );
  const entries = rows.map((r) => {
    check(
      r.number.trim() && r.species.trim() && r.reference.trim(),
      "أكمل رقم الشجرة والنوع والمرجع",
      "Enter number, species and reference",
    );
    check(
      ["keep", "cut", "remove", "move"].includes(r.action),
      "إجراء غير صالح",
      "Invalid action",
    );
    const count = num(r.count);
    check(count.isInteger(), "أدخل عدداً صحيحاً", "Enter an integer");
    num(r.b, true);
    check(
      ["diameter", "circumference"].includes(r.size),
      "طريقة قياس غير صالحة",
      "Invalid size method",
    );
    const diameter = r.size === "diameter" ? num(r.a) : num(r.a).div(pi);
    let classification = "";
    if (road && r.clause) {
      check(
        /^R2-0[1-5]$/.test(r.clause) && r.classification.trim() && r.confirmed,
        "أكمل التصنيف وأكد مطابقته للسند الفني",
        "Provide a class and confirm against the technical source",
      );
      const min = r.minDiameter ? num(r.minDiameter, true) : null,
        max = r.maxDiameter ? num(r.maxDiameter) : null;
      check(
        (!min || diameter.gte(min)) && (!max || diameter.lte(max)),
        "القطر لا يطابق حدود التصنيف المدخلة",
        "Diameter outside supplied class limits",
      );
      classification = r.clause + " · " + r.classification;
    }
    return { id: r.id, count, diameter, action: r.action, classification };
  });
  return {
    entries,
    total: sum(entries.filter((e) => e.action !== "keep").map((e) => e.count)),
  };
}
