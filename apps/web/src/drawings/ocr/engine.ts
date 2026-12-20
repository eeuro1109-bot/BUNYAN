import { regionCache, type RecordSet } from "../archive.ts";
import { grid, type Work } from "../engineering-vision.ts";
import { numbers } from "../observations.ts";
import { titleBlock, type Mark, type Reader } from "../reader.ts";
import {
  ocrBatch,
  type Analysis,
  type OCRWord,
  type Box,
  type Region,
} from "../schema.ts";
import { observations } from "../schedules.ts";
import { resolve } from "../resolution.ts";
import { prepare, type Point } from "./image.ts";
import type { OCRProvider } from "./provider.ts";

export type Options = {
  page?: number;
  rotation: number | null;
  enhance: boolean;
  corners: Point[];
  region?: Box;
};
const full = { x: 0, y: 0, w: 1, h: 1 };
const clean = (s: string) =>
  numbers(s.normalize("NFC"))
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/gu, " ")
    .trim();
const readable = (s: string) =>
  /[\p{L}\d٠-٩۰-۹]/u.test(s) && !/[�\u0000-\u0008\ue000-\uf8ff]/u.test(s);
const overlap = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
    h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
};
export function envelope(points: Point[]) {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y),
    x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
function mask(canvas: HTMLCanvasElement, b: Box, marks: Mark[]) {
  const ctx = canvas.getContext("2d")!,
    { width: w, height: h } = canvas;
  ctx.fillStyle = "white";
  for (const m of marks) {
    const r = m.bounds;
    if (!r || !readable(m.text) || !overlap(b, r)) continue;
    ctx.fillRect(
      ((r.x - b.x) * w) / b.w,
      ((r.y - b.y) * h) / b.h,
      (r.w * w) / b.w,
      (r.h * h) / b.h,
    );
  }
  const a = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < a.length; i += 4)
    if (a[i + 3]! > 32 && Math.min(a[i]!, a[i + 1]!, a[i + 2]!) < 230)
      return false;
  return true;
}

