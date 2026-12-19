import { distance, type P, type Shape, type VectorPage } from "./model.ts";
import { decode, inView, type Part, type Decoded } from "./path.ts";
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];
const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0];
const eps = 1e-7;
type Edge = [P, P];
export function edges(p: P[]): Edge[] {
  return p.slice(1).map((b, i) => [p[i]!, b]);
}
export function relation([a, b]: Edge, [c, d]: Edge, tol: number) {
  const u = sub(b, a),
    v = sub(d, c),
    w = sub(c, a),
    det = cross(u, v);
  const l = distance(a, b),
    m = distance(c, d);
  if (l <= eps || m <= eps) return;
  const gap = Math.min(
    distance(a, c),
    distance(a, d),
    distance(b, c),
    distance(b, d),
  );
  if (Math.abs(det) <= eps * l * m) {
    if (Math.abs(cross(w, u)) <= eps * l) {
      const lo = dot(w, u) / l,
        hi = dot(sub(d, a), u) / l;
      if (Math.min(l, Math.max(lo, hi)) - Math.max(0, Math.min(lo, hi)) > eps)
        return Math.abs(l - m) < eps && gap < eps ? "duplicate" : "overlap";
    }
    if (gap <= tol) return gap < eps ? "connected" : "gap";
    return "parallel";
  }
  if (gap < eps) return "connected";
  const x = cross(w, v) / det,
    y = cross(w, u) / det;
  if (x >= -eps && x <= 1 + eps && y >= -eps && y <= 1 + eps)
    return "intersection";
  if (gap <= tol) return "gap";
}
export function contains(p: P[], [x, y]: P) {
  let inside = false;
  for (let i = 1; i < p.length; i++) {
    const [x1, y1] = p[i - 1]!,
      [x2, y2] = p[i]!;
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1)
      inside = !inside;
  }
  return inside;
}
function polygonArea(parts: Part[], rule: Shape["rule"]) {
  const rings = parts.map((p) => p.points),
    segments = rings.map(edges);
  const all = segments.flatMap((arr, r) =>
    arr.map((line, i) => ({ line, i, r })),
  );
  if (all.length > 1300 || rings.some((p) => p.length < 4)) return null;
  // Ambiguous self-intersections or touching rings need manual review.
  for (let i = 0; i < all.length; i++) {
    const a = all[i]!;
    if (distance(...a.line) < eps) return null;
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j]!,
        rel = relation(a.line, b.line, eps);
      if (!rel || rel === "parallel") continue;
      if (
        a.r === b.r &&
        (b.i === a.i + 1 || (!a.i && b.i === segments[a.r]!.length - 1)) &&
        rel === "connected"
      )
        continue;
      return null;
    }
  }
  const signed = segments.map(
    (es) => es.reduce((sum, [a, b]) => sum + cross(a, b), 0) / 2,
  );
  if (signed.some((x) => Math.abs(x) < eps)) return null;
  let total = 0,
    holes = 0;
  rings.forEach((p, i) => {
    let depth = 0,
      winding = 0;
    rings.forEach((other, j) => {
      if (i !== j && contains(other, p[0]!)) {
        depth++;
        winding += Math.sign(signed[j]!);
      }
    });
    const weight =
      rule === "evenodd"
        ? depth % 2
          ? -1
          : 1
        : Number(winding + Math.sign(signed[i]!) !== 0) - Number(winding !== 0);
    if (weight < 0) holes++;
    total += weight * Math.abs(signed[i]!);
  });
  return total > 0 ? { total, holes } : null;
}
// A cubic can only approximate a circle. Require a stable three-point fit,
// a monotone sweep and agreement of every sample within 0.05% of the radius.
function circular(p: Part) {
  if (p.lines || !p.curves) return;
  const pts = p.points,
    a = pts[0]!,
    b = sub(pts[Math.floor(pts.length / 3)]!, a),
    c = sub(pts[Math.floor((2 * pts.length) / 3)]!, a),
    det = 2 * cross(b, c);
  if (Math.abs(det) < eps) return;
  const center: P = [
    a[0] + (dot(b, b) * c[1] - dot(c, c) * b[1]) / det,
    a[1] + (dot(c, c) * b[0] - dot(b, b) * c[0]) / det,
  ];
  const radius = distance(center, a);
  if (
    radius < eps ||
    pts.some((q) => Math.abs(distance(center, q) / radius - 1) > 0.0005)
  )
    return;
  let sweep = 0;
  for (const [x, y] of edges(pts)) {
    const u = sub(x, center),
      v = sub(y, center),
      angle = Math.atan2(cross(u, v), dot(u, v));
    if (angle * sweep < 0) return;
    sweep += angle;
  }
  if (Math.abs(sweep) < 0.1 || Math.abs(sweep) > Math.PI * 2 + eps) return;
  return { radius, sweep: Math.abs(sweep) };
}
export function inspect(s: Shape, d: Decoded) {
  const parts = d.parts.filter((p) => p.points.length > 1),
    first = parts[0];
  const closed =
    !!first &&
    parts.every(
      (p) => p.closed || distance(p.points[0]!, p.points.at(-1)!) < eps,
    );
  const curved = parts.some((p) => p.curves);
  const circle = parts.length === 1 && first ? circular(first) : undefined;
  const rectangle =
    closed &&
    !curved &&
    parts.length === 1 &&
    first?.points.length === 5 &&
    first.points.slice(0, 4).every((q, i, arr) => {
      const u = sub(arr[(i + 1) % 4]!, q),
        v = sub(arr[(i + 3) % 4]!, q);
      return Math.abs(dot(u, v)) <= eps * Math.sqrt(dot(u, u) * dot(v, v));
    });
  const kind =
    parts.length > 1
      ? "compound"
      : circle
        ? closed
          ? "circle"
          : "arc"
        : curved
          ? "curve"
          : rectangle
            ? "rectangle"
            : closed
              ? "polygon"
              : first?.points.length === 2
                ? "line"
                : "path";
  return {
    parts,
    kind,
    closed,
    curved,
    circle,
    rectangle,
    pattern:
      s.fill?.startsWith("TilingPattern") ||
      s.stroke?.startsWith("TilingPattern"),
  };
}
export function measure(page: VectorPage, s: Shape, d: Decoded, scale: number) {
  if (!(scale > 0) || !inView(page, s, d)) return;
  const { parts, circle, curved, closed } = inspect(s, d);
  if (!parts.length) return;
  const poly = closed ? polygonArea(parts, s.rule) : null;
  if (closed && !poly) return;
  const len = parts
    .flatMap((p) => edges(p.points))
    .reduce((acc, [a, b]) => acc + distance(a, b), 0);
  if (!(len > eps)) return;
  const a = parts[0]!.points;
  const angles: number[] = [];
  if (!curved && parts.length === 1) {
    for (
      let i = 1;
      i < a.length - (closed ? 0 : 1) && angles.length < 32;
      i++
    ) {
      const u = sub(a[i - 1]!, a[i]!),
        v = sub(a[i + 1] ?? a[1]!, a[i]!);
      angles.push(
        (Math.atan2(Math.abs(cross(u, v)), dot(u, v)) * 180) / Math.PI,
      );
    }
    if (a.length === 2)
      angles.push(
        (Math.atan2(a[0]![1] - a[1]![1], a[1]![0] - a[0]![0]) * 180) / Math.PI,
      );
  }
  if (circle) angles.push((circle.sweep * 180) / Math.PI);
  return {
    length: (circle ? circle.radius * circle.sweep : len) * scale,
    area: poly
      ? (circle ? Math.PI * circle.radius ** 2 : poly.total) * scale ** 2
      : null,
    holes: poly?.holes,
    radius: circle ? circle.radius * scale : null,
    angles,
    closed,
    approximate: curved,
  };
}
// A bounded, per-selection comparison. No vertex is snapped or merged by tolerance.
export function connections(
  page: VectorPage,
  selected: Shape,
  tolerance: number,
  decoded?: Decoded[],
) {
  const base = decode(selected)
    .parts.filter((p) => !p.curves)
    .flatMap((p) => edges(p.points));
  const counts = {
    parallel: 0,
    intersection: 0,
    connected: 0,
    overlap: 0,
    duplicate: 0,
    gap: 0,
  };
  let budget = 300000;
  const graph = new Map<string, Set<string>>();
  function join(a: P, b: P) {
    const x = a.join(),
      y = b.join();
    if (x === y) return;
    if (!graph.has(x)) graph.set(x, new Set());
    graph.get(x)!.add(y);
  }
  for (const [i, s] of page.shapes.entries()) {
    const d = decoded?.[i] ?? decode(s);
    if (s.masked) continue;
    for (const p of d.parts) {
      if (p.curves) continue;
      for (const edge of edges(p.points)) {
        join(...edge);
        join(edge[1], edge[0]);
        if (s === selected) continue;
        for (const line of base) {
          if (--budget < 0) return { counts, partial: true, loop: false };
          const kind = relation(line, edge, tolerance);
          if (kind) counts[kind]++;
        }
      }
    }
  }
  const first = base[0];
  let loop = false;
  if (first) {
    const start = first[0].join(),
      end = first[1].join(),
      seen = new Set([start]),
      queue = [end];
    while (queue.length) {
      const here = queue.pop()!;
      if (seen.has(here)) continue;
      seen.add(here);
      for (const next of graph.get(here) ?? []) {
        if (next === start && here !== end) loop = true;
        if (!seen.has(next)) queue.push(next);
      }
    }
  }
  return { counts, partial: false, loop };
}
