import { z } from "zod";
import { pin } from "../vector/model.ts";
const id = z.string().min(1),
  optional = z.string().nullable();
export const kinds = [
  "connected",
  "separated",
  "intersection",
  "touch",
  "contains",
  "overlap",
  "adjacent",
  "near",
  "parallel",
  "perpendicular",
  "axis",
  "level",
  "dimension",
  "leader",
  "reference",
  "schedule",
  "section",
  "detail",
  "elevation",
  "sameType",
  "possibleDuplicate",
  "sameInstance",
  "count",
] as const;
export type Kind = (typeof kinds)[number];
const view = z.object({
  id,
  file: id,
  sheet: id,
  page: z.int().positive(),
  region: id,
  kind: id,
  number: optional,
  floor: optional,
  revision: optional,
  edition: z.int(),
  sources: z.array(id),
});
const type = z.object({
  id,
  name: optional,
  item: optional,
  category: optional,
  properties: z.record(z.string(), z.union([z.number(), z.string()])),
});
const instance = z.object({
  id,
  element: id,
  type: id,
  file: id,
  tag: optional,
  floor: optional,
  count: z.number().nullable(),
  dimensions: z.record(z.string(), z.number().nullable()),
});
const occurrence = pin.extend({
  id,
  instance: id,
  view: id,
  source: id,
  shapes: z.array(id),
});
const line = z.object({ id, start: pin, end: pin });
const proof = pin.extend({
  view: id,
  source: id,
  text: z.string(),
  field: optional,
  lines: z.array(line),
  scope: z.enum(["overall", "partial", "chain", "single"]).nullable(),
  written: z.number().nullable(),
  measured: z.number().nullable(),
  calibration: optional,
});
const link = z.object({
  id,
  kind: z.enum(kinds),
  from: id,
  to: id.nullable(),
  proof,
  confidence: z.number().min(0).max(1).nullable(),
  conflict: z.boolean(),
  review: z.enum(["pending", "approved", "rejected"]),
  note: z.string().max(1500),
  updated: optional,
});
export const snapshot = z.object({
  version: z.literal(1),
  project: id,
  session: id,
  revision: id,
  files: z.array(z.object({ id, version: z.int() })),
  tolerance: z.number().positive(),
  metres: z.number().nonnegative(),
  limited: z.boolean(),
  views: z.array(view),
  types: z.array(type),
  instances: z.array(instance),
  occurrences: z.array(occurrence),
  links: z.array(link),
});
export type Spatial = z.infer<typeof snapshot>;
export type ElementType = z.infer<typeof type>;
export type ElementInstance = z.infer<typeof instance>;
export type ElementOccurrence = z.infer<typeof occurrence>;
export type DrawingView = z.infer<typeof view>;
export type Relationship = z.infer<typeof link>;
export type Evidence = z.infer<typeof proof>;
export const spatialJSONSchema = z.toJSONSchema(snapshot);
export const key = (...args: unknown[]) => JSON.stringify(args);
export function evidence(
  p: ElementOccurrence,
  source: string,
  text: string,
): Evidence {
  return {
    x: p.x,
    y: p.y,
    view: p.view,
    source,
    text,
    field: null,
    lines: [],
    scope: null,
    written: null,
    measured: null,
    calibration: null,
  };
}
export function prune(s: Spatial, files: string[]) {
  const keep = (v: { file: string }) => !files.includes(v.file);
  s.files = s.files.filter((f) => !files.includes(f.id));
  s.views = s.views.filter(keep);
  s.instances = s.instances.filter(keep);
  const types = new Set(s.instances.map((x) => x.type)),
    instances = new Set(s.instances.map((x) => x.id));
  s.types = s.types.filter((x) => types.has(x.id));
  s.occurrences = s.occurrences.filter((x) => instances.has(x.instance));
  const ids = new Set(s.occurrences.map((x) => x.id)),
    views = new Set(s.views.map((v) => v.id));
  s.links = s.links.filter(
    (r) =>
      ids.has(r.from) && (!r.to || ids.has(r.to)) && views.has(r.proof.view),
  );
  s.revision = crypto.randomUUID();
}
export function currentSnapshot(
  s: Spatial | undefined,
  rows: {
    project: string;
    session: string;
    version: number;
    data: { drawing: { id: string } };
  }[],
) {
  return s &&
    rows.length === s.files.length &&
    rows.every(
      (r) =>
        r.project === s.project &&
        r.session === s.session &&
        s.files.some(
          (f) => f.id === r.data.drawing.id && r.version === f.version,
        ),
    )
    ? s
    : undefined;
}
