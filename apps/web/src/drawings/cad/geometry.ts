export type P = [number, number, number];
export type Matrix = [P, P, P, P];
export type Groups = Map<number, string[]>;
export const get = (g: Groups, k: number) => g.get(k)?.[0] ?? "";
export function num(g: Groups, k: number, d = 0, i = 0) {
  const s = g.get(k)?.[i];
  if (s === undefined) return d;
  const n = Number(s);
  if (!s || !Number.isFinite(n) || Math.abs(n) > 1e15)
    throw Error("DXF number");
  return n;
}
export const point = (g: Groups, k = 10, i = 0): P => [
  num(g, k, 0, i),
  num(g, k + 10, 0, i),
  num(g, k + 20, 0, i),
];
export const zero: P = [0, 0, 0],
  world: Matrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1], zero];
export const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: P, b: number): P => [a[0] * b, a[1] * b, a[2] * b];
export const sub = (a: P, b: P) => add(a, mul(b, -1));
export const cross = ([x, y, z]: P, [a, b, c]: P): P => [
  y * c - z * b,
  z * a - x * c,
  x * b - y * a,
];
export const length = (p: P) => Math.hypot(...p);
const unit = (p: P) => {
  if (!length(p)) throw Error("DXF axis");
  return mul(p, 1 / length(p));
};
export const vector = (m: Matrix, [x, y, z]: P) =>
  add(add(mul(m[0], x), mul(m[1], y)), mul(m[2], z));
