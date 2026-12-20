import { z } from "zod";
import { validate } from "../schema.ts";
import { snapshot } from "../spatial/model.ts";
import type { RecordSet } from "../archive.ts";
export const request = z.strictObject({
  action: z.enum(["approve", "post"]),
  approval: z.uuid().optional(),
  session: z.string().min(1),
  file: z.string().min(1),
  ids: z.array(z.string().min(1)).min(1).max(100),
  rows: z
    .array(
      z.object({
        data: z.unknown(),
        hash: z.string().regex(/^[0-9a-f]{64}$/),
        edition: z.int().positive(),
        at: z.iso.datetime(),
        pages: z.int().positive().max(300),
        version: z.int().positive(),
      }),
    )
    .min(1)
    .max(300),
  spatial: snapshot,
});
export function decode(input: unknown, project: string, session: string) {
  const body = request.parse(input);
  if (
    body.session !== session ||
    new Set(body.ids).size !== body.ids.length ||
    (body.action === "post" && body.ids.length !== 1)
  )
    throw Error("Scope");
  const rows = body.rows.map((r) => ({
    ...r,
    data: validate(r.data, r.pages),
    event: "Validation",
    project,
    session,
  }));
  if (
    rows.some((r) => r.data.session_id !== session) ||
    new Set(rows.map((r) => r.data.drawing.id)).size !== rows.length ||
    rows.reduce((n, r) => n + r.data.extracted_elements.length, 0) > 5000
  )
    throw Error("Scope");
  return { ...body, rows };
}
export function compact(r: RecordSet) {
  const a = r.data;
  return {
    pages: r.pages,
    hash: r.hash,
    edition: r.edition,
    at: r.at,
    version: r.version,
    data: {
      ...a,
      page_index: undefined,
      layout: undefined,
      drawing_evidence: undefined,
      sheets: a.sheets?.map((s) => ({
        ...s,
        ocr: undefined,
        information: undefined,
        regions: undefined,
      })),
      project_report: {
        executive_summary: null,
        structural_system: null,
        technical_observations: [],
        missing_data_alerts: [],
        dimension_conflicts: [],
      },
    },
  };
}
export const receipt = z.object({
  entry: z.string().optional(),
  user: z.string(),
  at: z.iso.datetime(),
  id: z.uuid(),
  action: z.enum(["approve", "post"]),
  file: z.string(),
  ids: z.array(z.string()),
  session: z.string(),
});
export type Receipt = z.infer<typeof receipt>;