// Index by normalized sheet location, never by text alone (repeated dimensions are common).
function combine(words: OCRWord[], pdf: Mark[], a: Analysis, page: number) {
  const bins = new Map<number, OCRWord[]>(),
    result: OCRWord[] = [];
  const sources = pdf
    .filter((m) => m.bounds && readable(m.text))
    .map((m) => ({ box: m.bounds!, text: clean(m.text), name: "PDF" }));
  const vision = a.extracted_elements
    .flatMap((e) => e.field_evidence)
    .filter((f) => f.page === page && f.origin === "vision" && f.quote);
  for (const w of words) {
    const b = w.box,
      near = new Set<OCRWord>(),
      keys: number[] = [];
    for (let i = Math.floor(b.x * 64); i <= Math.floor((b.x + b.w) * 64); i++)
      for (
        let j = Math.floor(b.y * 64);
        j <= Math.floor((b.y + b.h) * 64);
        j++
      ) {
        const k = i * 65 + j;
        keys.push(k);
        for (const v of bins.get(k) ?? []) near.add(v);
      }
    let duplicate = false;
    for (const v of near) {
      if (overlap(b, v.box) < 0.6) continue;
      if (w.normalized === v.normalized) {
        duplicate = true;
        break;
      }
      w.conflict = v.normalized;
      v.conflict = w.normalized;
    }
    if (duplicate) continue;
    const pdfHit = sources.find((m) => overlap(b, m.box) > 0.55);
    if (
      pdfHit &&
      w.normalized &&
      !pdfHit.text.split(" ").includes(w.normalized)
    )
      w.conflict = ("PDF · " + pdfHit.text).slice(0, 3000);
    const seen = vision.find(
      (f) => f.x >= b.x && f.x <= b.x + b.w && f.y >= b.y && f.y <= b.y + b.h,
    );
    if (
      seen &&
      w.normalized &&
      !clean(seen.quote!).split(" ").includes(w.normalized)
    )
      w.conflict = ("Vision · " + seen.quote).slice(0, 3000);
    for (const key of keys) {
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key)!.push(w);
    }
    result.push(w);
  }
  return result;
}
export async function scanOCR(
  row: RecordSet,
  reader: Reader,
  provider: OCRProvider,
  opt: Options,
  signal: AbortSignal,
  progress: (work: Work) => void,
) {
  if (!provider.local) throw Error("Consent required");
  const a = structuredClone(row.data),
    cache = regionCache(row, signal);
  let cached = 0,
    totalWords = 0;
  for (const sheet of a.sheets ?? []) {
    const page = sheet.page;
    if (opt.page && page !== opt.page) continue;
    signal.throwIfAborted();
    const { width, height, pdf } = await reader.extent(page);
    const marks = a.page_index?.find((p) => p.page === page)?.marks ?? [];
    const smart = !opt.page;
    const raster =
      smart && reader.hasRaster
        ? await reader.hasRaster(page).catch(() => true)
        : true;
    const scale = pdf ? 300 / 72 : 1;
    const tiles = grid(width * scale, height * scale, [], marks);
    const selected = opt.corners.length ? envelope(opt.corners) : opt.region;
    const areas = selected
      ? [
          {
            id:
              "R" + [selected.x, selected.y, selected.w, selected.h].join("-"),
            box: selected,
          },
        ]
      : tiles.length
        ? tiles
        : [{ id: "P", box: full }];
    const previous = sheet.ocr;
    const regions: Region[] = previous?.regions.slice() ?? [],
      words = previous?.words.slice() ?? [];
    for (const [i, { box, id }] of areas.entries()) {
      progress({
        page,
        index: i + 1,
        total: areas.length,
        id: "OCR " + id,
        cached,
      });
      signal.throwIfAborted();
      const region: Region = {
        box,
        id,
        state: "skipped",
        kind: selected ? "focus" : "tile",
        confidence: null,
      };
      const prev = regions.findIndex((r) => r.id === id);
      if (prev === -1) regions.push(region);
      else if (!smart) regions[prev] = region;
      const local = marks.filter(
        (m) =>
          m.x >= box.x &&
          m.x <= box.x + box.w &&
          m.y >= box.y &&
          m.y <= box.y + box.h,
      );
      if (
        smart &&
        !raster &&
        local.length &&
        local.every((m) => readable(m.text))
      )
        continue;
      const key = JSON.stringify([
        "ocr4.1",
        reader.cad ? [...reader.cad.hide] : null,
        provider.id,
        page,
        box,
        opt.rotation,
        opt.enhance,
        opt.corners,
        smart,
      ]);
      let batch = smart
        ? await cache.get(key, (x) => ocrBatch.parse(x))
        : undefined;
      if (batch) {
        cached++;
        region.state = "cached";
      } else {
        const canvas = document.createElement("canvas");
        try {
          await reader.crop(
            canvas,
            page,
            box,
            Math.min(
              2700,
              Math.max(
                1200,
                Math.ceil(Math.max(width * box.w, height * box.h) * scale),
              ),
            ),
            signal,
          );
          if (smart && mask(canvas, box, marks)) continue;
          const prepared = prepare(
            canvas,
            box,
            opt.rotation,
            opt.corners,
            opt.enhance,
          );
          try {
            const tokens = await provider.read(prepared.image, signal);
            batch = [];
            for (const token of tokens) {
              const b = prepared.locate(token);
              if (!(b.w > 0 && b.h > 0)) continue;
              batch.push({
                file_id: a.drawing.id!,
                page,
                region_id: id,
                origin: "ocr",
                raw: token.raw,
                normalized: token.raw ? clean(token.raw) || null : null,
                box: b,
                angle: prepared.angle,
                direction: token.direction,
                line: token.line,
                confidence: token.confidence,
                review: "pending",
                conflict: null,
              });
            }
            batch = ocrBatch.parse(batch);
            region.state = "done";
            if (smart)
              await cache.put(key, batch).catch(() => signal.throwIfAborted());
          } finally {
            prepared.image.width = 0;
          }
        } finally {
          canvas.width = 0;
        }
      }
      if (prev !== -1) regions[prev] = region;
      // Replace unreviewed readings of this region only after successful recognition.
      if (region.state === "done" || region.state === "cached") {
        const keep = words.filter(
          (w) => w.region_id !== id || w.review !== "pending",
        );
        words.length = 0;
        for (const w of keep) words.push(w);
      }
      // Keep decisions from the earlier revision. A different reading remains a conflict.
      const lastLine = words.reduce(
        (n, w) => (w.region_id === id ? Math.max(n, w.line) : n),
        0,
      );
      for (const word of batch)
        words.push({ ...word, line: lastLine + word.line });
      if (words.length > 100000) throw Error("OCR limit");
    }
    sheet.ocr = {
      engine: provider.id,
      regions,
      words: combine(words, marks, a, page),
    };
    totalWords += sheet.ocr.words.length;
    if (totalWords > 150000) throw Error("OCR limit");
  }
  signal.throwIfAborted();
  return a;
}

// A withdrawn transcription invalidates its dependent fields, never an unrelated item.
export function reviewOCR(
  a: Analysis,
  page: number,
  decisions: Map<number, OCRWord["review"]>,
) {
  const ocr = a.sheets!.find((s) => s.page === page)!.ocr!;
  const withdrawn = new Set<string>();
  for (const [index, status] of decisions) {
    const word = ocr.words[index]!;
    if (word.review === "confirmed" && status !== "confirmed")
      withdrawn.add(word.region_id + ":" + word.line);
    word.review = status;
  }
  if (withdrawn.size)
    for (const e of a.extracted_elements) {
      const fields = e.field_evidence
        .filter(
          (f) =>
            f.origin === "ocr" &&
            f.page === page &&
            withdrawn.has(f.region_id + ":" + f.ocr_line),
        )
        .map((f) => f.field);
      if (!fields.length) continue;
      if (e.calculation_status === "transferred") throw Error("BOQ");
      e.conflicting_fields = [
        ...new Set([...(e.conflicting_fields ?? []), ...fields]),
      ];
      e.review_status = "pending";
      e.calculation_status = "pending";
    }
  return mergeReviewed(a, page);
}

