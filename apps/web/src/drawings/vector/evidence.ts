import type { Analysis } from "../schema.ts";
import { numbers } from "../observations.ts";
import {
  distance,
  inside,
  normalized,
  sheetPoint,
  type Area,
  type Calibration,
  type Pin,
  type Reference,
  type Shape,
  type Sheet,
  type VectorPage,
} from "./model.ts";
import { decode, type Decoded } from "./path.ts";
import { inspect } from "./geometry.ts";
export const full = { x: 0, y: 0, w: 1, h: 1 };
export type Link = Pin & {
  text: string;
  origin: string;
  region: string;
  trusted: boolean;
};
export function sources(a: Analysis, s: Sheet) {
  const out: Link[] = [],
    seen = new Set<string>();
  function add(p: Pin, text: string, origin: string, trusted = true) {
    const key = JSON.stringify([origin, p.x, p.y, text]);
    if (seen.has(key)) return;
    seen.add(key);
    const areas =
      s.regions?.filter(
        (r) => !["overview", "tile"].includes(r.kind) && inside(r.box, p),
      ) ?? [];
    out.push({
      x: p.x,
      y: p.y,
      text,
      origin,
      trusted,
      region: areas.length === 1 ? areas[0]!.id : "P",
    });
  }
  for (const m of a.page_index?.find((i) => i.page === s.page)?.marks ?? [])
    add(m, m.text, a.cad ? "CAD" : "PDF");
  const lines = new Map<string, NonNullable<Sheet["ocr"]>["words"]>();
  for (const w of s.ocr?.words ?? []) {
    if (w.review === "rejected" || !w.raw) continue;
    const key = w.region_id + "-" + w.line;
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key)!.push(w);
  }
  for (const line of lines.values())
    add(
      line[0]!.box,
      line.map((w) => w.raw).join(" "),
      "OCR",
      line.every((w) => w.review === "confirmed"),
    );
  for (const f of [
    ...(a.drawing_evidence ?? []),
    ...a.extracted_elements.flatMap((e) => e.field_evidence),
  ]) {
    if (f.page === s.page && f.origin === "vision" && f.quote)
      add(f, f.quote, "Vision", false);
  }
  return out;
}
// Only an explicit unit and a single length are eligible for manual association.
export function writtenLength(text: string) {
  const m = numbers(text)
    .trim()
    .match(
      /^(?:(?:L|length|width|height|طول|عرض|ارتفاع)\s*[:=]?\s*)?(\d+(?:\.\d+)?)\s*(mm|cm|m|ملم|مم|سم|م)$/iu,
    );
  if (!m) return;
  const metres =
    +m[1]! /
    (/^(mm|ملم|مم)$/iu.test(m[2]!)
      ? 1000
      : /^(cm|سم)$/iu.test(m[2]!)
        ? 100
        : 1);
  return Number.isFinite(metres) && metres > 0 ? metres : undefined;
}
export function scales(links: Link[]) {
  return links.flatMap((link) => {
    const t = numbers(link.text);
    if (
      /\b(?:N\.?\s*T\.?\s*S\.?|not to scale)\b|بدون مقياس|ليس بمقياس|غير مرسوم بمقياس/iu.test(
        t,
      )
    )
      return [{ ...link, ratio: 0 }];
    const m = t.match(
      /(?:^\s*|(?:scale|مقياس(?: الرسم)?)\s*[:=]?\s*)(\d+(?:\.\d+)?)\s*[:：]\s*(\d+(?:\.\d+)?)(?=\s|$)/iu,
    );
    if (!m || !(+m[1]! > 0 && +m[2]! > 0)) return [];
    return [{ ...link, ratio: +m[2]! / +m[1]! }];
  });
}
export const span = (v: VectorPage, r: Pick<Reference, "a" | "b">) =>
  distance(sheetPoint(v, r.a), sheetPoint(v, r.b));
