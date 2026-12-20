import { masonryWorks } from "@bunyan/boq-library";
import { references } from "@bunyan/units";
import { library } from "../../library/catalog.ts";
import {
  categories,
  choices,
  calculatorFor,
  geometryFields,
  calculationMissing,
  missing,
  params,
} from "../requirements.ts";
import { uncertain } from "../review.ts";
import { fields, type Element } from "../schema.ts";
import type { RecordSet } from "../archive.ts";
import { drawingId, type BOQEntry } from "../../boq/store.ts";
import { fragment, id, type Writer, type Origin } from "./graph.ts";
export const elementId = (file: string, e: string) => id("instance", file, e);
export const drawing = (file: string) => id("drawing", file);
export const sheet = (file: string, page: number) => id("sheet", file, page);
export const occurrence = (
  file: string,
  e: string,
  page: number,
  x: number,
  y: number,
) => id("appearance", file, e, page, x, y);
const category = (c: string) => id("category", c);
const item = (c: string, i: string) => id("library", c, i);
export const projectNode = "project";
function reference(w: Writer, owner: string, ref: string, status: string) {
  const r = references.find((x) => x.id === ref);
  if (r) {
    const key = id("reference", r.id);
    w.edge(
      owner,
      r.status === "verified" ? "GOVERNED_BY" : "REFERENCED_IN",
      key,
      r.status,
    );
    return key;
  }
  const safe = status === "verified" ? "review" : status;
  const key = w.node("StandardReference", id(owner, "ref", ref), ref, {
    number: null,
    edition: null,
    scope: null,
    source: null,
    clause: null,
    status: safe,
  });
  w.edge(owner, "REFERENCED_IN", key, safe);
  return key;
}
export function catalogue() {
  const w = fragment({ source: "BOQ Library", at: null });
  for (const r of references)
    w.node(
      "StandardReference",
      id("reference", r.id),
      [r.family, r.number].filter(Boolean).join(" · "),
      { ...r, clause: "clause" in r ? r.clause : null },
    );
  for (const c of categories()) {
    const k = w.node(
      "BOQCategory",
      category(c.id),
      [c.code, c.name.ar, c.name.en].join(" · "),
      { code: c.code },
    );
    if (c.parentId) w.edge(k, "BELONGS_TO", category(c.parentId));
    for (const i of choices(c.id)) {
      const def = library.getItem(i.id);
      const n = w.node("BOQItem", item(c.id, i.id), i.ar + " · " + i.en, {
        libraryItemId: i.id,
        version: def?.version,
        unit: def?.unit,
        method: def?.measurement.method,
      });
      w.edge(n, "BELONGS_TO", k);
      const masonry =
        c.id === masonryWorks.categoryId
          ? masonryWorks.items.find((x) => x.id === i.id)
          : undefined;
      const code = masonry?.iraqiStandardCode;
      if (code)
        for (const number of typeof code === "string" ? [code] : code) {
          const r = w.node("StandardReference", id("IQS", number), number, {
            ...masonryWorks.reference,
            number,
            family: "IQS",
            jurisdiction: "IQ",
          });
          w.edge(n, "REFERENCED_IN", r, masonryWorks.reference.status);
        }
      if (def?.referenceId)
        reference(w, n, def.referenceId, def.referenceStatus);
    }
  }
  return w.finish();
}
export function posted(r: BOQEntry) {
  const w = fragment({ source: "BOQ", at: r.modified, file: drawingId(r) });
  const n = w.node("BOQItem", id("posted", r.id), r.ar + " · " + r.en, {
    unit: r.unit,
    version: r.version,
    status: r.status,
  });
  w.edge(elementId(drawingId(r), r.elementId), "MAPPED_TO_BOQ", n, "posted");
  w.edge(n, "CLASSIFIED_AS", category(r.categoryId));
  if (r.libraryItemId)
    w.edge(n, "DERIVED_FROM", item(r.categoryId, r.libraryItemId));
  if (r.reference) reference(w, n, r.reference, r.status);
  if (r.specification)
    w.edge(
      n,
      "HAS_SPECIFICATION",
      w.node("Specification", id(n, "spec"), r.specification),
    );
  for (const [i, m] of r.materials.entries()) {
    const mat = w.node("Material", id(n, "material", i, m.materialId), m.name, {
      grade: m.grade,
      variant: m.variant,
      unit: m.unit,
    });
    w.edge(n, "HAS_MATERIAL", mat);
    if (m.specification)
      w.edge(
        mat,
        "HAS_SPECIFICATION",
        w.node("Specification", id(mat, "spec"), m.specification),
      );
  }
  return w.finish();
}
function describeElement(
  w: Writer,
  row: RecordSet,
  e: Element,
  origin: Origin,
) {
  const file = row.data.drawing.id,
    n = elementId(file, e.element_id),
    c = e.classification,
    p = e.additional_properties;
  const calc = calculatorFor(e),
    first = e.source_references[0]!;
  const level =
    e.floor_level ??
    row.data.sheets?.find((s) => s.page === first.page)?.floor ??
    row.data.drawing.floor_level;
  const type = e.element_type ?? c?.type ?? null;
  const proof = { ...origin, position: first };
  w.node(
    "ElementInstance",
    n,
    e.tag_or_name ?? type ?? "p." + first.page,
    {
      element: e.element_id,
      type,
      discipline: c?.discipline,
      level,
      category: e.category_id,
      item: e.library_item_id,
      count: e.count,
      review: e.review_status,
      calculation: calc ? e.calculation_status : "awaiting_calculator",
      calculator: calc,
      required: calc ? geometryFields(e) : (c?.required_geometry ?? []),
      missing: [...new Set([...missing(e), ...e.missing_fields])],
      settings: calc ? calculationMissing(e) : [],
      uncertain: uncertain(e),
      conflicts: e.conflicting_fields ?? [],
      properties: p,
      dimensions: e.dimensions_m,
      specification: e.material_spec,
    },
    proof,
  );
  w.edge(n, "BELONGS_TO", projectNode);
  w.edge(n, "DERIVED_FROM", drawing(file));
  if (type)
    w.edge(
      n,
      "INSTANCE_OF",
      w.node(
        "ElementType",
        id(file, "type", type, c?.subtype, e.library_item_id),
        type,
        { subtype: c?.subtype },
      ),
      e.review_status,
    );
  if (e.category_id) {
    w.edge(n, "CLASSIFIED_AS", category(e.category_id), e.review_status);
    if (e.library_item_id)
      w.edge(
        n,
        "MAPPED_TO_BOQ",
        item(e.category_id, e.library_item_id),
        e.review_status,
      );
  }
  if (calc)
    w.edge(
      n,
      "USES_CALCULATOR",
      w.node("CalculatorReference", id(n, "calculator"), calc, {
        required: geometryFields(e),
        settings: Object.keys(params(e)),
      }),
    );
  for (const [kind, value] of [
    ["Structure", p.structure ?? p.facility ?? p.building],
    ["Zone", p.zone ?? p.sector],
    ["Level", level],
    ["EngineeringSystem", p.system],
    ["EngineeringSystem", c?.discipline],
  ] as const) {
    if (value == null || value === "" || typeof value === "boolean") continue;
    const scope = w.node(
      kind,
      id(file, kind, p.structure ?? p.facility ?? p.building, value),
      String(value),
    );
    w.edge(scope, "BELONGS_TO", projectNode);
    w.edge(
      n,
      kind === "EngineeringSystem" ? "BELONGS_TO" : "LOCATED_IN",
      scope,
      e.review_status,
    );
  }
  // A stated reference stays a citation. Only trusted registry entries carry verified metadata.
  const ref = (owner: string, raw: unknown, scope: string) => {
    if (typeof raw !== "string" || !raw.trim()) return;
    const record = references.find((x) => x.id === raw);
    const target = record
      ? id("reference", record.id)
      : w.node("StandardReference", id(owner, "citation", raw), raw, {
          number: p.standardNumber ?? null,
          edition: p.standardEdition ?? null,
          clause: p.standardClause ?? null,
          source: p.standardSource ?? null,
          scope,
          status: "review",
        });
    w.edge(owner, "REFERENCED_IN", target, e.review_status);
  };
  ref(n, p.standardReference ?? p.standard, "element");
  if (typeof p.material === "string" && p.material)
    ref(id(n, "material"), p.materialStandard, "material");
  if (typeof p.note === "string" && p.note)
    w.edge(
      n,
      "REFERENCED_IN",
      w.node(
        "TechnicalNote",
        id(n, "note"),
        p.note,
        { scope: "element" },
        proof,
      ),
      e.review_status,
    );
  if (typeof p.material === "string" && p.material)
    w.edge(
      n,
      "HAS_MATERIAL",
      w.node("Material", id(n, "material"), p.material),
    );
  if (e.material_spec)
    w.edge(
      n,
      "HAS_SPECIFICATION",
      w.node("Specification", id(n, "spec"), e.material_spec),
    );
  for (const k of fields) {
    const v = e.dimensions_m[k];
    if (v != null)
      w.edge(
        n,
        "HAS_DIMENSION",
        w.node("Dimension", id(n, k), k + " · " + v + " m", {
          field: k,
          value: v,
          unit: "m",
        }),
        e.review_status,
      );
  }
  for (const pos of e.source_references) {
    const a = w.node(
      "ElementOccurrence",
      occurrence(file, e.element_id, pos.page, pos.x, pos.y),
      "p." + pos.page + " · " + (e.tag_or_name ?? type ?? ""),
      {},
      { ...origin, position: pos },
    );
    w.edge(a, "INSTANCE_OF", n);
    w.edge(a, "APPEARS_IN", sheet(file, pos.page));
  }
  for (const f of [...e.field_evidence, ...(c?.evidence ?? [])]) {
    const field =
      "field" in f ? f.field.replace(/^dimensions_m\./u, "") : f.role;
    const source = "method" in f ? (f.origin ?? f.method) : f.source;
    const ev = w.node(
      "Evidence",
      id(n, "proof", field, f.page, f.x, f.y, source, f.quote),
      f.quote ?? field,
      { field, method: "method" in f ? f.method : null },
      { ...origin, source, position: { x: f.x, y: f.y, page: f.page } },
    );
    w.edge(n, "SUPPORTED_BY_EVIDENCE", ev);
    w.edge(ev, "APPEARS_IN", sheet(file, f.page));
    if (Object.hasOwn(e.dimensions_m, field))
      w.edge(id(n, field), "SUPPORTED_BY_EVIDENCE", ev);
    if (field === "material_spec")
      w.edge(id(n, "spec"), "SUPPORTED_BY_EVIDENCE", ev);
    if (field === "material")
      w.edge(id(n, "material"), "SUPPORTED_BY_EVIDENCE", ev);
  }
}
export function documentFacts(row: RecordSet) {
  const a = row.data,
    d = a.drawing,
    file = d.id,
    origin = { source: row.event, at: row.at, file },
    w = fragment(origin);
  const doc = w.node("Drawing", drawing(file), d.file_name, {
    number: d.sheet_number,
    edition: row.edition,
    revision: d.revision,
    version: row.version,
    current: true,
  });
  w.edge(doc, "BELONGS_TO", projectNode);
  for (const s of a.sheets ?? []) {
    const v = w.node(
      "DrawingView",
      sheet(file, s.page),
      (s.number ?? d.file_name) + " · p." + s.page,
      {
        level: s.floor,
        revision: s.revision,
        processing: s.processing,
        vector: s.vector?.state,
        ocr: s.ocr?.engine,
      },
      { ...origin, position: { page: s.page, x: 0.5, y: 0.5 } },
    );
    w.edge(doc, "CONTAINS", v);
  }
  for (const [i, f] of (a.drawing_evidence ?? []).entries()) {
    const ev = w.node(
      "Evidence",
      id(doc, "title", i),
      f.quote ?? f.field,
      { field: f.field, method: f.method },
      {
        ...origin,
        source: f.origin ?? f.method,
        position: { page: f.page, x: f.x, y: f.y },
      },
    );
    w.edge(doc, "SUPPORTED_BY_EVIDENCE", ev);
    w.edge(ev, "APPEARS_IN", sheet(file, f.page));
  }
  for (const [i, note] of a.project_report.technical_observations.entries()) {
    const ref = w.node("TechnicalNote", id(file, "note", i, note), note, {
      scope: d.file_name,
    });
    w.edge(ref, "REFERENCED_IN", doc);
  }
  for (const e of a.extracted_elements) describeElement(w, row, e, origin);
  return w.finish();
}
