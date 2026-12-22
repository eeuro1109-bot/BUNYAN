import { settings, native } from "./cad/model.ts";
import { classification, inventory } from "./classification/model.ts";
import { profile } from "./vector/model.ts";
import { z } from "zod";
const text = z.string().trim().min(1).max(3000);
const maybe = text.nullable();
const strings = z.array(text).max(500);
const measure = z.number().positive().max(1e9).nullable();
const xy = z.tuple([z.number(), z.number()]);
const fraction = z.number().min(0).max(1);
const method = z.enum(["written", "measured", "inferred", "unknown", "manual"]);
export const box = z.strictObject({
  x: fraction,
  y: fraction,
  w: fraction.positive(),
  h: fraction.positive(),
});
export type Box = z.infer<typeof box>;
export const layoutKind = z.enum([
  "plan",
  "section",
  "elevation",
  "detail",
  "schedule",
  "notes",
  "grid",
  "title",
  "legend",
  "scale",
  "other",
]);
const layout = z.strictObject({
  kind: layoutKind,
  box,
  refine: z.boolean(),
  confidence: fraction.nullable(),
});
export type Layout = z.infer<typeof layout>;
const region = z.strictObject({
  id: text,
  box,
  kind: z.union([layoutKind, z.enum(["overview", "tile", "focus"])]),
  state: z.enum(["done", "cached", "failed", "skipped", "located"]),
  confidence: fraction.nullable(),
  model: text.optional(),
});
export type Region = z.infer<typeof region>;
export const position = z.strictObject({
  page: z.int().min(1).max(300),
  x: fraction,
  y: fraction,
});
export const evidence = position.extend({
  field: text,
  method,
  quote: maybe,
  confidence: fraction.nullable().optional(),
  origin: z.enum(["cad", "vision", "pdf", "ocr", "manual"]).optional(),
  file_id: text.optional(),
  region_id: text.optional(),
  region_box: box.optional(),
  conversion: z
    .strictObject({
      raw: text,
      unit: text,
      factor: text,
      value: text,
      base: text,
      source: text,
    })
    .optional(),
  ocr_line: z.int().nonnegative().optional(),
  model: text.optional(),
});
export type Position = z.infer<typeof position>;
export const dimensions = z.strictObject({
  length: measure,
  width: measure,
  height: measure,
  thickness: measure,
  depth: measure,
  diameter: measure,
});
export const fields = dimensions.keyof().options;
const properties = z.record(
  z.string().regex(/^(?!constructor$|prototype$)[a-zA-Z][a-zA-Z0-9_]{0,60}$/),
  z.union([text, z.number(), z.boolean(), z.null()]),
);
export const element = z.strictObject({
  cad: native.optional(),
  element_id: text,
  classification: classification.optional(),
  category_id: maybe,
  library_item_id: maybe,
  element_type: maybe,
  tag_or_name: maybe,
  floor_level: maybe,
  count: z.int().positive().max(1e8).nullable(),
  dimensions_m: dimensions,
  geometry: z.strictObject({
    shape: maybe,
    coordinates: z.array(xy).max(5000),
    segments: z.array(z.tuple([xy, xy])).max(5000),
  }),
  openings: z
    .array(
      z.strictObject({
        width: measure,
        height: measure,
        x: z.number().nonnegative().optional(),
        y: z.number().nonnegative().optional(),
        copy: z.int().positive().optional(),
        count: z.int().positive().nullable(),
        kind: maybe,
      }),
    )
    .max(500),
  material_spec: maybe,
  additional_properties: properties,
  field_evidence: z.array(evidence).max(500),
  source_references: z.array(position).min(1).max(500),
  extraction_method: method.nullable(),
  confidence: fraction.nullable(),
  missing_fields: strings,
  conflicting_fields: strings.optional(),
  review_status: z.enum(["pending", "approved", "rejected"]),
  calculation_status: z.enum([
    "pending",
    "awaiting_calculator",
    "awaiting_inputs",
    "calculated",
    "transferred",
  ]),
});
export type Element = z.infer<typeof element>;
const pageData = z.strictObject({
  page: z.int().min(1).max(300),
  marks: z
    .array(position.extend({ text, kind: text, bounds: box.optional() }))
    .max(10000),
  table_candidates: z.array(text).max(5000),
});
export const ocrWord = z.strictObject({
  file_id: text,
  page: z.int().positive().max(300),
  region_id: text,
  origin: z.literal("ocr"),
  raw: z.string().max(3000).nullable(),
  normalized: maybe,
  box,
  angle: z.number(),
  direction: z.enum(["rtl", "ltr"]),
  line: z.int().nonnegative(),
  confidence: fraction.nullable(),
  review: z.enum(["pending", "confirmed", "rejected"]),
  conflict: maybe,
});
export type OCRWord = z.infer<typeof ocrWord>;
export const ocrBatch = z.array(ocrWord).max(15000);
export const analysis = z.strictObject({
  cad: settings.optional(),
  session_id: text.optional(),
  layout: z.array(layout).max(100).optional(),
  sheets: z
    .array(
      z.strictObject({
        id: text,
        page: z.int().positive(),
        number: maybe,
        floor: maybe,
        revision: maybe,
        unit: maybe,
        discipline: maybe.optional(),
        coordinateUnit: maybe.optional(),
        cadEntities: z.int().nonnegative().optional(),
        textRead: z.boolean().optional(),
        textFailed: z.boolean().optional(),
        information: inventory.optional(),
        vector: profile.optional(),
        ocr: z
          .strictObject({
            engine: text,
            words: z.array(ocrWord).max(50000),
            regions: z.array(region).max(300),
          })
          .optional(),
        regions: z.array(region).max(300).optional(),
        paper: text.optional(),
        processing: z
          .enum(["text", "vision", "fallback", "failed", "image", "partial"])
          .optional(),
        unresolved: z.int().nonnegative().optional(),
      }),
    )
    .max(300)
    .optional(),
  drawing_evidence: z.array(evidence).max(1000).optional(),
  page_index: z.array(pageData).max(300).optional(),
  schema_version: z.literal("1.0"),
  drawing: z.strictObject({
    id: text,
    file_name: text,
    drawing_type: maybe,
    sheet_number: maybe,
    revision: maybe,
    floor_level: maybe,
    scale: maybe,
    original_unit: z.enum(["m", "cm", "mm", "ft", "in"]).nullable(),
  }),
  project_report: z.strictObject({
    executive_summary: maybe,
    structural_system: maybe,
    technical_observations: strings,
    missing_data_alerts: strings,
    dimension_conflicts: strings,
  }),
  extracted_elements: z.array(element).max(1000),
});
export const jsonSchema = z.toJSONSchema(analysis);
export type Analysis = z.infer<typeof analysis>;
export function empty(file_name: string): Analysis {
  return {
    schema_version: "1.0",
    drawing: {
      id: crypto.randomUUID(),
      file_name,
      drawing_type: null,
      sheet_number: null,
      revision: null,
      floor_level: null,
      scale: null,
      original_unit: null,
    },
    project_report: {
      executive_summary: null,
      structural_system: null,
      technical_observations: [],
      missing_data_alerts: [],
      dimension_conflicts: [],
    },
    extracted_elements: [],
  };
}
export function blank(p: Position): Element {
  return {
    element_id: crypto.randomUUID(),
    category_id: null,
    library_item_id: null,
    element_type: null,
    tag_or_name: null,
    floor_level: null,
    count: null,
    dimensions_m: {
      length: null,
      width: null,
      height: null,
      thickness: null,
      depth: null,
      diameter: null,
    },
    geometry: { shape: null, coordinates: [], segments: [] },
    openings: [],
    material_spec: null,
    additional_properties: {},
    field_evidence: [],
    source_references: [p],
    extraction_method: "manual",
    confidence: null,
    missing_fields: [],
    review_status: "pending",
    calculation_status: "pending",
  };
}
export function validate(data: unknown, pages: number) {
  const a = analysis.parse(data);
  if (
    a.page_index?.some(
      (p) => p.page > pages || p.marks.some((m) => m.page !== p.page),
    )
  )
    throw Error("Page");
  const validBox = (b: Box) => b.x + b.w <= 1.000001 && b.y + b.h <= 1.000001;
  if (
    a.layout?.some((l) => !validBox(l.box)) ||
    a.sheets?.some(
      (s) =>
        s.page > pages ||
        s.ocr?.words.some(
          (w) =>
            w.file_id !== a.drawing.id || w.page !== s.page || !validBox(w.box),
        ) ||
        s.ocr?.regions.some((r) => !validBox(r.box)) ||
        s.regions?.some((r) => !validBox(r.box)),
    )
  )
    throw Error("Region");
  const ids = new Set<string>();
  for (const e of a.extracted_elements) {
    if (
      ids.has(e.element_id) ||
      e.classification?.evidence.some((f) => f.page > pages) ||
      [...e.field_evidence, ...e.source_references].some((p) => p.page > pages)
    )
      throw Error("ID / page");
    ids.add(e.element_id);
  }
  return a;
}