export function calibrate(
  v: VectorPage,
  area: Area,
  ref: Reference,
  check: Reference | null,
  notes: ReturnType<typeof scales>,
  nts: boolean,
  tolerance: number,
): Calibration {
  const conflicts: string[] = [];
  for (const r of [ref, check]) {
    if (!r) continue;
    if (
      !inside(area, r.a) ||
      !inside(area, r.b) ||
      span(v, r) < 0.01 ||
      !Number.isFinite(r.metres) ||
      r.metres <= 0 ||
      !r.source.trim()
    )
      throw Error("Review");
  }
  const factor = ref.metres / span(v, ref);
  if (!Number.isFinite(factor) || factor <= 0) throw Error("Review");
  for (const note of notes.filter((n) => inside(area, n))) {
    if (!note.ratio) nts = true;
    else if (
      v.source === "pdf-vector" &&
      Math.abs((note.ratio * 0.0254) / 72 - factor) * span(v, ref) >
        (tolerance + 1e-8) * factor
    )
      conflicts.push(note.origin + " · " + note.text.slice(0, 160));
  }
  if (
    check &&
    Math.abs(span(v, check) * factor - check.metres) >
      (tolerance + 1e-8) * factor
  )
    conflicts.push(
      check.source +
        " · " +
        check.metres +
        " m ↔ " +
        span(v, check) * factor +
        " m",
    );
  return {
    area,
    reference: ref,
    id: crypto.randomUUID(),
    check,
    nts,
    scale: nts || conflicts.length ? null : factor,
    conflicts: [...new Set(conflicts)].slice(0, 30),
  };
}
export function validScale(calibrations: Calibration[], bounds: Area) {
  const touches = calibrations.filter(
    ({ area: a }) =>
      a.x <= bounds.x + bounds.w &&
      a.x + a.w >= bounds.x &&
      a.y <= bounds.y + bounds.h &&
      a.y + a.h >= bounds.y,
  );
  const c = touches[0];
  if (
    !c ||
    touches.length !== 1 ||
    !c.scale ||
    c.nts ||
    c.conflicts.length ||
    !inside(c.area, bounds) ||
    !inside(c.area, { x: bounds.x + bounds.w, y: bounds.y + bounds.h })
  )
    return;
  return c;
}
export function boxOf(a: Pin, b: Pin): Area {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}
// Enrich a source shape on demand. Nearby text is evidence for review, never a dimension assignment.
export function describe(
  v: VectorPage,
  s: Sheet,
  shape: Shape,
  links: Link[],
  d: Decoded = decode(shape),
) {
  const { x, y, right, bottom } = d.bounds;
  const box = boxOf(normalized(v, [x, y]), normalized(v, [right, bottom]));
  const info = inspect(shape, d);
  const regions =
    s.regions
      ?.filter(
        (r) =>
          inside(r.box, box) &&
          inside(r.box, { x: box.x + box.w, y: box.y + box.h }),
      )
      .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h) ?? [];
  const region = regions[0],
    scope = region?.box ?? full;
  const nearby = links.filter((l) => {
    const [u, w] = sheetPoint(v, l);
    return u >= x - 8 && u <= right + 8 && w >= y - 8 && w <= bottom + 8;
  });
  const candidates: string[] = [];
  if (info.kind === "line" && shape.dash.length) candidates.push("axis");
  if (info.kind === "line" && nearby.some((l) => /\d/.test(numbers(l.text))))
    candidates.push("dimension");
  if (info.circle || info.kind === "compound") candidates.push("symbol");
  if (info.pattern) candidates.push("pattern");
  return {
    id: [v.file, v.sheet, shape.id].join("/"),
    source: v.source,
    project: v.project,
    file: v.file,
    page: v.page,
    sheet: v.sheet,
    region: region?.id ?? "P",
    shape,
    kind: info.kind,
    box,
    local: {
      x: (box.x - scope.x) / scope.w,
      y: (box.y - scope.y) / scope.h,
      w: box.w / scope.w,
      h: box.h / scope.h,
    },
    nearby,
    candidates,
    calibration: validScale(s.vector?.calibrations ?? [], box) ?? null,
    review: s.vector?.reviews[shape.id] ?? "pending",
  };
}
