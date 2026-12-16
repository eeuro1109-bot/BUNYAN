import { routes } from "../routes.ts";
import { transferEarth } from "../boq/adapters.ts";
import {
  row,
  truckDefaults,
  type Row,
  type DocumentRule,
  type Line,
  type Scope,
  type Source,
  type Num,
  fmt,
} from "@bunyan/clearing";
import { useSyncExternalStore } from "react";
export type T = (ar: string, en: string) => string;
export const blank: Line = {
  work: "clearing",
  id: "",
  unit: "m2",
  planned: "",
  actual: "",
  accepted: "",
  contract: "",
  approval: "",
  exception: "",
};
export const workNames = (t: T) => ({
  clearing: t("تنظيف الموقع", "Clearing"),
  plants: t("إزالة النباتات", "Vegetation removal"),
  roots: t("اقتلاع الجذور", "Grubbing"),
  load: t("التحميل", "Loading"),
  haul: t("النقل", "Hauling"),
  disposal: t("التخلص", "Disposal"),
  holes: t("معالجة حفر الجذور", "Root holes"),
});
export const docs = (t: T) => ({
  civil: t("م.ب.ع 300 · البابان الأول والثاني", "Civil 300 · Ch. 1–2"),
  roads: t("الطرق والجسور R2-01 – R2-05", "Roads and bridges R2-01 – R2-05"),
  special: t("المواصفات الخاصة", "Special specifications"),
  boq: t("جدول الكميات", "BOQ"),
  contract: t("وثائق العقد", "Contract"),
  drawings: t("المخططات المعتمدة", "Approved drawings"),
  engineer: t("تعليمات المشرف", "Engineer instructions"),
});
export const unitNames = (t: T) => ({
  m2: "m²",
  m3: "m³",
  kg: "kg",
  t: "t",
  each: t("عدد", "Each"),
  lm: t("م.ط", "lm"),
  trip: t("نقلة", "Trip"),
  ls: t("مقطوعية", "LS"),
});
export const attempt = <A>(fn: () => A, t: T) => {
  try {
    return { value: fn(), error: "" };
  } catch (e) {
    const [ar, en] = e instanceof Error ? e.message.split(" | ") : [];
    return {
      value: undefined,
      error:
        ar && en
          ? t(ar, en)
          : t("تحقق من القيم والهندسة المدخلة", "Check values and geometry"),
    };
  }
};
export type Summary = {
  gross?: Num | undefined;
  loose?: Num | null | undefined;
  net?: Num | undefined;
  kg?: Num | null | undefined;
  volume?: Num | undefined;
  trips?: Num | undefined;
  count?: Num | undefined;
};
export const show = (n: Num | null | undefined) => (n ? fmt(n) : "—");
let sequence = 1;
export const newRow = (prefix: string) =>
  row(prefix + String(++sequence).padStart(2, "0"));
type Measurement = {
  engineering?: string | undefined;
  before?: string | undefined;
  supplies?: { id: string; kind: string; loose: string }[] | undefined;
};
export type SoilLine = Measurement &
  Omit<Line, "work"> & {
    rock?: boolean;
    floor?: boolean;
    imported?: boolean;
    subbase?: boolean;
    grading?: boolean;
    zones: string[];
    basis: string;
    audit: string;
  };
type Transfer = Measurement & Line & { audit: string };
let state = {
  road: false,
  ref: "special" as Source,
  doc: "",
  links: "",
  rules: [] as DocumentRule[],
  included: [] as Scope[],
  confirmed: false,
  zones: [row("Z01")],
  debris: [] as Row[],
  plants: [] as Row[],
  truck: { ...truckDefaults },
  haul: false,
  line: blank,
  lines: [] as Transfer[],
  soilLines: [] as SoilLine[],
  footingLines: [] as SoilLine[],
  stripLines: [] as SoilLine[],
  raftLines: [] as SoilLine[],
  trenchLines: [] as SoilLine[],
  fillLines: [] as SoilLine[],
  compactionLines: [] as (SoilLine & { compaction: true })[],
  bulkLines: [] as SoilLine[],
};
export type State = typeof state;
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const useSheet = () => useSyncExternalStore(subscribe, () => state);
export function set(patch: Partial<State>) {
  transferEarth(state, patch, routes);
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}
