import { z } from "zod";
export const kind = z.enum([
  "element",
  "dimension",
  "quantity",
  "material",
  "grade",
  "axis",
  "level",
  "scale",
  "sheet",
  "revision",
  "note",
  "schedule",
  "legend",
  "space",
  "unknown",
]);
export type Kind = z.infer<typeof kind>;
const text = z.string().min(1).max(3000),
  id = text.nullable(),
  score = z.number().min(0).max(1);
const target = z.strictObject({ category_id: text, library_item_id: id });
export const dictionary = z
  .array(
    target.extend({
      term: z.string().trim().min(1).max(100),
      scope: z.string().trim().max(100),
    }),
  )
  .max(500);
export type Alias = z.infer<typeof dictionary>[number];
export const inventory = z.strictObject({
  pdf: z.array(kind).max(10000),
  ocr: z.array(kind).max(50000),
});
const proof = z.strictObject({
  id: text,
  source: z.enum([
    "cad",
    "pdf",
    "vision",
    "ocr",
    "vector",
    "dictionary",
    "manual",
  ]),
  page: z.int().min(1).max(300),
  x: score,
  y: score,
  quote: text,
  role: z.enum([
    "direct",
    "context",
    "legend",
    "schedule",
    "geometry",
    "correction",
    "nearby",
    "conflict",
  ]),
});
export type Proof = z.infer<typeof proof>;
const option = target.extend({ score, term: text });
export type Candidate = z.infer<typeof option>;
export const classification = z.strictObject({
  version: z.literal(1),
  kind,
  status: z.enum(["unclassified", "suggested", "ambiguous", "manual"]),
  discipline: id,
  division_id: id,
  group: id,
  type: id,
  subtype: id,
  calculator_id: id,
  score: score.nullable(),
  reasons: z.array(text).max(30),
  evidence: z.array(proof).max(60),
  alternatives: z.array(option).max(12),
  required_geometry: z.array(text).max(200),
  calculation_settings: z.array(text).max(200),
});
export type Classification = z.infer<typeof classification>;
