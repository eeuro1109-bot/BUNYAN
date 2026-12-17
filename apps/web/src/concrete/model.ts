import {
  netQuantity,
  concreteWorks,
  calculateConcreteRow,
  concreteMix,
  formworkArea,
  concreteVolume,
  type ConcreteRow,
} from "@bunyan/boq-library";
export const items = concreteWorks.items;
export type Item = (typeof items)[number];
export type Fields = Record<string, string>;
export type Draft = { item: Item; fields: Fields; holes: Fields[] };
export function start(item: Item): Draft {
  return {
    item,
    holes: [],
    fields: {
      count: "1",
      unit: item.unit,
      waste: String(item.wastagePercentage ?? 0),
      variant: "variants" in item ? item.variants[0] : "",
      ratio: item.id === "blinding" ? item.defaultMixRatio : "1:2:4",
      factor: "1.54",
      threshold: "0.1",
      diameterMm: "10",
      shape: "manual",
      billing: "",
      landingVolumeM3: "0",
      overlap: "0",
    },
  };
}
export function dimensions({ item, fields: f }: Draft) {
  if (item.id === "formwork")
    return [
      ...({
        manual: ["contactAreaM2"],
        column: ["lengthM", "widthM", "heightM"],
        foundation: ["lengthM", "widthM", "thicknessM"],
        beam: ["lengthM", "widthM", "exposedHeightM"],
        flat: ["lengthM", "widthM"],
      }[f.shape!] ?? []),
      "count",
    ];
  if (item.id === "precast")
    return [
      ...(f.unit === "م³"
        ? ["lengthM", "widthM", "heightM"]
        : f.unit === "م.ط"
          ? ["lengthM", "sectionM2"]
          : ["pieceM3"]),
      "count",
    ];
  return [
    ...item.requiredInputs.filter(
      (k) =>
        ![
          "variant",
          "contractClause",
          "mixRatio",
          "openings",
          "diameterMm",
        ].includes(k),
    ),
    ...(f.variant === "سقف هردي" ? ["voidVolumeM3"] : []),
  ];
}
export function unitOf({ item, fields: f }: Draft) {
  if (item.id === "blinding")
    return Number(f.thicknessM) > item.unitRule.limit ? "م³" : "م²";
  return f.unit as ConcreteRow["unit"];
}
function read(f: Fields, key: string) {
  const raw = f[key];
  if (!raw?.trim()) throw Error("missing");
  const x = Number(raw);
  if (
    !/^(?:\d+\.?\d*|\.\d+)$/.test(raw.trim()) ||
    !Number.isFinite(x) ||
    x < 0 ||
    (!x &&
      !["waste", "overlap", "landingVolumeM3", "voidVolumeM3"].includes(key)) ||
    (["count", "stepCount"].includes(key) && !Number.isSafeInteger(x))
  )
    throw Error("invalid");
  return x;
}
export function calculate(draft: Draft, id: string) {
  const { item, fields: f, holes } = draft,
    unit = unitOf(draft);
  const a: Record<string, number> = {};
  for (const key of dimensions(draft)) a[key] = read(f, key);
  const contractClause = f.clause?.trim();
  if (
    (item.requiredInputs.some((k) => k === "contractClause") || holes.length) &&
    !contractClause
  )
    throw Error("missing");
  if (item.id === "formwork" && !f.billing) throw Error("missing");
  if (item.id === "formwork" && f.shape !== "manual") {
    const base = { lengthM: a.lengthM!, widthM: a.widthM!, count: 1 };
    a.contactAreaM2 = formworkArea(
      f.shape === "column"
        ? { ...base, kind: "column", heightM: a.heightM! }
        : f.shape === "foundation"
          ? { ...base, kind: "foundation", thicknessM: a.thicknessM! }
          : f.shape === "beam"
            ? { ...base, kind: "beam", exposedHeightM: a.exposedHeightM! }
            : { ...base, kind: "flat" },
    ).toNumber();
  }
  const openings = holes.length
    ? {
        entries: holes.map((h) => ({
          widthM: read(h, "widthM"),
          heightM: read(h, "heightM"),
          count: read(h, "count"),
        })),
        thresholdM2: Number(f.threshold),
        clause: contractClause,
      }
    : [];
  const ratio = f.ratio === "custom" ? f.custom?.trim() : f.ratio;
  const inputs = {
    ...a,
    count: a.count!,
    variant: f.variant,
    openings,
    ...(contractClause ? { contractClause } : {}),
    billing: f.billing,
    diameterMm: Number(f.diameterMm),
    mixRatio: ratio,
  };
  const row = {
    rowId: id,
    itemId: item.id,
    unit,
    inputs,
    mixOrGrade: item.defaultMixRatio && item.id !== "blinding" ? ratio : null,
    wastagePercentage: item.id === "formwork" ? null : read(f, "waste"),
  } as ConcreteRow;
  const result = calculateConcreteRow(
    row,
    unit === "م²" || unit === "م³"
      ? { unit, quantity: read(f, "overlap") }
      : undefined,
  );
  if (!result.net.gt(0)) throw Error("deductions");
  const volume =
    item.defaultMixRatio === null
      ? null
      : unit === "م³"
        ? result.net
        : unit === "م²"
          ? result.net.mul(a.thicknessM!)
          : unit === "عدد"
            ? result.net.mul(a.pieceM3!)
            : item.id === "lintels"
              ? concreteVolume(a.lengthM!, a.widthM!, a.thicknessM!, a.count)
              : result.net.mul(a.sectionM2!);
  const supplied = volume?.plus(volume.mul(result.wastagePercentage).div(100));
  const mix = supplied
    ? concreteMix(supplied, ratio ?? "", Number(f.factor) as 1.52 | 1.54)
    : null;
  return { id, draft, row, result, volume, supplied, mix };
}
export type ConcreteEntry = ReturnType<typeof calculate>;
type Amount = ConcreteEntry["result"]["net"];
export function totals(rows: ConcreteEntry[]) {
  const sum = (get: (x: ConcreteEntry) => Amount | null | undefined) =>
    rows.reduce((acc, x) => acc.plus(get(x) ?? 0), netQuantity(0, 0, 0).net);
  return {
    net: sum((x) => x.volume),
    wetM3: sum((x) => x.mix?.wetM3),
    dryM3: sum((x) => x.mix?.dryM3),
    bags: sum((x) => x.mix?.bags50Kg),
    sand: sum((x) => x.mix?.sandM3),
    gravel: sum((x) => x.mix?.gravelM3),
    steel: sum((x) => (x.row.itemId === "steel" ? x.result.total : null)),
  };
}
