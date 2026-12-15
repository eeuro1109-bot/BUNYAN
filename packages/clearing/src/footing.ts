import { D, num, sum, fmt, requireValue as check, type Num } from "./common.ts";
import { soilTrips, soilTruck } from "./topsoil.ts";
const zero = new D(0);
const four = () => ["", "", "", ""];
export const stratum = () => ({
  geology: undefined as undefined | ReturnType<typeof geology>,
  reuse: "",
  reuseTarget: "",
  dumpTarget: "",
  kind: "soil",
  name: "",
  thickness: "",
  density: "",
  swell: "",
  group: "",
});
export const pipe = () => ({ diameter: "", wall: "", gap: "" });
export const pipeline = () => ({
  kind: "route",
  network: "water",
  pipes: [pipe()],
  unit: "mm",
  bedding: "",
  manualWidth: false,
  mode: "straight",
  grade: "",
  endGround: "",
  endInvert: "",
  bearing: "",
  useGrade: false,
});
export const footing = (id: string) => ({
  pipeline: pipeline(),
  raftType: "main",
  outline: "rectangle",
  surface: "constant",
  mesh: "",
  boundary: "",
  projected: false,
  offsets: "",
  cx: "",
  cy: "",
  closed: false,
  variable: false,
  midpoint: false,
  varyingWidth: false,
  ends: true,
  midpoints: "",
  id,
  count: "",
  length: "",
  width: "",
  blinding: false,
  leanL: "",
  leanW: "",
  ground: "",
  bottom: "",
  depth: "",
  byLevel: false,
  water: "",
  strip: "",
  work: four(),
  shape: "vertical",
  slopes: four(),
  steps: "",
  locations: "",
  method: "machine",
  layers: [stratum()],
});
export type Footing = ReturnType<typeof footing>;
type Layer = ReturnType<typeof stratum>;
type Box = Num[];
type Slice = {
  low: Num;
  high: Num;
  base: Box;
  rate: Box;
  material: Layer;
  key: string;
};
const signed = (s: string) => num(s, true, true);
const positive = (s: string) => num(s);
const offset = (s: string) => num(s, true);
const add = (a: Box, b: Box) => a.map((x, i) => x.add(b[i]!));
const grow = (a: Box, m: Box, h: Num) => a.map((x, i) => x.add(m[i]!.mul(h)));
const zeros = four().map(() => zero);
const L = (b: Box) => b[0]!.add(b[1]!);
const W = (b: Box) => b[2]!.add(b[3]!);
const area = (b: Box) => L(b).mul(W(b));
const sorted = (xs: Num[]) =>
  [...new Map(xs.map((x) => [x.toString(), x])).values()].sort((a, b) =>
    a.cmp(b),
  );
const rows = (s: string, n: number) =>
  s
    .trim()
    .split(/\n+/)
    .map((line) => {
      const values = line.trim().split(/[ ,،\t]+/);
      check(
        values.length === n,
        "تحقق من عدد القيم في كل سطر",
        "Check values per row",
      );
      return values.map(signed);
    });
