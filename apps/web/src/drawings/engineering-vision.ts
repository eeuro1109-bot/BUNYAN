import type { Analysis, Box, Layout, Position, Region } from "./schema.ts";
import type { Reader, Mark } from "./reader.ts";
import type { VisionReader } from "./vision.ts";
import { regionCache, type RecordSet } from "./archive.ts";

export type Scope = { page: number; region?: Region };
export type Work = {
  page: number;
  index: number;
  total: number;
  id: string;
  cached: number;
};
export type VisionJob = {
  reader: VisionReader;
  row: RecordSet;
  scope?: Scope;
  dpi: number;
  progress: (work: Work) => void;
  blocked?: boolean;
  storageFailed?: boolean;
};
const full = { x: 0, y: 0, w: 1, h: 1 };
const intersects = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (b: Box, p: Position) =>
  p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
function paper(width: number, height: number) {
  const a = (Math.min(width, height) * 25.4) / 72,
    b = (Math.max(width, height) * 25.4) / 72;
  const i = [
    [841, 1189],
    [594, 841],
    [420, 594],
    [297, 420],
    [210, 297],
  ].findIndex(([x, y]) => Math.abs(a - x!) < 4 && Math.abs(b - y!) < 4);
  return i < 0 ? Math.round(a) + " × " + Math.round(b) + " mm" : "A" + i;
}
function padded(b: Box) {
  const x = Math.max(0, b.x - b.w * 0.06),
    y = Math.max(0, b.y - b.h * 0.06);
  return {
    x,
    y,
    w: Math.min(1, b.x + b.w * 1.06) - x,
    h: Math.min(1, b.y + b.h * 1.06) - y,
  };
}
export function grid(
  width: number,
  height: number,
  layout: Layout[],
  marks: Mark[],
) {
  // Each crop is rendered from the source. Adjacent crops share 12% of their span.
  const spans = (pixels: number) => {
    const count = Math.min(
      10,
      Math.max(1, Math.ceil((pixels / 2350 - 0.12) / 0.88)),
    );
    const size = 1 / (1 + (count - 1) * 0.88);
    return Array.from({ length: count }, (_, i) => ({
      start: i === count - 1 ? 1 - size : i * 0.88 * size,
      size,
    }));
  };
  const xs = spans(width),
    ys = spans(height);
  if (xs.length * ys.length === 1) return [];
  return ys
    .flatMap((y, j) =>
      xs.map((x, i) => {
        const box = { x: x.start, y: y.start, w: x.size, h: y.size };
        const priority =
          layout.filter((l) => l.refine && intersects(l.box, box)).length *
            100 +
          marks.filter((m) => m.kind !== "text" && inside(box, m)).length;
        return {
          id: "T" + (j + 1) + "-" + (i + 1),
          kind: "tile" as const,
          box,
          priority,
        };
      }),
    )
    .sort((a, b) => b.priority - a.priority);
}
function remap(
  data: Analysis,
  box: Box,
  page: number,
  id: string,
  file: string,
  model: string,
) {
  const point = (p: Position) => ({
    ...p,
    page,
    x: Math.min(1, box.x + p.x * box.w),
    y: Math.min(1, box.y + p.y * box.h),
  });
  const proof = (
    f: NonNullable<Analysis["drawing_evidence"]>[number],
    confidence: number | null,
  ) => ({
    ...point(f),
    field: f.field.replace(/^dimensions_m\./, ""),
    quote: f.quote,
    method: f.method,
    confidence: f.confidence === undefined ? confidence : f.confidence,
    origin: "vision" as const,
    file_id: file,
    region_id: id,
    region_box: box,
    model,
  });
  data.drawing_evidence = (data.drawing_evidence ?? []).map((f) =>
    proof(f, null),
  );
  for (const e of data.extracted_elements) {
    e.source_references = e.source_references.map(point);
    e.field_evidence = e.field_evidence.map((f) => proof(f, e.confidence));
  }
}
export async function analyzeSheet(
  r: Reader,
  page: number,
  marks: Mark[],
  job: VisionJob,
  signal: AbortSignal,
) {
  const { reader, row, scope, dpi } = job,
    cache = regionCache(row, signal);
  const prior = row.data.sheets?.find((s) => s.page === page);
  const regions: Region[] = scope?.region ? [...(prior?.regions ?? [])] : [];
  const extent = await r.extent(page);
  const factor = extent.pdf ? dpi / 72 : 1,
    width = extent.width * factor,
    height = extent.height * factor;
  const sheetSize = extent.pdf
    ? paper(extent.width, extent.height)
    : extent.width + " × " + extent.height + " px";
  const canvas = document.createElement("canvas");
  let layout: Layout[] = [],
    aggregate: Analysis | undefined,
    cached = 0;
  const overview = { id: "P", kind: "overview" as const, box: full };
  type Target = Pick<Region, "id" | "kind" | "box">;
  const queue: Target[] = scope?.region ? [scope.region] : [overview];
  if (scope?.region)
    layout = regions
      .filter((x) => x.id.startsWith("L"))
      .map((x) => ({
        kind: x.kind as Layout["kind"],
        box: x.box,
        confidence: x.confidence,
        refine: false,
      }));
  const set = (item: Region) => {
    const i = regions.findIndex((r) => r.id === item.id);
    if (i < 0) regions.push(item);
    else regions[i] = item;
  };
  for (let i = 0; i < queue.length; i++) {
    signal.throwIfAborted();
    const target = queue[i]!,
      { id, kind, box } = target;
    const edge =
      kind === "overview"
        ? 2350
        : kind === "tile"
          ? Math.min(2600, Math.ceil(Math.max(width * box.w, height * box.h)))
          : 2800;
    const crop =
      kind === "overview"
        ? undefined
        : {
            box,
            kinds: [
              ...new Set(
                layout.filter((l) => intersects(l.box, box)).map((l) => l.kind),
              ),
            ].sort(),
          };
    const key = () =>
      JSON.stringify([
        "multires-1",
        r.cad ? [...r.cad.hide] : null,
        reader.key(),
        dpi,
        page,
        id,
        box,
        edge,
        crop,
      ]);
    job.progress({ page, index: i + 1, total: queue.length, id, cached });
    const item: Region = {
      id,
      kind,
      box,
      state: "skipped",
      confidence: scope?.region?.confidence ?? null,
    };
    try {
      let data = scope ? undefined : await cache.get(key());
      if (data) {
        cached++;
        item.state = "cached";
      } else if (!job.blocked) {
        await r.crop(canvas, page, box, edge, signal);
        data = await reader.read(canvas, page, signal, crop);
        signal.throwIfAborted();
        item.state = "done";
        try {
          await cache.put(key(), data);
        } catch {
          signal.throwIfAborted();
          job.storageFailed = true;
        }
      }
      if (data) {
        item.model = reader.model();
        remap(data, box, page, id, row.data.drawing.id, item.model);
        if (kind === "overview") {
          layout = data.layout ?? [];
          layout.forEach((l, n) =>
            set({
              kind: l.kind,
              box: l.box,
              id: "L" + (n + 1),
              state: "located",
              confidence: l.confidence,
            }),
          );
        }
        // A crop is not evidence for an entire floor. Only overview or title-block metadata applies sheet-wide.
        if (kind !== "overview" && !crop?.kinds.includes("title")) {
          data.drawing.floor_level = null;
          data.drawing.revision = null;
          data.drawing.sheet_number = null;
          data.drawing.original_unit = null;
        }
        if (!aggregate) aggregate = data;
        else {
          aggregate.extracted_elements.push(...data.extracted_elements);
          aggregate.drawing_evidence!.push(...(data.drawing_evidence ?? []));
          for (const field of [
            "technical_observations",
            "dimension_conflicts",
            "missing_data_alerts",
          ] as const)
            aggregate.project_report[field].push(...data.project_report[field]);
          for (const k of [
            "sheet_number",
            "original_unit",
            "floor_level",
            "revision",
            "scale",
            "drawing_type",
          ] as const) {
            const v = data.drawing[k];
            if (v && aggregate.drawing[k] && aggregate.drawing[k] !== v)
              aggregate.project_report.dimension_conflicts.push(
                k + " · " + aggregate.drawing[k] + " / " + v,
              );
            else if (v) Object.assign(aggregate.drawing, { [k]: v });
          }
        }
      }
    } catch (error) {
      signal.throwIfAborted();
      item.state = "failed";
      if (
        error instanceof Error &&
        (error instanceof TypeError ||
          ["401", "403", "409", "502", "503", "504", "429"].includes(
            error.message,
          ) ||
          error.name === "TimeoutError")
      )
        job.blocked = true;
    } finally {
      canvas.width = canvas.height = 0;
    }
    set(item);
    if (kind === "overview" && !scope?.region) {
      queue.push(...grid(width, height, layout, marks));
      for (const [n, l] of layout.entries()) {
        if (!l.refine || queue.filter((q) => q.kind === "focus").length >= 8)
          continue;
        const b = padded(l.box);
        if (Math.min(b.w * width, b.h * height) < 2) continue;
        if (
          Math.max(width * b.w, height * b.h) > 2350 ||
          (!extent.pdf && Math.max(width, height) <= 2350) ||
          queue.some((q) => JSON.stringify(q.box) === JSON.stringify(b))
        )
          continue;
        queue.push({ id: "F" + (n + 1), kind: "focus", box: b });
      }
    }
  }
  const incomplete = regions.some(
    (x) => x.state === "failed" || x.state === "skipped",
  );
  return { data: aggregate, regions, paper: sheetSize, incomplete };
}
