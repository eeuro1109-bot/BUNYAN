import { type Analysis, type Element } from "./schema.ts";
import { type Mark, type Reader, titleBlock, pageIndex } from "./reader.ts";
import { categories, missing } from "./bridge.ts";
import { type VisionJob, analyzeSheet } from "./engineering-vision.ts";
import { proof } from "./observations.ts";
import { visible } from "./cad/reader.ts";
import { observations } from "./schedules.ts";
import { resolve } from "./resolution.ts";
export function summarize(a: Analysis) {
  const p = a.project_report,
    items = a.extracted_elements.filter((e) => e.review_status !== "rejected");
  const groups = new Map<string, number>();
  for (const e of a.extracted_elements) e.missing_fields = missing(e);
  for (const e of items) {
    const name =
      e.element_type ??
      (e.category_id
        ? categories().find((c) => c.id === e.category_id)?.name.ar
        : null) ??
      "غير مصنف / Unclassified";
    groups.set(name, (groups.get(name) ?? 0) + 1);
  }
  p.executive_summary = [
    "Records / سجلات " + items.length,
    ...[...groups].map(([k, n]) => k + " × " + n),
  ]
    .join(" · ")
    .slice(0, 3000);
}
export async function analyzeFile(
  r: Reader,
  a: Analysis,
  signal: AbortSignal,
  visual: VisionJob | null,
  progress: (n: number) => void,
) {
  const temp = document.createElement("canvas"),
    pending: Element[] = [],
    index = [],
    metadata: NonNullable<Analysis["sheets"]> = [],
    systems = new Set<string>(),
    textPages = new Set<number>(),
    visionPages = new Set<number>();

  for (let page = 1; page <= r.pages; page++) {
    signal.throwIfAborted();
    const previous = a.sheets?.find((s) => s.page === page),
      prior = a.page_index?.find((p) => p.page === page);
    if (visual?.scope && visual.scope.page !== page) {
      if (previous) metadata.push(previous);
      if (prior) index.push(prior);
      continue;
    }
    progress(page);
    let marks: Mark[] = [];
    let processing: NonNullable<Analysis["sheets"]>[number]["processing"] =
        "text",
      regions = previous?.regions,
      paper = previous?.paper;
    let data: Analysis | undefined;
    try {
      marks = r.textPage
        ? await r.textPage(page)
        : visual
          ? []
          : await r.render(temp, page);
    } catch {
      signal.throwIfAborted();
      processing = "failed";
      marks = prior?.marks ?? [];
    }
    const textFailed = processing === "failed";
    if (!textFailed && r.textPage) textPages.add(page);
    if (visual) {
      try {
        const sheet = await analyzeSheet(r, page, marks, visual, signal);
        data = sheet.data;
        if (data && !sheet.incomplete) visionPages.add(page);
        regions = sheet.regions;
        paper = sheet.paper;
        processing = data
          ? sheet.incomplete || processing === "failed"
            ? "partial"
            : "vision"
          : "fallback";
      } catch {
        signal.throwIfAborted();
        processing = "fallback";
      }
    }
    const local = observations(marks, a.cad?.unit);
    const space = r.cad?.doc.spaces[page - 1],
      hidden = r.cad?.hide;

    if (data) {
      const meta = (a.drawing_evidence ??= []);
      for (const f of data.drawing_evidence ?? []) {
        if (f.page !== page || !f.quote || f.method !== "written") continue;
        if (
          !meta.some(
            (m) =>
              m.page === page &&
              m.region_id === f.region_id &&
              m.origin === f.origin &&
              m.field === f.field &&
              m.quote === f.quote,
          ) &&
          meta.length < 1000
        )
          meta.push(f);
        if (
          f.field === "structural_system" &&
          data.project_report.structural_system &&
          f.quote.includes(data.project_report.structural_system)
        )
          systems.add(data.project_report.structural_system);
      }
    }
    const title = titleBlock(marks),
      floor =
        title.floor_level ??
        previous?.floor ??
        data?.drawing.floor_level ??
        null;
    if (data) {
      for (const [field, old] of [
        ["floor_level", title.floor_level ?? previous?.floor],
        ["sheet_number", title.sheet_number ?? previous?.number],
        ["original_unit", title.original_unit ?? previous?.unit],
        ["revision", title.revision ?? previous?.revision],
      ] as const) {
        const next = data.drawing[field];
        if (old && next && next !== old)
          data.project_report.dimension_conflicts.push(
            field + " · " + old + " / " + next,
          );
      }
    }
    metadata.push({
      ...(previous?.vector ? { vector: previous.vector } : {}),
      ...(previous?.ocr ? { ocr: previous.ocr } : {}),
      page,
      id: a.sheets?.find((s) => s.page === page)?.id ?? crypto.randomUUID(),
      number:
        title.sheet_number ??
        previous?.number ??
        data?.drawing.sheet_number ??
        null,
      revision:
        title.revision ?? previous?.revision ?? data?.drawing.revision ?? null,
      floor,
      processing,
      textRead: textPages.has(page),
      textFailed,
      discipline:
        title.drawing_type ??
        previous?.discipline ??
        data?.drawing.drawing_type ??
        null,
      ...(space && hidden
        ? {
            coordinateUnit: local.coordinateUnit ?? null,
            cadEntities: space.items.filter(
              (f) =>
                visible(f, hidden) &&
                !["TEXT", "MTEXT", "ATTRIB", "ATTDEF"].includes(f.source.type),
            ).length,
          }
        : {}),
      ...(regions ? { regions } : {}),
      ...(paper ? { paper } : {}),
      unresolved: local.unresolved,
      unit:
        local.writtenUnit ??
        (r.cad ? null : (data?.drawing.original_unit ?? null)),
    });
    index.push({ page, marks, table_candidates: pageIndex(marks) });
    for (const m of marks) {
      const s = m.text.match(
        /^(?:النظام الإنشائي|النظام الانشائي|structural system)\s*[:=]\s*(.+)$/i,
      );
      if (s) {
        systems.add(s[1]!);
        const { page, x, y } = m;
        if (
          !a.drawing_evidence?.some(
            (f) =>
              f.field === "structural_system" &&
              f.page === page &&
              f.x === x &&
              f.y === y,
          )
        )
          if ((a.drawing_evidence?.length ?? 0) < 1000)
            (a.drawing_evidence ??= []).push({
              page,
              x,
              y,
              field: "structural_system",
              quote: m.text,
              method: "written",
            });
      }
    }
    for (const e of [...local.result, ...(data?.extracted_elements ?? [])]) {
      e.element_id = crypto.randomUUID();
      e.category_id = null;
      e.library_item_id = null;
      e.review_status = "pending";
      e.calculation_status = "pending";
      if (!e.floor_level && floor && e.field_evidence.length < 500) {
        const m = marks.find((x) => titleBlock([x]).floor_level === floor);
        if (m) {
          e.floor_level = floor;
          proof(e, "floor_level", m);
        }
      }
      if (!e.floor_level && floor && e.field_evidence.length < 500) {
        const f = data?.drawing_evidence?.find(
          (x) =>
            x.field === "floor_level" &&
            x.method === "written" &&
            x.page === page &&
            x.quote?.includes(floor),
        );
        if (f) {
          e.floor_level = floor;
          e.field_evidence.push(f);
        }
      }
      for (const f of e.field_evidence)
        if (!f.origin) {
          f.file_id = a.drawing.id;
          f.origin = r.cad ? "cad" : "pdf";
          f.region_id = r.cad
            ? (marks.find((m) => m.x === f.x && m.y === f.y)?.kind ?? "CAD")
            : "P";
          f.confidence = null;
        }
      pending.push(e);
    }
    if (data) {
      for (const name of [
        "sheet_number",
        "revision",
        "floor_level",
        "drawing_type",
        "scale",
        "original_unit",
      ] as const) {
        const v = data.drawing[name];
        if (
          r.pages === 1 &&
          v &&
          !a.drawing[name] &&
          a.drawing_evidence?.some(
            (f) =>
              f.field === name &&
              f.page === page &&
              f.method === "written" &&
              f.quote?.includes(v),
          )
        )
          Object.assign(a.drawing, { [name]: v });
      }
      for (const k of [
        "technical_observations",
        "dimension_conflicts",
        "missing_data_alerts",
      ] as const)
        a.project_report[k] = [
          ...new Set([
            ...a.project_report[k],
            ...data.project_report[k].map((x) =>
              ("p" + page + " · " + x).slice(0, 3000),
            ),
          ]),
        ].slice(0, 500);
    }
  }
  signal.throwIfAborted();
  if (visual?.scope) {
    for (const f of a.drawing_evidence ?? [])
      if (
        f.field === "structural_system" &&
        a.project_report.structural_system &&
        f.quote?.includes(a.project_report.structural_system)
      )
        systems.add(a.project_report.structural_system);
  }
  a.page_index = index;
  a.sheets = metadata;
  resolve(
    a,
    pending,
    index.flatMap((p) => p.marks),
    (f) =>
      f.origin === "pdf" || (f.origin === "cad" && !!r.cad)
        ? textPages.has(f.page)
        : f.origin === "vision" &&
          visionPages.has(f.page) &&
          (!visual?.scope?.region || f.region_id === visual.scope.region.id),
  );
  const singleTitle = r.pages === 1 ? titleBlock(index[0]?.marks ?? []) : {};
  const meta = (a.drawing_evidence ??= []);
  for (const m of index.flatMap((p) => p.marks)) {
    for (const [k, value] of Object.entries(titleBlock([m]))) {
      if (
        !meta.some(
          (f) =>
            f.page === m.page && f.x === m.x && f.y === m.y && f.field === k,
        ) &&
        meta.length < 1000
      )
        meta.push({
          page: m.page,
          x: m.x,
          y: m.y,
          field: k,
          method: "written",
          origin: r.cad ? "cad" : "pdf",
          file_id: a.drawing.id,
          region_id: "P",
          confidence: null,
          quote: m.text,
        });
      if (
        r.pages === 1 &&
        value &&
        singleTitle[k as keyof Analysis["drawing"]] === value &&
        !a.drawing[k as keyof Analysis["drawing"]]
      )
        Object.assign(a.drawing, { [k]: value });
    }
  }
  if (systems.size === 1) a.project_report.structural_system = [...systems][0]!;
  if (systems.size > 1) {
    a.project_report.structural_system = null;
    a.project_report.dimension_conflicts.push(
      "Structural system · " + [...systems].join(" / "),
    );
  }
  for (const f of meta)
    if (!f.origin && f.method === "written") {
      f.origin = r.cad ? "cad" : "pdf";
      f.file_id = a.drawing.id;
      f.region_id = r.cad ? "CAD" : "P";
      f.confidence = null;
    }
  if (r.cad && a.cad) {
    const u = a.cad.unit;
    a.drawing.original_unit =
      u === "m" || u === "mm" || u === "cm" || u === "ft" || u === "in"
        ? u
        : null;
  }
  summarize(a);
  return a;
}