function slope(s: string) {
  const p = s.split(":");
  check(p.length === 2, "اكتب الميل H:V", "Enter slope as H:V");
  return offset(p[0]!).div(positive(p[1]!));
}
export function model(f: Footing, mapped: boolean) {
  const count = positive(f.count);
  check(
    count.isInteger() && count.lte(1000000),
    "عدد الأسس صحيح موجب حتى مليون",
    "Enter a positive whole count up to one million",
  );
  const length = positive(f.length),
    width = positive(f.width);
  const l = f.blinding ? positive(f.leanL) : length,
    w = f.blinding ? positive(f.leanW) : width;
  check(
    l.gte(length) && w.gte(width),
    "تحقق من أبعاد النظافة",
    "Blinding must cover the footing",
  );
  const core = [l.div(2), l.div(2), w.div(2), w.div(2)];
  const base = add(core, f.work.map(offset));
  const ground =
    f.byLevel || mapped || f.shape === "survey" || f.water || f.ground
      ? signed(f.ground)
      : zero;
  const bottom = f.byLevel ? signed(f.bottom) : ground.minus(positive(f.depth));
  const stripped = f.strip ? offset(f.strip) : zero;
  const h = ground.minus(bottom).minus(stripped);
  check(
    h.gt(0),
    "قاع الحفر يجب أن يكون أسفل سطح بدء الحفر",
    "Bottom must be below starting surface",
  );
  const wet = f.water
    ? D.min(h, D.max(0, signed(f.water).minus(bottom)))
    : null;
  const places = mapped ? rows(f.locations, 2) : [[zero, zero]];
  check(
    !mapped || count.eq(places.length),
    "أدخل مركزاً لكل أساس",
    "Supply one centre per footing",
  );
  let z = zero,
    b = base;
  const segments: { low: Num; high: Num; base: Box; rate: Box; top: Box }[] =
    [];
  function segment(high: Num, rate: Box) {
    check(
      high.gt(z) && high.lte(h) && rate.every((x) => x.gte(0)),
      "تحقق من ارتفاعات المقاطع واتساعها لأعلى",
      "Check increasing section heights and outward extents",
    );
    const top = grow(b, rate, high.minus(z));
    segments.push({ low: z, high, base: b, rate, top });
    b = top;
    z = high;
  }
  if (f.shape === "steps" || f.shape === "survey") {
    const data = rows(f.steps, 5);
    check(data.length <= 100, "الحد 100 مقطع", "Maximum 100 sections");
    for (const r of data) {
      const vals = r.slice(1);
      if (f.shape === "steps") {
        check(
          vals.every((v) => v.gte(0)) &&
            (!z.isZero() || vals.every((v) => v.isZero())),
          "ابدأ بدرجة دون إزاحة ثم أدخل توسعات غير سالبة",
          "First step must have zero offsets, then nonnegative expansions",
        );
        b = add(b, vals);
        segment(z.add(r[0]!), zeros);
      } else {
        const next = r[0]!.minus(bottom);
        check(
          next.gt(z),
          "رتب المقاطع من القاع للأعلى",
          "Order sections from bottom up",
        );
        segment(
          next,
          vals.map((v, i) => v.minus(b[i]!).div(next.minus(z))),
        );
        b = vals;
      }
    }
    check(
      z.eq(h),
      "يجب أن تصل المقاطع إلى سطح بدء الحفر",
      "Sections must reach the excavation start level",
    );
  } else segment(h, f.shape === "slope" ? f.slopes.map(slope) : zeros);
  let cursor = h;
  const layers = f.layers.map((r, i) => {
    const high = cursor;
    cursor = cursor.minus(
      f.layers.length === 1 && !r.thickness ? h : positive(r.thickness),
    );
    check(cursor.gte(0), "تجاوزت الطبقات عمق الحفر", "Layers exceed depth");
    if (r.density) positive(r.density);
    if (r.swell) offset(r.swell);
    return { low: cursor, high, material: r, key: f.id + " / " + (i + 1) };
  });
  check(
    cursor.isZero(),
    "يجب أن تغطي الطبقات عمق الحفر الصافي",
    "Layers must cover the net depth",
  );
  const slices: Slice[] = [];
  for (const seg of segments)
    for (const layer of layers) {
      const low = D.max(seg.low, layer.low),
        high = D.min(seg.high, layer.high);
      if (high.gt(low))
        slices.push({
          ...layer,
          low,
          high,
          base: grow(seg.base, seg.rate, low.minus(seg.low)),
          rate: seg.rate,
        });
    }
  const faces = zeros.map((_, i) =>
    sum(
      segments.map((s) => {
        const edge = i < 2 ? W : L;
        return edge(s.base)
          .add(edge(s.top))
          .div(2)
          .mul(s.high.minus(s.low))
          .mul(s.rate[i]!.pow(2).add(1).sqrt());
      }),
    ),
  );
  const detail = slices.map((s) => {
    const d = s.high.minus(s.low),
      mid = grow(s.base, s.rate, d.div(2)),
      top = grow(s.base, s.rate, d);
    const a = area(s.base),
      m = area(mid),
      t = area(top);
    const volume = d.mul(a.add(m.mul(4)).add(t)).div(6);
    return {
      ...s,
      mid,
      top,
      volume,
      formula:
        fmt(d) +
        " / 6 × (" +
        fmt(a) +
        " + 4 × " +
        fmt(m) +
        " + " +
        fmt(t) +
        ") = " +
        fmt(volume),
    };
  });
  return {
    f,
    count,
    core,
    base,
    top: b,
    h,
    ground,
    bottom,
    stripped,
    wet,
    places,
    segments,
    slices,
    detail,
    faces,
    side: sum(faces),
    volume: sum(detail.map((x) => x.volume)),
  };
}
type Model = ReturnType<typeof model>;
const at = (s: Slice, z: Num) => grow(s.base, s.rate, z.minus(s.low));
// Each centre is the origin for four outward distances. Split at every
// edge crossing so union area is quadratic inside each elevation interval.
function spatial(models: Model[], mode: "core" | "base" | "actual") {
  const slices = models.flatMap((m) =>
    m.places.flatMap(([x, y]) =>
      m.slices.map((s) => ({
        ...s,
        low: s.low.add(m.bottom),
        high: s.high.add(m.bottom),
        base: add(mode === "actual" ? s.base : m[mode], [
          x!.neg(),
          x!,
          y!.neg(),
          y!,
        ]),
        rate: mode === "actual" ? s.rate : zeros,
      })),
    ),
  );
  check(
    slices.length <= 180,
    "قسّم الحصر إلى مجموعات مستقلة أصغر (180 شريحة مكانية)",
    "Split into independent batches of up to 180 spatial slices",
  );
  const cuts = slices.flatMap((s) => [s.low, s.high]);
  for (let i = 0; i < slices.length; i++)
    for (const b of slices.slice(i + 1)) {
      const a = slices[i]!,
        lo = D.max(a.low, b.low),
        hi = D.min(a.high, b.high);
      if (!hi.gt(lo)) continue;
      const pa = at(a, lo),
        pb = at(b, lo);
      for (let j = 0; j < 4; j++)
        for (const k of [j, j ^ 1]) {
          const sign = j === k ? 1 : -1;
          const diff = a.rate[j]!.minus(b.rate[k]!.mul(sign));
          if (diff.isZero()) continue;
          const z = lo.add(pb[k]!.mul(sign).minus(pa[j]!).div(diff));
          if (z.gt(lo) && z.lt(hi)) cuts.push(z);
        }
    }
  const levels = sorted(cuts);
  const totals = new Map<string, Num>();
  function section(active: Slice[], z: Num, weight: Num, interior: boolean) {
    const rects = active.map((s) => {
      const [l, r, f, b] = at(s, z);
      return { s, left: l!.neg(), right: r!, front: f!.neg(), back: b! };
    });
    const xs = sorted(rects.flatMap((r) => [r.left, r.right]));
    for (let i = 1; i < xs.length; i++) {
      const left = xs[i - 1]!,
        right = xs[i]!;
      const band = rects
        .filter((r) => r.left.lte(left) && r.right.gte(right))
        .sort((a, b) => a.front.cmp(b.front));
      let end: Num | undefined, prior: Layer | undefined;
      for (const r of band) {
        const m = r.s.material;
        if (interior && prior && end && end.gt(r.front))
          check(
            ["kind", "name", "density", "swell", "group"].every(
              (k) => prior![k as keyof Layer] === m[k as keyof Layer],
            ),
            "وحّد بيانات المادة في الحيز المتداخل",
            "Reconcile material properties in shared space",
          );
        const start = end ? D.max(end, r.front) : r.front;
        if (r.back.gt(start)) {
          const dv = right.minus(left).mul(r.back.minus(start)).mul(weight);
          totals.set(r.s.key, (totals.get(r.s.key) ?? zero).add(dv));
          end = r.back;
          prior = m;
        }
      }
    }
  }
  for (let i = 1; i < levels.length; i++) {
    const lo = levels[i - 1]!,
      hi = levels[i]!,
      d = hi.minus(lo);
    const active = slices.filter((s) => s.low.lte(lo) && s.high.gte(hi));
    section(active, lo, d, false);
    section(active, hi, d, false);
    section(active, lo.plus(d.div(2)), d.mul(4), true);
  }
  return new Map([...totals].map(([k, v]) => [k, v.div(6)]));
}
export function excavate(
  forms: Footing[],
  mapped: boolean,
  confirmed: boolean,
) {
  check(
    forms.length &&
      forms.every((f) => f.id.trim() === f.id && f.id) &&
      new Set(forms.map((f) => f.id)).size === forms.length,
    "أدخل معرفات مناطق فريدة",
    "Unique zone IDs required",
  );
  check(
    mapped ||
      confirmed ||
      (forms.length === 1 && positive(forms[0]!.count).eq(1)),
    "أكد انفصال الحفريات أو أدخل مواقعها",
    "Confirm disjoint excavations or supply locations",
  );
  const models = forms.map((f) => model(f, mapped));
  const raw = sum(models.map((m) => m.volume.mul(m.count)));
  const total = (mode: "core" | "base") =>
    mapped
      ? sum([...spatial(models, mode).values()])
      : sum(models.map((m) => area(m[mode]).mul(m.h).mul(m.count)));
  const core = total("core"),
    base = total("base");
  const net = mapped ? spatial(models, "actual") : null;
  const layers = models
    .flatMap((m) =>
      m.f.layers.map((r, i) => {
        const key = m.f.id + " / " + (i + 1);
        const bank = net
          ? (net.get(key) ?? zero)
          : sum(m.detail.filter((d) => d.key === key).map((d) => d.volume)).mul(
              m.count,
            );
        const loose = r.swell
          ? bank.mul(offset(r.swell).div(100).add(1))
          : null;
        const tons = r.density ? bank.mul(positive(r.density)).div(1000) : null;
        return { key, r, bank, loose, tons };
      }),
    )
    .filter((l) => l.bank.gt(0));
  const bank = sum(layers.map((l) => l.bank));
  const soil = sum(
    layers.filter((l) => l.r.kind === "soil").map((l) => l.bank),
  );
  return {
    models,
    layers,
    raw,
    core,
    work: base.minus(core),
    slopes: bank.minus(base),
    bank,
    soil,
    rock: bank.minus(soil),
    overlap: raw.minus(bank),
    loose: layers.every((l) => l.loose)
      ? sum(layers.map((l) => l.loose!))
      : null,
    tons: layers.every((l) => l.tons) ? sum(layers.map((l) => l.tons!)) : null,
  };
}
export function excavationHaul(
  data: Pick<ReturnType<typeof excavate>, "layers" | "loose" | "tons">,
  truck: ReturnType<typeof soilTruck>,
) {
  check(
    data.loose && data.tons,
    "أكمل الكثافات والانتفاخ لكل طبقة",
    "Complete all densities and swell percentages",
  );
  const groups = new Map<string, typeof data.layers>();
  for (const l of data.layers) {
    const id = l.r.group.trim() ? "G · " + l.r.group.trim() : "L · " + l.key;
    groups.set(id, [...(groups.get(id) ?? []), l]);
  }
  const loads = [...groups].map(([id, ls]) => ({
    id,
    ...soilTrips(
      sum(ls.map((l) => l.loose!)),
      sum(ls.map((l) => l.tons!)),
      truck,
    ),
  }));
  return {
    loads,
    trips: sum(loads.map((l) => l.trips)),
    km: sum(loads.map((l) => l.km)),
  };
}

export const geology = () => ({
  surface: "levels",
  top: "",
  bottom: "",
  mesh: "",
  weather: "",
  fractures: "",
  classification: "",
  rqd: "",
  ucs: "",
  rmr: "",
  method: "",
  approval: "",
});
