import { type Analysis, type Element } from "./schema.ts";
import { type Mark, type Reader, titleBlock, pageIndex } from "./reader.ts";
import { categories, missing } from "./bridge.ts";
import { type VisionReader } from "./vision.ts";
import { proof } from "./observations.ts";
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
  visual: VisionReader | null,
  progress: (n: number) => void,
) {
  const temp = document.createElement("canvas"),
    pending: Element[] = [],
    index = [],
    metadata: NonNullable<Analysis["sheets"]> = [],
    systems = new Set<string>();
  const requested = !!visual;
  for (let page = 1; page <= r.pages; page++) {
    signal.throwIfAborted();
    progress(page);
    let marks: Mark[] = [];
    let processing: NonNullable<Analysis["sheets"]>[number]["processing"] =
      requested && !visual ? "fallback" : "text";
    let data: Analysis | null = null;
    try {
      marks =
        !visual && r.textPage
          ? await r.textPage(page)
          : await r.render(temp, page);
    } catch {
      signal.throwIfAborted();
      try {
        if (!visual || !r.textPage) throw Error("Page");
        marks = await r.textPage(page);
        processing = "fallback";
      } catch {
        processing = "failed";
        marks = a.page_index?.find((p) => p.page === page)?.marks ?? [];
      }
    }
    signal.throwIfAborted();
    if (visual && processing === "text") {
      try {
        data = await visual(temp, page, signal);
        processing = "vision";
      } catch (error) {
        signal.throwIfAborted();
        if (
          error instanceof Error &&
          (error instanceof TypeError ||
            error.name === "TimeoutError" ||
            ["401", "403", "409", "502", "503", "504", "429"].includes(
              error.message,
            ))
        )
          visual = null;
        processing = "fallback";
      }
    }
    const local = observations(marks);
    if (data) {
      const meta = (a.drawing_evidence ??= []);
      for (const f of data.drawing_evidence ?? []) {
        if (f.page !== page || !f.quote || f.method !== "written") continue;
        if (
          !meta.some(
            (m) =>
              m.page === page && m.field === f.field && m.quote === f.quote,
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
      floor = title.floor_level ?? data?.drawing.floor_level ?? null;
    metadata.push({
      page,
      id: a.sheets?.find((s) => s.page === page)?.id ?? crypto.randomUUID(),
      number: title.sheet_number ?? data?.drawing.sheet_number ?? null,
      revision: title.revision ?? data?.drawing.revision ?? null,
      floor,
      processing,
      unresolved: local.unresolved,
      unit: title.original_unit ?? data?.drawing.original_unit ?? null,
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
      if (
        !e.tag_or_name &&
        a.extracted_elements.some(
          (v) =>
            !v.tag_or_name &&
            v.source_references.some((x) =>
              e.source_references.some(
                (y) => y.page === x.page && y.x === x.x && y.y === x.y,
              ),
            ),
        )
      )
        continue;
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
  a.page_index = index;
  a.sheets = metadata;
  resolve(
    a,
    pending,
    index.flatMap((p) => p.marks),
  );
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
          quote: m.text,
        });
      if (r.pages === 1 && value && !a.drawing[k as keyof Analysis["drawing"]])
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
  summarize(a);
  return a;
}
