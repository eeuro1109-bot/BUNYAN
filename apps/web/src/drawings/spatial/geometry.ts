import { edges, relation, contains } from "../vector/geometry.ts";
import { decode, inView, type Decoded } from "../vector/path.ts";
import {
  boxOf,
  validScale,
  writtenLength,
  type Link,
} from "../vector/evidence.ts";
import {
  distance,
  normalized,
  sheetPoint,
  type VectorPage,
  type Sheet,
  type P,
} from "../vector/model.ts";
import { information } from "../classification/information.ts";
import {
  evidence,
  type ElementOccurrence as Occ,
  type Kind,
  type Evidence,
  type Spatial,
} from "./model.ts";
export type Emit = (
  a: Occ,
  b: Occ | null,
  k: Kind,
  e: Evidence,
  confidence: number,
  conflict?: boolean,
) => void;
type Box = Decoded["bounds"];
const rect = ([x, y]: P, [u, v]: P = [x, y], d = 0): Box => ({
  x: Math.min(x, u) - d,
  y: Math.min(y, v) - d,
  right: Math.max(x, u) + d,
  bottom: Math.max(y, v) + d,
});
// A bounded sheet-space grid. Oversize entities occupy at most 32² cells.
export class Grid<T> {
  private bins = new Map<number, T[]>();
  private width: number;
  private height: number;
  private limit: () => void;
  constructor(width: number, height: number, limit: () => void) {
    this.width = width;
    this.height = height;
    this.limit = limit;
  }
  private *cells(b: Box) {
    const col = (x: number) =>
        Math.min(31, Math.max(0, Math.floor((x * 32) / this.width))),
      row = (y: number) =>
        Math.min(31, Math.max(0, Math.floor((y * 32) / this.height)));
    for (let i = col(b.x); i <= col(b.right); i++)
      for (let j = row(b.y); j <= row(b.bottom); j++) yield i * 32 + j;
  }
  add(b: Box, v: T) {
    for (const n of this.cells(b)) {
      const list = this.bins.get(n) ?? [];
      if (list.length < 512) list.push(v);
      else this.limit();
      this.bins.set(n, list);
    }
  }
  query(b: Box) {
    const found = new Set<T>();
    let visits = 0;
    for (const n of this.cells(b))
      for (const v of this.bins.get(n) ?? []) {
        if (++visits > 2048) {
          this.limit();
          return [...found];
        }
        found.add(v);
      }
    return [...found];
  }
}
type Edge = [P, P];
type Segment = { id: string; edge: Edge; length: number };
const dot = ([a, b]: Edge, [c, d]: Edge) =>
  (b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1]);
const normal = (a: Segment, b: Segment) =>
  Math.abs(dot(a.edge, b.edge)) <= 0.01 * a.length * b.length;
