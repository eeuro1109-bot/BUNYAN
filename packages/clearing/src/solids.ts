// Convex excavation cells. A plane's normal always points outwards.
// All coordinates share a local metric origin to reduce cancellation.
export type P = [number, number, number];
export type Face = { points: P[]; normal: P; kind: "side" | "end" | "other" };
export type Cell = Face[];
const eps = 1e-8;
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P, b: P): P => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: P) => Math.hypot(...a);
const unit = (a: P): P => {
  const n = norm(a);
  return [a[0] / n, a[1] / n, a[2] / n];
};
const distance = (p: P, f: Face) => dot(sub(p, f.points[0]!), f.normal);
function vector(points: P[]) {
  const a = points[0]!;
  const total: P = [0, 0, 0];
  for (let i = 2; i < points.length; i++) {
    const v = cross(sub(points[i - 1]!, a), sub(points[i]!, a));
    total[0] += v[0] / 2;
    total[1] += v[1] / 2;
    total[2] += v[2] / 2;
  }
  return total;
}
const area = (points: P[]) => norm(vector(points));
export function volume(cell: Cell) {
  if (!cell.length) return 0;
  const origin = cell[0]!.points[0]!;
  return cell.reduce(
    (v, f) => v + (Math.abs(distance(origin, f)) * area(f.points)) / 3,
    0,
  );
}
// Each ring is ordered left bottom, right bottom, right top, left top.
export function loft(
  a: P[],
  b: P[],
  start = true,
  end = true,
  horizontal = false,
): Cell {
  const centre: P = [0, 0, 0];
  for (const p of [...a, ...b])
    for (const i of [0, 1, 2] as const)
      centre[i] += p[i] / (a.length + b.length);
  function face(points: P[], kind: Face["kind"]): Face {
    const n = vector(points);
    if (dot(n, sub(centre, points[0]!)) > 0) points = [...points].reverse();
    return { points, normal: unit(vector(points)), kind };
  }
  return [
    face(a, start ? "end" : "other"),
    face(b, end ? "end" : "other"),
    ...a.map((p, i) => {
      const j = (i + 1) % a.length;
      return face(
        [p, a[j]!, b[j]!, b[i]!],
        horizontal || i % 2 ? "side" : "other",
      );
    }),
  ].filter((f) => area(f.points) > eps * eps);
}
function split(points: P[], plane: Face) {
  const inside: P[] = [],
    outside: P[] = [],
    rim: P[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!,
      b = points[(i + 1) % points.length]!,
      x = distance(a, plane),
      y = distance(b, plane);
    if (x <= eps) inside.push(a);
    if (x >= -eps) outside.push(a);
    if (Math.abs(x) <= eps) rim.push(a);
    if ((x > eps && y < -eps) || (x < -eps && y > eps)) {
      const t = x / (x - y);
      const p = a.map((v, j) => v + t * (b[j]! - v)) as P;
      inside.push(p);
      outside.push(p);
      rim.push(p);
    }
  }
  return { inside, outside, rim };
}
export function cut(cell: Cell, plane: Face): [Cell, Cell] {
  const distances = cell.flatMap((f) =>
    f.points.map((p) => distance(p, plane)),
  );
  if (!distances.some((d) => d > eps)) return [cell, []];
  if (!distances.some((d) => d < -eps)) return [[], cell];
  const inner: Cell = [],
    outer: Cell = [],
    ring: P[] = [];
  for (const face of cell) {
    const { inside, outside, rim } = split(face.points, plane);
    if (area(inside) > eps * eps) inner.push({ ...face, points: inside });
    if (area(outside) > eps * eps) outer.push({ ...face, points: outside });
    for (const p of rim)
      if (!ring.some((q) => norm(sub(p, q)) < eps)) ring.push(p);
  }
  if (ring.length < 3)
    throw Error(
      "تعذر فصل الحدود المتقاربة | Unresolved near-coincident boundaries",
    );
  const c = ring[0]!.map(
    (_, i) => ring.reduce((s, p) => s + p[i]!, 0) / ring.length,
  ) as P;
  const n = plane.normal,
    u = unit(sub(ring[0]!, c)),
    v = cross(n, u);
  const angle = (p: P) => Math.atan2(dot(sub(p, c), v), dot(sub(p, c), u));
  ring.sort((a, b) => angle(a) - angle(b));
  inner.push({ points: ring, normal: n, kind: "other" });
  outer.push({
    points: [...ring].reverse(),
    normal: sub([0, 0, 0], n),
    kind: "other",
  });
  return [inner, outer];
}
export function subtract(cell: Cell, mask: Cell) {
  let rest = cell;
  const pieces: Cell[] = [];
  for (const plane of mask) {
    const [inside, outside] = cut(rest, plane);
    if (!inside.length) return [cell];
    if (outside.length) pieces.push(outside);
    rest = inside;
  }
  return pieces;
}
export function adjacent(a: Cell, b: Cell) {
  return [0, 1, 2].every((i) => {
    const x = a.flatMap((f) => f.points.map((p) => p[i]!)),
      y = b.flatMap((f) => f.points.map((p) => p[i]!));
    return (
      Math.max(...x) + eps >= Math.min(...y) &&
      Math.max(...y) + eps >= Math.min(...x)
    );
  });
}
// Keep an exterior coplanar face once. Opposed coincident faces are internal.
export function exposed(face: Face, masks: { cell: Cell; prior: boolean }[]) {
  let parts = [face.points];
  for (const { cell, prior } of masks) {
    const coplanar = cell.find((f) =>
      face.points.every((p) => Math.abs(distance(p, f)) <= eps),
    );
    if (coplanar && !prior && dot(coplanar.normal, face.normal) > 0) continue;
    parts = parts.flatMap((points) => {
      let rest = points;
      const out: P[][] = [];
      for (const f of cell) {
        if (f === coplanar) continue;
        if (rest.every((p) => distance(p, f) <= eps)) continue;
        const { inside, outside } = split(rest, f);
        if (area(inside) <= eps * eps) return [points];
        if (area(outside) > eps * eps) out.push(outside);
        rest = inside;
      }
      return out;
    });
  }
  return parts.reduce((s, p) => s + area(p), 0);
}