// Only reviewed transcriptions enter semantic resolution. Elements still need engineering approval.
export function mergeReviewed(a: Analysis, page: number) {
  const sheet = a.sheets!.find((s) => s.page === page)!;
  const pdf = a.page_index?.find((p) => p.page === page)?.marks ?? [];
  const all = sheet.ocr!.words;
  const lineId = (w: OCRWord) => w.region_id + "-" + w.line;
  const pendingLines = new Set(
    all.filter((w) => w.review === "pending").map(lineId),
  );
  const accepted = all.filter(
    (w) =>
      !pendingLines.has(lineId(w)) && w.review === "confirmed" && w.normalized,
  );
  const words = accepted.filter(
    (w) =>
      w.review === "confirmed" &&
      w.normalized &&
      !pdf.some(
        (m) =>
          m.bounds &&
          overlap(w.box, m.bounds) > 0.55 &&
          clean(m.text).split(" ").includes(w.normalized!),
      ),
  );
  const byPosition = new Map<string, OCRWord>();
  const lines = new Map<string, OCRWord[]>();
  for (const w of words) {
    const id = lineId(w);
    if (!lines.has(id)) lines.set(id, []);
    lines.get(id)!.push(w);
  }
  const marks: Mark[] = [];
  for (const line of lines.values()) {
    const first = line[0]!,
      text = line.map((w) => w.normalized).join(" ");
    const title = titleBlock([
      { x: first.box.x, y: first.box.y, page, text, kind: "ocr" },
    ]);
    for (const [field, value] of Object.entries(title)) {
      const meta = (a.drawing_evidence ??= []);
      if (
        meta.length < 1000 &&
        !meta.some(
          (m) => m.page === page && m.field === field && m.quote === text,
        )
      )
        meta.push({
          field,
          quote: text.slice(0, 3000),
          method: "written",
          x: first.box.x,
          y: first.box.y,
          page,
          origin: "ocr",
          file_id: first.file_id,
          region_id: first.region_id,
          region_box: envelope(
            line.flatMap(({ box: b }) => [b, { x: b.x + b.w, y: b.y + b.h }]),
          ),
          confidence: first.confidence,
        });
      const mapping: Record<string, "number" | "revision" | "floor" | "unit"> =
        {
          sheet_number: "number",
          revision: "revision",
          floor_level: "floor",
          original_unit: "unit",
        };
      const target = mapping[field];
      if (target && sheet[target] && sheet[target] !== value) {
        const msg =
          "OCR · p" +
          page +
          " · " +
          field +
          " · " +
          sheet[target] +
          " / " +
          value;
        if (!a.project_report.dimension_conflicts.includes(msg))
          a.project_report.dimension_conflicts.push(msg);
      } else if (target) Object.assign(sheet, { [target]: value });
      if (
        a.sheets!.length === 1 &&
        !a.drawing[field as keyof Analysis["drawing"]]
      )
        Object.assign(a.drawing, { [field]: value });
    }
    if (Object.keys(title).length) continue;
    // The schedule parser sorts cells by increasing X. Preserve reading order
    // for a rotated baseline or an RTL run instead of reversing its tokens.
    if (
      Math.abs(first.angle) > 15 ||
      line.some((w) => w.direction === "rtl" && /[ء-ي]/u.test(w.raw ?? ""))
    ) {
      const { x, y } = first.box;
      marks.push({ page, x, y, text, kind: "ocr" });
      byPosition.set(x + ":" + y, first);
      continue;
    }
    for (const w of line) {
      const x = w.box.x,
        y = Math.min(1, first.box.y + first.box.h);
      marks.push({ page, x, y, text: w.normalized!, kind: "ocr" });
      byPosition.set(x + ":" + y, w);
    }
  }
  if (!marks.length) return a;
  const pending = observations([...pdf, ...marks]).result.filter((e) => {
    let used = false;
    for (const f of e.field_evidence) {
      const w = byPosition.get(f.x + ":" + f.y);
      f.file_id = a.drawing.id;
      f.origin = w ? "ocr" : a.cad ? "cad" : "pdf";
      if (!w) continue;
      used = true;
      f.region_id = w.region_id;
      f.region_box = w.box;
      f.ocr_line = w.line;
      f.confidence = w.confidence;
    }
    return used;
  });
  for (const e of pending) {
    if (!e.floor_level && sheet.floor) {
      const f = a.drawing_evidence?.find(
        (f) =>
          f.page === page &&
          f.field === "floor_level" &&
          f.quote?.includes(sheet.floor!),
      );
      if (f && e.field_evidence.length < 500) {
        e.floor_level = sheet.floor;
        e.field_evidence.push(f);
      }
    }
  }
  if (pending.length) resolve(a, pending, marks);
  return a;
}