export const apply = (m: Matrix, p: P) => add(vector(m, p), m[3]);
export const compose = (a: Matrix, b: Matrix): Matrix => [
  vector(a, b[0]),
  vector(a, b[1]),
  vector(a, b[2]),
  apply(a, b[3]),
];
export function ocs(g: Groups): Matrix {
  if (!g.has(210)) return world;
  const n = unit(point(g, 210)),
    x = unit(
      cross(
        Math.abs(n[0]) < 1 / 64 && Math.abs(n[1]) < 1 / 64
          ? world[1]
          : world[2],
        n,
      ),
    );
  return [x, cross(n, x), n, zero];
}
export const rad = Math.PI / 180;
export function insert(g: Groups, base: P, col: number, row: number): Matrix {
  const a = num(g, 50) * rad,
    c = Math.cos(a),
    s = Math.sin(a),
    x: P = [c, s, 0],
    y: P = [-s, c, 0];
  const m: Matrix = [
    mul(x, num(g, 41, 1)),
    mul(y, num(g, 42, 1)),
    mul(world[2], num(g, 43, 1)),
    point(g),
  ];
  m[3] = sub(
    add(m[3], add(mul(x, col * num(g, 44)), mul(y, row * num(g, 45)))),
    vector(m, base),
  );
  return compose(ocs(g), m);
}
export function path(
  g: Groups,
  type: string,
  vertices: Groups[],
  parent: Matrix,
) {
  if (
    !["POLYLINE", "MULTILEADER", "MLEADER"].includes(type) &&
    (!g.has(10) || !g.has(20) || g.get(10)?.length !== g.get(20)?.length)
  )
    throw Error("DXF coordinates");
  if (type === "LINE" && (!g.has(11) || !g.has(21))) throw Error("DXF line");
  if (type === "ARC" && (!g.has(50) || !g.has(51))) throw Error("DXF arc");
  if (type === "ELLIPSE" && (!g.has(11) || !g.has(21) || !length(point(g, 11))))
    throw Error("DXF ellipse");
  const plane = ocs(g),
    poly = type === "POLYLINE",
    planar = poly && !(num(g, 70) & 8);
  const m =
    [
      "CIRCLE",
      "ARC",
      "TEXT",
      "ATTRIB",
      "ATTDEF",
      "INSERT",
      "HATCH",
      "LWPOLYLINE",
    ].includes(type) || planar
      ? compose(parent, plane)
      : parent;
  const center = point(g),
    p = (k: number) => point(g, k),
    flags = num(g, 70);
  let pts: P[] = [center],
    closed = false,
    approximate = false,
    conflict = false;
  const measures: Record<string, number> = {};
  const dist = (a: P, b: P) => length(vector(m, sub(a, b)));
  if (type === "LINE") {
    if (!dist(center, p(11))) throw Error("DXF line");
    pts.push(p(11));
    const q = vector(m, sub(p(11), center));
    measures.angleDeg = Math.atan2(q[1], q[0]) / rad;
  } else if (["CIRCLE", "ARC", "ELLIPSE"].includes(type)) {
    const ellipse = type === "ELLIPSE",
      r = num(g, 40);
    if (r <= 0) throw Error("DXF radius");
    const x: P = ellipse ? p(11) : [r, 0, 0],
      y: P = ellipse ? mul(cross(plane[2], x), r) : [0, r, 0];
    const a = ellipse ? num(g, 41) : num(g, 50) * rad;
    let b = ellipse ? num(g, 42, 2 * Math.PI) : num(g, 51, 360) * rad;
    if (b < a) b += Math.PI * 2;
    if (!(b > a && b - a <= 2 * Math.PI + 1e-8)) throw Error("DXF angle");
    closed = Math.abs(b - a - 2 * Math.PI) < 1e-8;
    const u = vector(m, x),
      v = vector(m, y),
      R = length(u),
      S = length(v);
    measures.angleDeg = (b - a) / rad;
    if (
      Math.abs(R - S) < 1e-10 * R &&
      Math.abs(length(cross(u, v)) - R * S) < 1e-10 * R * S
    ) {
      measures.radius = R;
      measures.diameter = 2 * R;
      measures.length = R * (b - a);
    } else approximate = true;
    if (closed) measures.area = Math.PI * length(cross(u, v));
    pts = Array.from({ length: closed ? 96 : 97 }, (_, i) => {
      const t = a + ((b - a) * i) / 96;
      return add(center, add(mul(x, Math.cos(t)), mul(y, Math.sin(t))));
    });
  } else if (poly || type === "LWPOLYLINE") {
    closed = !!(flags & 1);
    const v = poly
      ? vertices.map((h) => point(h))
      : (g.get(10) ?? []).map((_, i) => point(g, 10, i));
    if (v.length < 2 || v.length > 20000 || (!poly && num(g, 90) !== v.length))
      throw Error("DXF vertices");
    pts = [];
    for (const [i, a] of v.entries()) {
      if (!poly || planar) a[2] = poly ? center[2] : num(g, 38);
      pts.push(a);
      const b = v[i + 1] ?? (closed ? v[0] : null),
        k = poly ? num(vertices[i]!, 42) : num(g, 42, 0, i);
      if (!b || !k) continue;
      approximate = true;
      const [x, y] = sub(b, a),
        f = (1 - k * k) / (4 * k),
        cx = a[0] + x / 2 - y * f,
        cy = a[1] + y / 2 + x * f,
        r = Math.hypot(a[0] - cx, a[1] - cy),
        t = Math.atan2(a[1] - cy, a[0] - cx);
      for (let j = 1; j < 32; j++) {
        const q = t + (4 * Math.atan(k) * j) / 32;
        pts.push([cx + r * Math.cos(q), cy + r * Math.sin(q), a[2]]);
      }
      if (pts.length > 20000) throw Error("DXF path limit");
    }
    if (g.has(43)) {
      const sx = length(m[0]),
        sy = length(m[1]);
      const dot = m[0].reduce((sum, v, i) => sum + v * m[1][i]!, 0);
      if (
        sx > 0 &&
        Math.abs(sx - sy) <= sx * 1e-9 &&
        Math.abs(dot) <= sx * sy * 1e-9
      )
        measures.constantWidth = num(g, 43) * sx;
      else conflict = true;
    }
  } else if (type === "DIMENSION") {
    const kind = flags & 15;
    if (g.has(42)) measures.recorded = num(g, 42);
    if ((kind === 1 || kind === 0) && g.has(13) && g.has(14)) {
      const start = p(13),
        end = p(14),
        dir = vector(plane, [
          Math.cos(num(g, 50) * rad),
          Math.sin(num(g, 50) * rad),
          0,
        ]);
      const delta = sub(end, start);
      const span =
        kind === 1
          ? delta
          : mul(
              dir,
              delta.reduce((s, n, i) => s + n * dir[i]!, 0),
            );
      measures.distance = length(vector(m, span));
      pts = [start, end];
      const label = get(g, 1).replace(",", ".");
      const values = [
        ...(/^\d+(?:\.\d+)?$/.test(label) ? [Number(label)] : []),
        ...(g.has(42) ? [num(g, 42)] : []),
      ];
      conflict = values.some(
        (n) =>
          Math.abs(n - length(span)) >
          Number.EPSILON * Math.max(n, length(span)) * 16,
      );
    } else approximate = true;
  } else if (type === "LEADER" || type === "SPLINE") {
    pts = (g.get(10) ?? []).map((_, i) => point(g, 10, i));
    approximate = type === "SPLINE";
    if (approximate) {
      pts = spline(g, pts);
      closed = !!(flags & 1);
    }
    if (!pts.length) throw Error("DXF points");
  } else if (type === "HATCH") {
    approximate = true;
    const count = num(g, 93);
    if (
      num(g, 91) === 1 &&
      num(g, 92) & 2 &&
      num(g, 72) === 0 &&
      Number.isSafeInteger(count) &&
      count >= 3 &&
      count <= 20000 &&
      count < (g.get(10)?.length ?? 0)
    ) {
      pts = Array.from({ length: count }, (_, i): P => [
        num(g, 10, 0, i + 1),
        num(g, 20, 0, i + 1),
        center[2],
      ]);
      closed = !!num(g, 73);
    }
  } else if (type === "VIEWPORT") {
    const x = num(g, 40) / 2,
      y = num(g, 41) / 2;
    pts = (
      [
        [-x, -y, 0],
        [x, -y, 0],
        [x, y, 0],
        [-x, y, 0],
      ] as P[]
    ).map((q) => add(center, q));
    closed = true;
  } else if (["MULTILEADER", "MLEADER", "TABLE", "ACAD_TABLE"].includes(type))
    approximate = true;
  if ((type === "TEXT" || type === "MTEXT" || type === "ATTRIB") && g.has(40))
    measures.textHeight = length(vector(m, [0, num(g, 40), 0]));
  if (g.has(39)) measures.thickness = length(vector(m, [0, 0, num(g, 39)]));
  if (g.has(30) || g.has(38)) measures.elevation = apply(m, pts[0]!)[2];
  if (
    !approximate &&
    ["LINE", "LWPOLYLINE", "POLYLINE", "LEADER"].includes(type)
  ) {
    let total = 0,
      area = zero;
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
      const a = pts[i]!,
        b = pts[(i + 1) % pts.length]!;
      total += dist(a, b);
      if (closed)
        area = add(
          area,
          cross(vector(m, sub(a, center)), vector(m, sub(b, center))),
        );
    }
    measures[closed ? "perimeter" : "length"] = total;
    if (closed && (!poly || planar)) measures.area = length(area) / 2;
  }
  const points = pts.map((q) => apply(m, q));
  if (
    points.some((q) => q.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e15))
  )
    throw Error("DXF coordinate");
  return { points, measures, conflict, closed, approximate };
}

