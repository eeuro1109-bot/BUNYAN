import { validatePolygon, D } from "@bunyan/clearing";
import { inside } from "../vector/model.ts";
import { fields, type Element } from "../schema.ts";
import { result, type Context } from "./registry.ts";
import { geometryFields } from "../requirements.ts";
const pass = () => result("Passed");
export function dimensions({ e }: Context) {
  for (const k of fields) {
    const n = e.dimensions_m[k];
    if (n !== null && (!Number.isFinite(n) || n <= 0))
      return result("Critical", k);
  }
  for (const k of geometryFields(e)) {
    const v = e.additional_properties[k];
    if (
      v == null ||
      !/(?:M[23]?|HV)$|^(?:ground|rockTop|rockBottom|existing|design|invert|endInvert|endGround|occupied|wall|bedding|stepCount|slopeX|slopeY)$/.test(
        k,
      )
    )
      continue;
    const n = Number(v);
    if (
      !String(v).trim() ||
      !Number.isFinite(n) ||
      typeof v === "boolean" ||
      !/^([-+]?\d+(\.\d+)?|[-+]?\.\d+)$/.test(String(v).trim())
    )
      return result("Error", k);
    if (
      /^work(Left|Right|Front|Back)M$|HV$|^(occupied|wall|bedding|voidVolumeM3|landingVolumeM3)$/.test(
        k,
      )
        ? n < 0
        : /M[23]?$/.test(k)
          ? n <= 0
          : k === "stepCount" && (!Number.isSafeInteger(n) || n < 1)
    )
      return result("Error", k);
  }
  return fields.some((k) => e.dimensions_m[k] != null)
    ? pass()
    : result("NotEvaluated", "dimensions_m");
}
const shapes = new WeakMap<Element["geometry"], ReturnType<typeof result>>();
export function geometry({ e }: Context) {
  const g = e.geometry;
  if (!g.coordinates.length && !g.segments.length)
    return result("NotApplicable");
  const prior = shapes.get(g);
  const open =
    e.library_item_id === "strip" ||
    /^(path|polyline|line|مسار)$/iu.test(g.shape ?? "");
  if (prior && !open) return prior;
  const chain = g.segments,
    points = g.coordinates.length ? g.coordinates : chain.map((x) => x[0]);
  const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];
  if (
    chain.some(
      ([p, q], i) =>
        same(p, q) ||
        (i > 0 && !same(chain[i - 1]![1], p)) ||
        (g.coordinates.length &&
          (!points[i] ||
            !same(p, points[i]!) ||
            !same(q, points[i + 1] ?? points[0]!))),
    )
  )
    return result("Error", "segments");
  if (open)
    return (g.coordinates.length && points.length < 2) ||
      points.some((p, i) => i && same(points[i - 1]!, p))
      ? result("Error", "path")
      : pass();
  if (chain.length && !same(chain.at(-1)![1], chain[0]![0]))
    return result("Error", "open_boundary");
  if (points.length > 500) return result("NotEvaluated", "polygon_limit");
  let out = pass();
  try {
    validatePolygon([...points]);
  } catch {
    out = result("Critical", "polygon");
  }
  shapes.set(g, out);
  return out;
}
export function openings({ e }: Context) {
  if (!e.openings.length) return result("NotApplicable");
  const { length, width, height } = e.dimensions_m;
  const slab = /slab|سقف|سقوف/iu.test(
    [e.element_type, e.additional_properties.variant].join(" "),
  );
  const h = slab ? width : height;
  if (!length || !h || !e.count) return result("Error", "opening_bounds");
  const bounds: {
    copy: number;
    x: InstanceType<typeof D>;
    y: InstanceType<typeof D>;
    right: InstanceType<typeof D>;
    top: InstanceType<typeof D>;
  }[] = [];
  let total = new D(0);
  for (const o of e.openings) {
    if (!o.width || !o.height || !o.count || o.width > length || o.height > h)
      return result("Error", "opening_bounds");
    const copy = o.copy ?? (e.count === 1 ? 1 : null);
    if (o.x == null || o.y == null || !copy || copy > e.count || o.count !== 1)
      return result("Error", "opening_position");
    const x = new D(o.x),
      y = new D(o.y),
      right = x.plus(o.width),
      top = y.plus(o.height);
    if (right.gt(length) || top.gt(h)) return result("Error", "opening_bounds");
    if (
      bounds.some(
        (b) =>
          b.copy === copy &&
          x.lt(b.right) &&
          right.gt(b.x) &&
          y.lt(b.top) &&
          top.gt(b.y),
      )
    )
      return result("Error", "opening_overlap");
    bounds.push({ copy, x, y, right, top });
    total = total.add(new D(o.width).mul(o.height).mul(o.count));
  }
  return total.gt(new D(length).mul(h).mul(e.count))
    ? result("Error", "opening_area")
    : pass();
}
export function calibration({ a, e }: Context) {
  const measured = e.field_evidence.filter(
    (f) =>
      f.method === "measured" &&
      !e.field_evidence.some(
        (x) => x.field === f.field && x.method === "manual",
      ),
  );
  if (!measured.length) return result("NotApplicable");
  for (const f of measured) {
    const profile = a.sheets?.find((s) => s.page === f.page)?.vector;
    const applicable =
      profile?.calibrations.filter((c) => inside(c.area, f)) ?? [];
    const c = applicable[0];
    if (
      !f.quote ||
      applicable.length !== 1 ||
      !c?.scale ||
      c.nts ||
      c.conflicts.length ||
      !c.check ||
      profile?.comparisons.some((x) => x.calibration === c.id && x.conflict)
    )
      return result("Error", "calibration", f);
  }
  return pass();
}
export function chains({ e, links, spatial, a }: Context) {
  const dims = links.filter(
    (x) => x.kind === "dimension" && x.review !== "rejected",
  );
  if (!dims.length) return result("NotApplicable");
  let checked = false,
    unavailable = false;
  for (const { proof: p } of dims) {
    const v = spatial?.views.find((x) => x.id === p.view);
    const point = v ? { page: v.page, x: p.x, y: p.y } : undefined;
    if (p.measured !== null) {
      const c = a.sheets
        ?.find((x) => x.id === v?.sheet)
        ?.vector?.calibrations.find((x) => x.id === p.calibration);
      if (
        !c?.scale ||
        !c.check ||
        c.nts ||
        c.conflicts.length ||
        p.written == null
      ) {
        unavailable = true;
        continue;
      }
      checked = true;
      if (!new D(p.written).eq(p.measured))
        return result(
          "Warning",
          p.written + " m ↔ " + p.measured + " m",
          point,
        );
    }
    if (p.scope !== "overall" || p.written == null) continue;
    const parts = dims
      .map((x) => x.proof)
      .filter(
        (q) =>
          q.view === p.view &&
          q.field === p.field &&
          ["partial", "chain"].includes(q.scope ?? "") &&
          q.written !== null &&
          q.lines[0],
      );
    const overall = p.lines[0];
    if (!overall || !parts.length || parts.length > 500) {
      unavailable = true;
      continue;
    }
    const { start, end } = overall,
      dx = end.x - start.x,
      dy = end.y - start.y,
      den = dx * dx + dy * dy;
    if (!den) {
      unavailable = true;
      continue;
    }
    const offset = (v: typeof start) =>
      ((v.x - start.x) * dx + (v.y - start.y) * dy) / den;
    const segments = parts
      .map((q) => {
        const l = q.lines[0]!,
          u = offset(l.start),
          v = offset(l.end);
        return {
          lo: Math.min(u, v),
          hi: Math.max(u, v),
          value: q.written!,
          parallel:
            Math.abs((l.end.x - l.start.x) * dy - (l.end.y - l.start.y) * dx) <
            1e-10,
        };
      })
      .sort((x, y) => x.lo - y.lo);
    if (
      segments.some(
        (x, i) =>
          !x.parallel ||
          x.lo >= x.hi ||
          Math.abs(x.lo - (segments[i - 1]?.hi ?? 0)) > 1e-8,
      ) ||
      Math.abs(segments.at(-1)!.hi - 1) > 1e-8
    ) {
      unavailable = true;
      continue;
    }
    checked = true;
    const sum = segments.reduce((n, x) => n.add(x.value), new D(0));
    if (!sum.eq(p.written))
      return result("Error", sum.toFixed() + " m ↔ " + p.written + " m", point);
  }
  return unavailable || !checked
    ? result("NotEvaluated", "chain_evidence")
    : pass();
}
