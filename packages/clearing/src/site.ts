import clip, { type Pair, type MultiPolygon } from "polygon-clipping";
import {
  D,
  num,
  sum,
  fmt,
  row,
  requireValue as check,
  type Num,
} from "./common.ts";
import { area, clippedArea } from "./geometry.ts";
import { footing, stratum } from "./footing.ts";
import { raftExcavation } from "./raft.ts";
import { sections, type BulkPrior } from "./bulk.ts";
import { remove } from "./backfill.ts";
import { volume, type Cell } from "./solids.ts";
import { soilTrips, soilTruck } from "./topsoil.ts";

const zero = new D(0),
  signed = (s: string) => num(s, true, true);
export const gradeLayer = () => ({ code: "", thickness: "" });
export const gradeZone = () => ({
  id: "",
  station: "",
  mode: "plane",
  outline: "box",
  x: "",
  y: "",
  length: "",
  width: "",
  boundary: "",
  exclude: "",
  existing: "",
  design: "",
  slopeX: "",
  slopeY: "",
  points: "",
  tiles: "",
  breaks: "",
  profiles: "",
  layers: [gradeLayer()],
  fill: "",
});
export const gradeMaterial = () => ({
  code: "",
  kind: "",
  bank: "",
  loose: "",
  compacted: "",
  swell: "",
  shrink: "",
  reuse: "",
  loss: "",
  approval: "",
  source: "",
});
export const haulLeg = () => ({
  from: "",
  to: "",
  code: "",
  mass: "",
  moisture: "",
  ...soilTruck(),
});
export type GradeZone = ReturnType<typeof gradeZone>;
export type GradeMaterial = ReturnType<typeof gradeMaterial>;
const lines = (text: string) =>
  text
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim());
const split = (s: string) => s.trim().split(/[\s,،;]+/);
const key = (id: string) =>
  check(
    /^[^\s,،;|]+$/u.test(id),
    "أدخل رمزاً بلا فواصل أو مسافات",
    "Enter an ID without spaces or separators",
  );