// Rational de Boor evaluation for display. Never measure the sampled chords.
function spline(g: Groups, controls: P[]) {
  const degree = num(g, 71),
    knots = (g.get(40) ?? []).map((_, i) => num(g, 40, 0, i));
  if (
    !Number.isInteger(degree) ||
    degree < 1 ||
    degree > 10 ||
    degree >= controls.length ||
    knots.length !== controls.length + degree + 1 ||
    knots.some((k, i) => i > 0 && k < knots[i - 1]!) ||
    controls.length > 2000
  )
    throw Error("DXF spline");
  const points: P[] = [];
  for (let span = degree; span < controls.length; span++) {
    const low = knots[span]!,
      high = knots[span + 1]!;
    if (high === low) continue;
    const samples = degree === 1 ? 1 : 12;
    for (let sample = points.length ? 1 : 0; sample <= samples; sample++) {
      const t = low + ((high - low) * sample) / samples;
      const values = Array.from({ length: degree + 1 }, (_, j) => {
        const i = span - degree + j,
          w = num(g, 41, 1, i);
        if (w <= 0) throw Error("DXF weight");
        return { p: mul(controls[i]!, w), w };
      });
      for (let r = 1; r <= degree; r++)
        for (let j = degree; j >= r; j--) {
          const i = span - degree + j,
            a = values[j - 1]!,
            b = values[j]!,
            f = (t - knots[i]!) / (knots[i + degree + 1 - r]! - knots[i]!);
          values[j] = {
            p: add(mul(a.p, 1 - f), mul(b.p, f)),
            w: a.w * (1 - f) + b.w * f,
          };
        }
      const q = values[degree]!;
      points.push(mul(q.p, 1 / q.w));
    }
  }
  if (!points.length) throw Error("DXF spline");
  return points;
}