function gap(p: P, [a, b]: Edge) {
  const t = Math.max(0, Math.min(1, dot([a, p], [a, b]) / distance(a, b) ** 2));
  return distance(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
}
const fields: Record<string, RegExp> = {
  diameter: /^(?:Ø|⌀|diameter|dia|قطر)/iu,
  length: /^(?:length|L|طول)/iu,
  width: /^(?:width|W|عرض)/iu,
  height: /^(?:height|H|ارتفاع)/iu,
  depth: /^(?:depth|D|عمق)/iu,
  thickness: /^(?:thickness|T|سمك|سماكة)/iu,
};
export function dimension(text: string) {
  const s = text.trim(),
    field = Object.keys(fields).find((k) => fields[k]!.test(s)) ?? null;
  const value = writtenLength(
    field ? s.replace(fields[field]!, "").replace(/^\s*[:=]?\s*/u, "") : s,
  );
  return { field, value };
}
export async function geometry(
  s: Spatial,
  v: VectorPage,
  sheet: Sheet,
  points: Occ[],
  texts: Link[],
  emit: Emit,
  signal: AbortSignal,
) {
  const limit = () => {
      s.limited = true;
    },
    grid = new Grid<Segment>(v.width, v.height, limit),
    objects = new Grid<Occ>(v.width, v.height, limit),
    owners = new Map<string, Occ[]>(),
    data = new Map<string, Decoded>(),
    segments = new Map<string, Segment[]>();
  const format = (l: Segment) => ({
    id: l.id,
    start: normalized(v, l.edge[0]),
    end: normalized(v, l.edge[1]),
  });
  const tol = (a: P, b: P) => {
    const c = validScale(
      sheet.vector?.calibrations ?? [],
      boxOf(normalized(v, a), normalized(v, b)),
    );
    return c?.scale &&
      !sheet.vector?.comparisons.some(
        (r) => r.calibration === c.id && r.conflict,
      )
      ? c
      : undefined;
  };
  const epsilon = (a: P, b: P) => {
    if (!s.metres) return s.tolerance;
    const scale = tol(a, b)?.scale;
    return s.metres && scale ? Math.min(10, s.metres / scale) : s.tolerance;
  };
  const pause = async () => {
    await new Promise((r) => setTimeout(r, 0));
    signal.throwIfAborted();
  };
  for (const o of points)
    for (const id of o.shapes) {
      const list = owners.get(id) ?? [];
      list.push(o);
      owners.set(id, list);
    }
  let n = 0,
    budget = 1500000;
  for (const [i, shape] of v.shapes.entries()) {
    if (i % 500 === 0) await pause();
    if (shape.masked || sheet.vector?.reviews[shape.id] === "rejected")
      continue;
    const d = decode(shape);
    if (!inView(v, shape, d)) continue;
    const list: Segment[] = [];
    for (const part of d.parts)
      for (const edge of edges(part.points)) {
        const length = distance(...edge);
        if (!length) continue;
        const seg = { id: shape.id + "/" + list.length, edge, length };
        list.push(seg);
        if (!part.curves) grid.add(rect(...edge), seg);
        if (++n > 75000) {
          limit();
          return;
        }
      }
    if (owners.has(shape.id)) {
      data.set(shape.id, d);
      segments.set(shape.id, list);
      for (const o of owners.get(shape.id)!) objects.add(d.bounds, o);
    }
  }
  let batch = 0;
  for (const [id, d] of data) {
    if (++batch % 50 === 0) await pause();
    const b = d.bounds;
    for (const x of owners.get(id)!)
      for (const y of objects.query(
        rect([b.x, b.y], [b.right, b.bottom], 10),
      )) {
        if (x.id >= y.id || x.view !== y.view || x.instance === y.instance)
          continue;
        for (const other of y.shapes) {
          const f = data.get(other);
          if (!f || other === id) continue;
          const seen = new Set<Kind>(),
            add = (k: Kind, l: Segment, r: Segment, reverse = false) => {
              if (seen.has(k)) return;
              seen.add(k);
              const a = reverse ? y : x;
              emit(
                a,
                reverse ? x : y,
                k,
                {
                  ...evidence(a, "Vector", id + " ↔ " + other),
                  lines: [format(l), format(r)],
                },
                0.66,
              );
            };
          const left = segments.get(id)!,
            right = segments.get(other)!;
          if (!left.length || !right?.length) continue;
          for (const l of left)
            for (const r of right) {
              if (--budget < 0) {
                limit();
                return;
              }
              const t = epsilon(l.edge[0], r.edge[0]),
                k = relation(l.edge, r.edge, t);
              const sep = Math.min(
                ...l.edge.map((p) => gap(p, r.edge)),
                ...r.edge.map((p) => gap(p, l.edge)),
              );
              if (k === "intersection") {
                const end = [
                  ...l.edge.map((p) => gap(p, r.edge)),
                  ...r.edge.map((p) => gap(p, l.edge)),
                ].some((z) => z < 1e-7);
                add(end ? "touch" : "intersection", l, r);
              } else if (k === "connected") add(k, l, r);
              else if (k === "duplicate" || k === "overlap")
                add("overlap", l, r);
              else if (sep <= t) add("adjacent", l, r);
              else if (k === "gap" || sep <= 3 * t) add("separated", l, r);
              if (
                k === "parallel" &&
                sep <= Math.max(3 * t, Math.min(l.length, r.length))
              )
                add("parallel", l, r);
              if (normal(l, r) && sep <= t) add("perpendicular", l, r);
            }
          if (
            !["touch", "intersection", "connected", "overlap"].some((k) =>
              seen.has(k as Kind),
            )
          ) {
            const encloses = (outer: Decoded, inner: Decoded) =>
              outer.parts.length === 1 &&
              outer.parts[0]!.closed &&
              inner.parts.every((p) =>
                p.points.every((q) => contains(outer.parts[0]!.points, q)),
              );
            if (encloses(d, f)) add("contains", left[0]!, right[0]!);
            else if (encloses(f, d)) add("contains", left[0]!, right[0]!, true);
          }
        }
      }
  }
  const nearby = (p: P, t: number) =>
    grid.query(rect(p, p, t)).filter((l) => gap(p, l.edge) <= t);
  const anchored = (p: P, t: number) =>
    objects
      .query(rect(p, p, t))
      .filter((o) =>
        o.shapes.some((id) =>
          segments.get(id)?.some((l) => gap(p, l.edge) <= t),
        ),
      );
  for (const [i, m] of texts.entries()) {
    if (i % 250 === 0) await pause();
    const { field, value } = dimension(m.text),
      role = information(m.text);
    if (
      !value &&
      role !== "axis" &&
      role !== "level" &&
      !/^[\p{L}]{1,6}[-.]?\d{1,5}$/u.test(m.text.trim())
    )
      continue;
    const p = sheetPoint(v, m),
      t = epsilon(p, p);
    for (const l of nearby(p, Math.max(8, t)).slice(0, 12)) {
      if ((budget -= 100) < 0) {
        limit();
        return;
      }
      if (l.length < 4 * t) continue;
      const [a, b] = l.edge,
        at = nearby(a, t),
        bt = nearby(b, t);
      const proof = (o: Occ, parts: Segment[]) => ({
        ...evidence(o, m.origin + " + Vector", m.text),
        x: m.x,
        y: m.y,
        lines: parts.map(format),
      });
      if (!value) {
        const start = distance(p, a) < distance(p, b) ? a : b,
          end = start === a ? b : a;
        if (distance(p, start) > 12) continue;
        const wings = (end === a ? at : bt).filter(
          (r) =>
            r.length < l.length * 0.4 &&
            !normal(l, r) &&
            r.edge.some((q) => distance(end, q) <= t) &&
            r.edge.some((q) => dot([end, q], [end, start]) > 0),
        );
        const axis = role === "axis",
          level = role === "level";
        if (!axis && !level && wings.length < 2) continue;
        for (const o of axis
          ? objects
              .query(rect(a, b, t))
              .filter((o) =>
                o.shapes.some((id) =>
                  segments
                    .get(id)
                    ?.some((r) =>
                      ["connected", "intersection", "overlap"].includes(
                        relation(r.edge, l.edge, t) ?? "",
                      ),
                    ),
                ),
              )
          : anchored(end, t)) {
          emit(
            o,
            null,
            axis ? "axis" : level ? "level" : "leader",
            proof(o, [l, ...wings.slice(0, 2)]),
            0.53,
            !m.trusted,
          );
        }
        continue;
      }
      const ext = (rows: Segment[]) =>
        rows.filter((r) => normal(l, r) && r.length > t);
      const u = ext(at),
        w = ext(bt);
      if (!u.length || !w.length) continue;
      const chain = [...at, ...bt].some(
        (r) =>
          r !== l &&
          Math.abs(dot(r.edge, l.edge)) > 0.9999 * r.length * l.length &&
          relation(r.edge, l.edge, t) === "connected",
      );
      const interior = grid
        .query(rect(a, b))
        .filter(
          (r) =>
            normal(l, r) &&
            relation(r.edge, l.edge, t) === "intersection" &&
            gap(a, r.edge) > t &&
            gap(b, r.edge) > t,
        );
      const c = tol(a, b),
        measured = c?.scale ? c.scale * l.length : null;
      for (const left of u.slice(0, 3))
        for (const right of w.slice(0, 3)) {
          const far = (r: Segment, q: P) =>
            distance(q, r.edge[0]) > distance(q, r.edge[1])
              ? r.edge[0]
              : r.edge[1];
          const pa = far(left, a),
            pb = far(right, b),
            targets = new Set(anchored(pb, t));
          for (const o of anchored(pa, t)) {
            if (!targets.has(o) || o.shapes.includes(l.id.split("/")[0]!))
              continue;
            const part = o.shapes.some((id) =>
              segments
                .get(id)
                ?.some((r) =>
                  r.edge.some(
                    (q) =>
                      dot([a, q], l.edge) < -t * l.length ||
                      dot([b, q], l.edge) > t * l.length,
                  ),
                ),
            );
            emit(
              o,
              null,
              "dimension",
              {
                ...proof(o, [l, left, right]),
                field,
                scope: interior.length
                  ? "overall"
                  : chain
                    ? "chain"
                    : part
                      ? "partial"
                      : "single",
                written: value,
                measured,
                calibration: c?.id ?? null,
              },
              0.7,
              !m.trusted ||
                !!(
                  measured !== null &&
                  c?.scale &&
                  Math.abs(measured - value) > t * c.scale
                ),
            );
          }
        }
    }
  }
}