export function surveyCSV(text: string) {
  const rows = lines(text.replace(/^\uFEFF/, ""));
  check(
    rows.length > 0 && rows.length <= 1501,
    "أدخل حتى 1500 نقطة",
    "Enter up to 1500 points",
  );
  const ids = new Set<string>(),
    coords = new Set<string>();
  if (/^(id|point|رمز)[,;\s]/i.test(rows[0]!)) rows.shift();
  check(
    rows.length && rows.length <= 1500,
    "ملف النقاط فارغ أو كبير",
    "Empty or oversized survey",
  );
  return rows.map((r) => {
    const v =
      r.includes(",") || r.includes(";")
        ? r.split(/[,;]/).map((s) => s.trim().replace(/^"(.*)"$/, "$1"))
        : split(r);
    check(
      v.length === 4 || v.length === 5,
      "أدخل ID X Y المنسوب الطبيعي ثم التصميمي اختيارياً",
      "Use ID X Y existing and optional design",
    );
    const id = v[0]!;
    key(id);
    const x = signed(v[1]!),
      y = signed(v[2]!),
      xy = x + "," + y;
    check(
      !ids.has(id) && !coords.has(xy),
      "نقطة أو إحداثي مكرر",
      "Duplicate point ID or coordinate",
    );
    ids.add(id);
    coords.add(xy);
    return {
      id,
      x,
      y,
      existing: signed(v[3]!),
      design: v[4] ? signed(v[4]) : null,
    };
  });
}
function ring(text: string) {
  return area({
    ...row("boundary"),
    shape: "polygon",
    points: text,
    confirmed: true,
  }).ring!;
}
const close = (r: Pair[]): MultiPolygon => [[[...r, r[0]!]]];
function boundary(z: GradeZone) {
  if (z.outline === "polygon") return ring(z.boundary);
  const x = signed(z.x),
    y = signed(z.y),
    a = x.add(num(z.length)),
    b = y.add(num(z.width));
  return ring(
    [
      [x, y],
      [a, y],
      [a, b],
      [x, b],
    ]
      .map((p) => p.map((v) => v!.toFixed()).join(" "))
      .join(";"),
  );
}
type Point = { id: string; x: Num; y: Num; existing: Num; design: Num };
const pair = (p: Point): Pair => [p.x.toNumber(), p.y.toNumber()];
function terrain(z: GradeZone, base: Pair[]) {
  const xs = base.map((p) => p[0]),
    ys = base.map((p) => p[1]);
  const a = Math.min(...xs),
    b = Math.max(...xs),
    c = Math.min(...ys),
    d = Math.max(...ys);
  const plane = z.mode === "plane";
  const raw = plane
    ? [
        [a, c],
        [b, c],
        [b, d],
        [a, d],
      ].map(([x, y], i) => ({
        id: String(i + 1),
        x: new D(x!),
        y: new D(y!),
        existing: signed(z.existing),
        design: null,
      }))
    : surveyCSV(z.points);
  const sx = z.slopeX ? signed(z.slopeX) : zero,
    sy = z.slopeY ? signed(z.slopeY) : zero;
  const points: Point[] = raw.map((p) => ({
    ...p,
    design:
      p.design ??
      signed(z.design).add(
        p.x
          .minus(base[0]![0])
          .mul(sx)
          .add(p.y.minus(base[0]![1]).mul(sy))
          .div(100),
      ),
  }));
  const byId = new Map(points.map((p) => [p.id, p]));
  let tiles: Point[][] = [];
  if (plane) tiles = [points];
  else if (z.mode === "grid" && !z.tiles.trim()) {
    const sorted = (v: number[]) => [...new Set(v)].sort((x, y) => x - y);
    const xx = sorted(points.map((p) => +p.x)),
      yy = sorted(points.map((p) => +p.y));
    check(
      xx.length * yy.length === points.length && xx.length > 1 && yy.length > 1,
      "شبكة ناقصة. أدخل خلايا صريحة أو مثلثات",
      "Incomplete grid. Supply explicit cells or triangles",
    );
    const nodes = new Map(points.map((p) => [+p.x + "," + +p.y, p]));
    for (let i = 1; i < xx.length; i++)
      for (let j = 1; j < yy.length; j++) {
        const get = (u: number, v: number) => nodes.get(xx[u] + "," + yy[v])!;
        tiles.push([
          get(i - 1, j - 1),
          get(i, j - 1),
          get(i, j),
          get(i - 1, j),
        ]);
      }
  } else
    tiles = lines(z.tiles).map((line) =>
      split(line).map((id) => {
        const node = byId.get(id);
        check(node, "معرّف رأس غير موجود", "Unknown vertex ID");
        return node;
      }),
    );
  check(
    tiles.length && tiles.length <= 300,
    "أدخل من 1 إلى 300 خلية أو مثلثاً",
    "Provide 1–300 cells or triangles",
  );
  const edges = new Set<string>(),
    used = new Set<string>();
  const edge = (a: string, b: string) => [a, b].sort().join("|");
  for (const tile of tiles) {
    check(
      tile.length === (z.mode === "tin" ? 3 : 4) &&
        new Set(tile).size === tile.length,
      "عدد الرؤوس أو ترتيبها غير صالح",
      "Invalid cell vertex count or order",
    );
    tile.forEach((p, i) => {
      used.add(p.id);
      edges.add(edge(p.id, tile[(i + 1) % tile.length]!.id));
    });
  }
  check(
    used.size === points.length,
    "نقاط غير مرتبطة بخلايا",
    "Unused survey points",
  );
  // A point on an unsplit edge creates a discontinuity between adjacent tiles.
  const checked = new Set<string>();
  for (const tile of tiles)
    tile.forEach((p, i) => {
      const q = tile[(i + 1) % tile.length]!,
        tag = edge(p.id, q.id);
      if (checked.has(tag)) return;
      checked.add(tag);
      const [x, y] = pair(p),
        u = +q.x - x,
        v = +q.y - y;
      for (const a of points) {
        if (a === p || a === q) continue;
        const dx = +a.x - x,
          dy = +a.y - y,
          dot = dx * u + dy * v;
        check(
          dot <= 0 ||
            dot >= u * u + v * v ||
            Math.abs(u * dy - v * dx) > 1e-9 * Math.hypot(u, v),
          "قسّم الضلع عند النقطة " + a.id + " لضمان اتصال الخلايا",
          "Split the edge at " + a.id + " for a conforming mesh",
        );
      }
    });
  const breaks = plane
    ? []
    : lines(z.breaks).map((l) => {
        const ids = split(l);
        check(
          ids.length >= 2 &&
            ids.slice(1).every((id, i) => edges.has(edge(ids[i]!, id))),
          "طابق كل جزء من خط الكسر مع ضلع خلية دون عبوره",
          "Every breakline segment must follow a mesh edge",
        );
        return ids.map((id) => pair(byId.get(id)!));
      });
  const triangles = tiles.flatMap((tile) => {
    if (tile.length === 3) return [tile];
    const mean = (k: "x" | "y" | "existing" | "design") =>
      sum(tile.map((p) => p[k])).div(4);
    const centre = {
      id: "",
      x: mean("x"),
      y: mean("y"),
      existing: mean("existing"),
      design: mean("design"),
    };
    return tile.map((p, i) => [p, tile[(i + 1) % 4]!, centre]);
  });
  const slopes = points.slice(1).map((p) => {
    const a = points[0]!,
      distance = p.x.minus(a.x).pow(2).add(p.y.minus(a.y).pow(2)).sqrt(),
      rise = p.design.minus(a.design);
    return {
      id: a.id + " → " + p.id,
      rise,
      distance,
      slope: rise.div(distance).mul(100),
    };
  });
  const mesh = tiles
    .map((tile) =>
      tile
        .map((p) =>
          [p.x, p.y, p.existing, p.design].map((v) => v.toFixed()).join(" "),
        )
        .join(";"),
    )
    .join("\n");
  return { points, triangles, mesh, breaks, slopes };
}
type Bucket = {
  id: string;
  station: Num;
  cut: { code: string; v: Num }[];
  fill: Num;
  material: string;
};
function crossSections(z: GradeZone) {
  const f = { ...footing(z.id), layers: z.layers.map(() => stratum()) };
  const text = lines(z.profiles),
    mid = z.mode === "prism",
    step = mid ? 2 : 1;
  const data = sections(f, z.profiles, mid, false);
  const buckets: Bucket[] = [
    {
      id: z.id,
      station: data.stations[0]!.x,
      cut: [],
      fill: zero,
      material: z.fill,
    },
  ];
  for (let i = 0; i + step < text.length; i += step) {
    const q = sections(f, text.slice(i, i + step + 1).join("\n"), mid, false);
    buckets.push({
      id: z.id,
      station: q.stations.at(-1)!.x,
      cut: q.layers.map((l, j) => ({ code: z.layers[j]!.code, v: l.bank })),
      fill: q.fill,
      material: z.fill,
    });
  }
  return { data, buckets };
}
export function siteSurvey(
  zones: GradeZone[],
  prior: BulkPrior,
  priorFill: Cell[],
  confirmed: boolean,
) {
  check(
    zones.length && new Set(zones.map((z) => z.id)).size === zones.length,
    "معرفات مناطق مكررة",
    "Duplicate zone IDs",
  );
  check(
    confirmed ||
      (!prior.unmapped &&
        zones.every((z) => z.mode !== "average" && z.mode !== "prism")),
    "أكد فصل المقاطع والأعمال غير الموقعة",
    "Confirm separation of sections and unlocated work",
  );
  const plans: MultiPolygon[] = [],
    buckets: Bucket[] = [];
  const cuts: Cell[] = [],
    fills: Cell[] = [];
  const boundaries = new Map<string, [Num, Num]>();
  const results = zones.map((z) => {
    key(z.id);
    check(
      !["IMPORT", "SURPLUS", "WASTE"].includes(z.id),
      "رمز منطقة محجوز",
      "Reserved zone ID",
    );
    if (z.mode === "average" || z.mode === "prism") {
      const q = crossSections(z);
      buckets.push(...q.buckets);
      return {
        id: z.id,
        cut: q.data.bank,
        fill: q.data.fill,
        area: null,
        trace: q.data.trace,
        sections: q.data.stations,
        map: null,
      };
    }
    const base = boundary(z);
    let plan = close(base);
    for (const l of lines(z.exclude))
      plan = clip.difference(plan, close(ring(l)));
    check(
      clippedArea(plan).gt(0) &&
        plans.every((p) => !clip.intersection(p, plan).length),
      "المناطق تتداخل أو مستثناة بالكامل",
      "Zones overlap or are fully excluded",
    );
    plans.push(plan);
    const surface = terrain(z, base);
    for (const p of surface.points) {
      const xy = p.x + "," + p.y,
        old = boundaries.get(xy);
      check(
        !old || (old[0].eq(p.existing) && old[1].eq(p.design)),
        "مناسيب متعارضة لنقطة مشتركة",
        "Inconsistent elevations at shared point",
      );
      boundaries.set(xy, [p.existing, p.design]);
    }
    const form = {
      ...footing(z.id),
      raftType: "bulk",
      outline: "polygon",
      boundary: base.map((p) => p.join(" ")).join(";"),
      projected: true,
      surface: z.mode === "tin" ? "tin" : "grid",
      mesh: surface.mesh,
      layers: z.layers.map((l) => ({
        ...stratum(),
        name: l.code,
        thickness: l.thickness,
      })),
    };
    const data = raftExcavation(
      [form],
      confirmed,
      prior.pits,
      prior.strips,
      prior.rafts,
      { prior: prior.cells, exclusions: z.exclude },
    );
    const fillCells = priorFill.reduce(
      (parts, mask) => remove(parts, mask),
      data.fillCells,
    );
    const fill = sum(fillCells.map((c) => new D(volume(c))));
    cuts.push(...data.netCells);
    fills.push(...fillCells);
    buckets.push({
      id: z.id,
      station: signed(z.station),
      cut: data.layers.map((l) => ({ code: l.r.name, v: l.bank })),
      material: z.fill,
      fill,
    });
    const trace = [
      "V cut = " +
        fmt(data.raw) +
        " − " +
        fmt(data.deducted) +
        " = " +
        fmt(data.bank) +
        " m³",
      "V fill = " +
        fmt(data.fill) +
        " − " +
        fmt(data.fill.minus(fill)) +
        " = " +
        fmt(fill) +
        " m³",
    ];
    return {
      id: z.id,
      cut: data.bank,
      fill,
      area: clippedArea(plan),
      trace,
      sections: null,
      map: { ...surface, plan, data: { ...data, fillCells, fill } },
    };
  });
  buckets.sort((a, b) => a.station.cmp(b.station));
  return {
    results,
    buckets,
    cuts,
    fills,
    cut: sum(results.map((r) => r.cut)),
    fill: sum(results.map((r) => r.fill)),
    area: results.every((r) => r.area)
      ? sum(results.map((r) => r.area!))
      : null,
  };
}
export type SiteSurvey = ReturnType<typeof siteSurvey>;
export function siteBalance(g: SiteSurvey, materials: GradeMaterial[]) {
  const codes = materials.map((m) => m.code);
  check(
    new Set(codes).size === codes.length,
    "رمز مادة متكرر",
    "Duplicate material ID",
  );
  for (const b of g.buckets)
    check(
      (!b.fill.gt(0) || codes.includes(b.material)) &&
        b.cut.every((c) => !c.v.gt(0) || codes.includes(c.code)),
      "اربط كل قطع وردم برمز مادة",
      "Assign every cut and fill a material ID",
    );
  return materials.map((m) => {
    key(m.code);
    const rows = g.buckets.map((b) => ({
      station: b.station,
      id: b.id,
      cut: sum(b.cut.filter((c) => c.code === m.code).map((c) => c.v)),
      fill: b.material === m.code ? b.fill : zero,
    }));
    const cut = sum(rows.map((r) => r.cut)),
      fill = sum(rows.map((r) => r.fill));
    const reject = m.kind === "reject" || m.kind === "topsoil";
    check(
      m.kind && (!reject || fill.isZero()),
      "لا تستخدم التربة السطحية أو غير الصالحة للردم",
      "Do not allocate topsoil or unsuitable material to fill",
    );
    const bank = cut.gt(0) ? num(m.bank) : null;
    const swell = bank ? num(m.swell, true).div(100) : zero;
    const shrink =
      !reject && bank && m.shrink ? signed(m.shrink).div(100) : null;
    check(
      !shrink || shrink.lt(1),
      "الانكماش أقل من 100%",
      "Shrinkage must be below 100%",
    );
    check(
      !shrink || !m.compacted,
      "استخدم الكثافة المحدولة أو اشتقها من الانكماش، لا تُدخل الاثنين",
      "Use compacted density or derive it from shrinkage, not both",
    );
    const compacted = reject
      ? null
      : m.compacted
        ? num(m.compacted)
        : shrink
          ? bank!.div(new D(1).minus(shrink))
          : null;
    const reuse = bank && !reject ? num(m.reuse, true).div(100) : zero;
    if (m.loose) num(m.loose);
    check(
      reuse.lte(1) && (!reuse.gt(0) || m.approval.trim()),
      "تحقق من نسبة الصلاحية وسند الفحص والاعتماد",
      "Check reuse percentage and testing approval",
    );
    check(
      compacted || (fill.isZero() && reuse.isZero()),
      "أدخل الكثافة المحدولة أو الانكماش لنفس الكتلة",
      "Provide compacted density or same-mass shrinkage",
    );
    const loss = reuse.gt(0) ? num(m.loss, true).div(100) : zero;
    check(loss.lte(1), "الفاقد لا يتجاوز 100%", "Loss exceeds 100%");
    let balance = zero;
    const flow = rows.map((r) => {
      const mass = r.cut.mul(bank ?? zero),
        reusable = mass.mul(reuse),
        available = reusable.mul(new D(1).minus(loss)),
        required = r.fill.mul(compacted ?? zero);
      balance = balance.add(available).minus(required);
      return { ...r, mass, reusable, available, required, balance };
    });
    const mass = sum(flow.map((r) => r.mass)),
      reusable = sum(flow.map((r) => r.reusable)),
      available = sum(flow.map((r) => r.available)),
      required = sum(flow.map((r) => r.required));
    const loose = cut.mul(swell.add(1)),
      capacity = compacted ? available.div(compacted) : null;
    const imported = D.max(0, balance.negated()),
      surplus = D.max(0, balance);
    const trace = [
      "V loose = " +
        fmt(cut) +
        " × (1 + " +
        fmt(swell) +
        " ) = " +
        fmt(loose) +
        " m³",
      "M cut = " + fmt(cut) + " × " + (bank ?? "—") + " = " + fmt(mass) + " kg",
      "M available = " +
        fmt(mass) +
        " × " +
        fmt(reuse) +
        " × (1 − " +
        fmt(loss) +
        ") = " +
        fmt(available) +
        " kg",
      "M fill = " +
        fmt(fill) +
        " × " +
        (compacted ?? "—") +
        " = " +
        fmt(required) +
        " kg",
      "B = " +
        fmt(available) +
        " − " +
        fmt(required) +
        " = " +
        fmt(balance) +
        " kg",
    ];
    if (shrink && bank && compacted)
      trace.push(
        "ρ compacted = " +
          fmt(bank) +
          " / (1 − " +
          fmt(shrink) +
          ") = " +
          fmt(compacted),
      );
    if (capacity)
      trace.push(
        "V available = " +
          fmt(available) +
          " / " +
          fmt(compacted!) +
          " = " +
          fmt(capacity) +
          " m³",
      );
    return {
      m,
      flow,
      cut,
      fill,
      mass,
      loose,
      reusable,
      available,
      required,
      capacity,
      imported,
      surplus,
      trace,
    };
  });
}
export function siteHaul(
  groups: ReturnType<typeof siteBalance>,
  legs: ReturnType<typeof haulLeg>[],
) {
  const remaining = new Map<string, Num>();
  function stock(
    group: (typeof groups)[number],
    id: string,
    k: "available" | "required",
  ) {
    const tag = [group.m.code, id, k].join("|");
    return {
      tag,
      amount:
        remaining.get(tag) ??
        (id === "IMPORT"
          ? group.imported
          : id === "SURPLUS"
            ? group.surplus
            : sum(group.flow.filter((b) => b.id === id).map((b) => b[k]))),
    };
  }
  return legs.map((l) => {
    const group = groups.find((g) => g.m.code === l.code);
    check(
      group && l.from && l.to,
      "حدد مساراً ومادة",
      "Specify route and material",
    );
    const valid = (id: string) => group.flow.some((b) => b.id === id);
    check(
      (valid(l.from) || l.from === "IMPORT") &&
        (valid(l.to) || l.to === "SURPLUS" || l.to === "WASTE") &&
        (l.from !== "IMPORT" || valid(l.to)),
      "مسار نقل غير صالح",
      "Invalid haul route",
    );
    const tag = group.m.code + "|" + l.from + "|waste";
    const waste =
      remaining.get(tag) ??
      sum(
        group.flow
          .filter((b) => b.id === l.from)
          .map((b) => b.mass.minus(b.reusable)),
      );
    const a =
        l.to === "WASTE"
          ? { tag, amount: waste }
          : stock(group, l.from, "available"),
      b =
        l.to === "WASTE"
          ? { tag, amount: waste }
          : stock(group, l.to, "required");
    const mass = l.mass ? num(l.mass) : D.min(a.amount, b.amount);
    check(
      mass.gt(0) && mass.lte(a.amount) && mass.lte(b.amount),
      "النقل يتجاوز المتاح أو المطلوب للمادة أو لا توجد كمية",
      "Transfer exceeds available or required stock, or is empty",
    );
    remaining.set(a.tag, a.amount.minus(mass));
    remaining.set(b.tag, b.amount.minus(mass));
    const volume = mass.div(num(group.m.loose)),
      wet = mass.mul(num(l.moisture, true).div(100).add(1)).div(1000);
    const trips = soilTrips(volume, wet, l);
    return {
      l,
      mass,
      volume,
      wet,
      ...trips,
      work: wet.mul(num(l.distance, true)),
    };
  });
}

export const siteEquipment = () => ({
  name: "",
  basis: "cut",
  rate: "",
  efficiency: "",
  count: "",
});
export function gradeTime(
  g: SiteSurvey,
  rows: ReturnType<typeof siteEquipment>[],
) {
  return rows.map((r) => {
    const count = num(r.count),
      eta = num(r.efficiency);
    check(
      r.name.trim() && count.isInteger() && eta.lte(1),
      "أكمل اسم المعدة وعددها الصحيح وكفاءتها",
      "Enter equipment name, whole count and valid efficiency",
    );
    const rate = num(r.rate).mul(eta).mul(count),
      v = r.basis === "cut" ? g.cut : g.fill;
    return { ...r, v, effective: rate, hours: v.div(rate) };
  });
}
