import { z } from "zod";
const coord = z.number().min(0).max(1);
export const pin = z.object({ x: coord, y: coord });
export type Pin = z.infer<typeof pin>;
const pair = z.tuple([z.number(), z.number()]);
export type P = z.infer<typeof pair>;
const matrix = z.array(z.number()).length(6);
const id = z.string().min(1).max(240);
const reference = z.object({
  a: pin,
  b: pin,
  metres: z.number().positive(),
  source: z.string().min(1).max(3000),
});
const area = z.object({
  x: coord,
  y: coord,
  w: coord.positive(),
  h: coord.positive(),
});
export const profile = z.object({
  key: id.nullable(),
  count: z.int().nonnegative(),
  state: z.enum(["ready", "empty", "raster", "partial", "failed", "limit"]),
  tolerance: z.number().min(0).max(5),
  calibrations: z
    .array(
      z.object({
        id,
        area,
        reference,
        check: reference.nullable(),
        nts: z.boolean(),
        scale: z.number().positive().nullable(),
        conflicts: z.array(z.string()).max(30),
      }),
    )
    .max(200),
  reviews: z.record(
    z.string().regex(/^v\d+$/),
    z.enum(["reviewed", "rejected"]),
  ),
  comparisons: z
    .array(
      z.object({
        shape: id,
        reference,
        derived: z.number(),
        conflict: z.boolean(),
        calibration: id,
      }),
    )
    .max(1000),
});
export type Profile = z.infer<typeof profile>;
export type Reference = z.infer<typeof reference>;
export type Calibration = Profile["calibrations"][number];
export type Area = Calibration["area"];
const path = z.array(z.number()).max(32000);
const rule = z.enum(["nonzero", "evenodd"]);
const shape = z.object({
  id,
  operators: z.array(z.int()).max(200000),
  matrix,
  raw: path,
  clips: z.array(z.int().nonnegative()).max(64),
  stroke: z.string().nullable(),
  fill: z.string().nullable(),
  width: z.number(),
  dash: z.array(z.number()).max(256),
  phase: z.number(),
  rule,
  masked: z.boolean(),
  strokeAlpha: coord,
  fillAlpha: coord,
});
export type Shape = z.infer<typeof shape>;
export const pageSchema = z.object({
  project: id,
  file: id,
  sheet: id,
  page: z.int().positive(),
  source: z.enum(["pdf-vector", "cad-vector"]),
  width: z.number().positive(),
  height: z.number().positive(),
  viewport: matrix,
  rotation: z.number(),
  clips: z.array(z.object({ raw: path, matrix, rule })).max(12000),
  shapes: z.array(shape).max(30000),
});
export type VectorPage = z.infer<typeof pageSchema>;
export type Sheet = NonNullable<
  import("../schema.ts").Analysis["sheets"]
>[number];
export const inside = (a: Area, p: Pin) =>
  p.x >= a.x && p.y >= a.y && p.x <= a.x + a.w && p.y <= a.y + a.h;
export const sheetPoint = (page: VectorPage, p: Pin): P => [
  p.x * page.width,
  p.y * page.height,
];
export const normalized = (page: VectorPage, [x, y]: P): Pin => ({
  x: x / page.width,
  y: y / page.height,
});
export const distance = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function apply(m: number[], x: number, y: number): P {
  const a = m[0]! * x + m[2]! * y + m[4]!,
    b = m[1]! * x + m[3]! * y + m[5]!;
  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    Math.max(Math.abs(a), Math.abs(b)) > 1e8
  )
    throw Error("Vector limit");
  return [a, b];
}
