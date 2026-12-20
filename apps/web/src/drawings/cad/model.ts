import { z } from "zod";
export const settings = z.strictObject({
  unit: z
    .enum(["mm", "cm", "m", "ft", "in", "mi", "km", "yd", "dm"])
    .nullable(),
  code: z.number(),
  factor: z.number().positive().nullable(),
  approval: z.string().max(500),
  inactive: z.array(z.string()).max(10000),
  excluded: z.array(z.string().max(16384)).max(10000),
  references: z
    .array(
      z.strictObject({ name: z.string(), file: z.string(), hash: z.string() }),
    )
    .max(300),
  layouts: z.array(z.string()).max(300),
  issues: z.array(z.string()).max(500),
});
export const native = z.strictObject({
  id: z.string().min(1).max(1600),
  layer: z.string(),
  parents: z.array(z.string()),
  type: z.string(),
  unit: z.string().nullable(),
  factor: z.number().positive().nullable(),
  approval: z.string().max(500),
  conflict: z.boolean(),
  properties: z.record(z.string(), z.number()),
  point: z.tuple([z.number(), z.number(), z.number()]),
});

export const units = {
  in: 0.0254,
  ft: 0.3048,
  mi: 1609.344,
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  yd: 0.9144,
  dm: 0.1,
};
export type Unit = keyof typeof units;
export const codes: Record<number, Unit> = {
  1: "in",
  2: "ft",
  3: "mi",
  4: "mm",
  5: "cm",
  6: "m",
  7: "km",
  10: "yd",
  14: "dm",
};
