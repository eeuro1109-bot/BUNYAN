import clip, { type MultiPolygon, type Pair } from "polygon-clipping";
import {
  D,
  num,
  fmt,
  sum,
  row,
  requireValue as check,
  type Num,
} from "./common.ts";
import { site, clippedArea } from "./geometry.ts";

export const soilZone = (id: string, reason = "") => ({
  ...row(id),
  reason,
  method: "fixed",
  depth: "",
  unit: "m",
  grid: "",
  levels: false,
});
type Zone = ReturnType<typeof soilZone>;

const invalid = () =>
  check(
    false,
    "تحقق من الخلايا والمناسيب وترتيب الرؤوس",
    "Check cells, elevations and vertex order",
  );
type Point = [Num, Num];
const delta = (p: Point, a: Point): Point => [p[0].sub(a[0]), p[1].sub(a[1])];
const cross = (a: Point, b: Point) => a[0].mul(b[1]).sub(a[1].mul(b[0]));
const point = (p: Pair): Point => [new D(p[0]), new D(p[1])];
const mid = (a: Point, b: Point): Point => [
  a[0].add(b[0]).div(2),
  a[1].add(b[1]).div(2),
];

// Signed fans handle concave clipping and holes. Edge midpoint quadrature
// integrates both linear triangle and bilinear rectangular fields exactly.
function integrate(shape: MultiPolygon, depth: (p: Point) => Num) {
  return sum(
    shape.map((poly) =>
      sum(
        poly.map((ring, i) => {
          const a = point(ring[0]!);
          const v = sum(
            ring.slice(2).map((p, k) => {
              const b = point(ring[k + 1]!),
                c = point(p);
              return cross(delta(b, a), delta(c, a)).mul(
                sum([mid(a, b), mid(b, c), mid(c, a)].map(depth)),
              );
            }),
          )
            .abs()
            .div(6);
          return i ? v.neg() : v;
        }),
      ),
    ),
  );
}
function cells(z: Zone, boundary: MultiPolygon) {
  const n = z.method === "rect" ? 4 : 3;
  const lines = z.grid.trim().split(/\n+/);
  if (!z.grid.trim() || lines.length > 500) invalid();
  const heights = new Map<string, string>();
  const masks: MultiPolygon[] = [];
  const details = lines.map((line, index) => {
    const vertices = line.split(";").map((s) => {
      const tokens = s.trim().split(/[,،\s]+/);
      if (tokens.length !== (z.levels ? 4 : 3)) invalid();
      const [x, y, h, b] = tokens.map((v) => num(v, true, true));
      const t = z.levels ? h!.minus(b!) : h!;
      if (t.lt(0) || !x!.eq(x!.toNumber()) || !y!.eq(y!.toNumber())) invalid();
      const key = x + "," + y,
        signature = tokens
          .slice(2)
          .map((v) => num(v, true, true).toString())
          .join("/");
      if (heights.has(key) && heights.get(key) !== signature) invalid();
      heights.set(key, signature);
      return { p: [x!, y!] as Point, t };
    });
    if (vertices.length !== n) invalid();
    const ps = vertices.map((v) => v.p),
      ts = vertices.map((v) => v.t);
    const a = ps[0]!,
      u = delta(ps[1]!, a),
      v = delta(ps[n - 1]!, a),
      det = cross(u, v);
    if (det.isZero()) invalid();
    if (
      n === 4 &&
      (!u[0].mul(v[0]).add(u[1].mul(v[1])).isZero() ||
        delta(ps[2]!, ps[1]!).some((d, k) => !d.eq(v[k]!)))
    )
      invalid();
    const ring = [...ps, a].map(([x, y]): Pair => [x.toNumber(), y.toNumber()]);
    const mask = clip.intersection(boundary, [ring]);
    if (mask.length) masks.push(mask);
    const size = clippedArea(mask);
    const full = det.abs().div(n === 3 ? 2 : 1);
    const volume = size.eq(full)
      ? size.mul(sum(ts)).div(n)
      : integrate(mask, (p) => {
          const q = delta(p, a),
            x = cross(q, v).div(det),
            y = cross(u, q).div(det);
          const linear = ts[0]!
            .add(x.mul(ts[1]!.minus(ts[0]!)))
            .add(y.mul(ts[n - 1]!.minus(ts[0]!)));
          return n === 3
            ? linear
            : linear.add(
                x.mul(y).mul(ts[0]!.add(ts[2]!).minus(ts[1]!).minus(ts[3]!)),
              );
        });
    return {
      index: index + 1,
      size,
      volume,
      levels: line,
      formula: size.eq(full)
        ? fmt(size) + " × (" + ts.map(fmt).join(" + ") + ") / " + n
        : "∫ t(x,y) dA · A = " + fmt(size) + " · t = " + ts.map(fmt).join(", "),
    };
  });
  if (boundary.length) {
    const union = masks.length ? clip.union(masks[0]!, ...masks.slice(1)) : [];
    check(
      union.length &&
        !clip.difference(boundary, union).length &&
        sum(details.map((c) => c.size)).eq(clippedArea(union)),
      "يجب تغطية صافي المنطقة دون تداخل الخلايا",
      "Cover the entire net zone without overlapping cells",
    );
  }
  return details;
}
export function strip(zones: Zone[], confirmed: boolean) {
  check(
    zones.every((z) => z.id === z.id.trim()),
    "احذف الفراغات حول معرّف المنطقة",
    "Trim zone identifiers",
  );
  const s = site(zones, confirmed);
  const areas = zones.filter((z) => !z.reason);
  const manual = zones.filter((z) => z.reason && z.shape !== "polygon");
  check(
    manual.every((m) =>
      areas.some((z) => z.id === m.zone && z.method === "fixed"),
    ),
    "اربط الاستقطاع اليدوي بمنطقة ثابتة السماكة",
    "Assign manual exclusions to a uniform zone",
  );
  const used: { mask: MultiPolygon; depth: Num | null }[] = [];
  const parts = areas.map((z) => {
    const entry = s.all.find((e) => e.row === z)!;
    check(
      ["m", "cm", "mm"].includes(z.unit) &&
        ["fixed", "rect", "tri"].includes(z.method),
      "طريقة أو وحدة غير صالحة",
      "Invalid method or unit",
    );
    const depth =
      z.method === "fixed"
        ? num(z.depth, true).div(
            z.unit === "m" ? 1 : z.unit === "cm" ? 100 : 1000,
          )
        : null;
    let mask: MultiPolygon = [];
    if (entry.ring) {
      const boundary: MultiPolygon = [[[...entry.ring, entry.ring[0]!]]];
      mask = s.outside.length ? clip.difference(boundary, s.outside) : boundary;
      for (const prev of used) {
        if (!mask.length || !clip.intersection(mask, prev.mask).length)
          continue;
        check(
          depth && prev.depth && depth.eq(prev.depth),
          "افصل المناطق المتداخلة ذات السماكات المتعارضة أو الشبكية",
          "Separate overlapping grids or conflicting depths",
        );
        mask = clip.difference(mask, prev.mask);
      }
      if (mask.length) used.push({ mask, depth });
    }
    const net = (entry.ring ? clippedArea(mask) : entry.value).minus(
      sum(
        manual
          .filter((m) => m.zone === z.id)
          .map((m) => s.all.find((e) => e.row === m)!.value),
      ),
    );
    check(
      net.gte(0) && !!(depth || entry.ring),
      "تحقق من الاستقطاعات واستخدم حدود مضلع للشبكة",
      "Check exclusions and use polygon boundaries for grids",
    );
    const grid = depth ? [] : cells(z, mask);
    const volume = depth ? depth.mul(net) : sum(grid.map((c) => c.volume));
    return {
      id: z.id,
      grid,
      net,
      depth: depth ?? (net.gt(0) ? volume.div(net) : null),
      volume,
    };
  });
  const bank = sum(parts.map((p) => p.volume));
  return { ...s, parts, bank, average: s.net.gt(0) ? bank.div(s.net) : null };
}
export function soilBalance(
  bank: Num,
  density: string,
  swell: string,
  reuse: string,
) {
  const rho = density ? num(density) : null;
  const k = swell ? num(swell, true).div(100).plus(1) : null;
  const ratio = reuse ? num(reuse, true).div(100) : null;
  check(
    !ratio || ratio.lte(1),
    "نسبة الاستخدام من صفر إلى 100",
    "Reuse must be 0–100%",
  );
  const loose = k ? bank.mul(k) : null,
    tons = rho ? bank.mul(rho).div(1000) : null;
  const saved = loose && ratio ? loose.mul(ratio) : null,
    saveMass = tons && ratio ? tons.mul(ratio) : null;
  return {
    loose,
    tons,
    bulk: rho && k ? rho.div(k) : null,
    saved,
    saveMass,
    discard: loose && saved ? loose.minus(saved) : null,
    discardMass: tons && saveMass ? tons.minus(saveMass) : null,
  };
}
export const soilTruck = () => ({
  capacity: "",
  payload: "",
  eta: "",
  distance: "",
});
export function soilTrips(v: Num, m: Num, truck: ReturnType<typeof soilTruck>) {
  const eta = num(truck.eta);
  check(eta.lte(1), "الاستغلال لا يتجاوز 1", "Utilization cannot exceed 1");
  const capacity = num(truck.capacity).mul(eta),
    payload = num(truck.payload);
  const nv = v.div(capacity).ceil(),
    nw = m.div(payload).ceil(),
    trips = D.max(nv, nw);
  return {
    trips,
    km: trips.mul(num(truck.distance, true)),
    trace:
      "max(⌈" +
      fmt(v) +
      " / (" +
      truck.capacity +
      " × " +
      eta +
      ")⌉, ⌈" +
      fmt(m) +
      " / " +
      payload +
      "⌉) = max(" +
      nv +
      ", " +
      nw +
      ") = " +
      trips,
  };
}
