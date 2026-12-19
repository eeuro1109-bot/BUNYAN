import { identity, conflicts, uncertain } from "./review.ts";
export { conflicts } from "./review.ts";
import { earthKeys, earthParams, earthResult } from "./earth.ts";
import { routes } from "../routes.ts";
import {
  concreteWorks,
  masonryWorks,
  earthworksDivision,
} from "@bunyan/boq-library";
import { area, row, D } from "@bunyan/clearing";
import { library } from "../library/catalog.ts";
import { construction } from "../boq/adapters.ts";
import { boq, type NewEntry } from "../boq/store.ts";
import * as c from "../concrete/model.ts";
import * as m from "../masonry/model.ts";
import { fields, type Element, type Analysis } from "./schema.ts";
export function categories(
  parent: string | null = null,
): ReturnType<typeof library.children> {
  return library.children(parent).flatMap((x) => [x, ...categories(x.id)]);
}
const earthItems = earthKeys.map((id) => {
  const r = routes.find((x) => x.path === "/takeoff/" + id)!;
  return { id, ar: r.label[0], en: r.label[1] };
});
const clearing = "site-clearing";
export interface DrawingAdapter {
  categoryId: string;
  libraryItemId: string;
  calculatorId: string;
  geometry: (e: Element) => readonly (keyof Element["dimensions_m"])[];
  settings?: (e: Element) => Record<string, readonly string[]>;
  calculate: (e: Element) => NewEntry;
}
const registered = new Map<string, DrawingAdapter>();
export function calculatorFor(e: Element) {
  const id = e.library_item_id;
  if (!id || !e.category_id) return null;
  const adapter = registered.get(id);
  if (adapter?.categoryId === e.category_id) return adapter.calculatorId;
  if (
    e.category_id === earthworksDivision.id &&
    (id === clearing || earthKeys.includes(id))
  )
    return id;
  if (
    [concreteWorks, masonryWorks].some(
      (m) => m.categoryId === e.category_id && m.items.some((i) => i.id === id),
    )
  )
    return id;
  return null;
}
export function registerDrawingAdapter(adapter: DrawingAdapter) {
  const item = library.getItem(adapter.libraryItemId);
  if (
    !adapter.calculatorId.trim() ||
    item?.categoryId !== adapter.categoryId ||
    registered.has(adapter.libraryItemId) ||
    earthKeys.includes(adapter.libraryItemId) ||
    adapter.libraryItemId === clearing ||
    [...c.items, ...m.items].some((x) => x.id === adapter.libraryItemId)
  )
    throw Error("Adapter");
  registered.set(adapter.libraryItemId, adapter);
}
function adapterFor(e: Element) {
  const adapter = registered.get(e.library_item_id ?? "");
  return adapter && adapter.categoryId === e.category_id ? adapter : undefined;
}
export function choices(category: string) {
  const known = [concreteWorks, masonryWorks]
    .filter((x) => x.categoryId === category)
    .flatMap((x) =>
      x.items.map((i) => ({
        id: i.id,
        ar: i.arabicName as string,
        en: i.englishName as string,
      })),
    );
  return [
    ...known,
    ...(category === earthworksDivision.id
      ? [
          ...earthItems,
          { id: clearing, ar: "تنظيف الموقع", en: "Site clearing" },
        ]
      : []),
    ...library.items(category).map((i) => ({ id: i.id, ...i.name })),
  ];
}
export function checkLinks(a: Analysis) {
  for (const e of a.extracted_elements) {
    if (
      (e.category_id && !library.getCategory(e.category_id)) ||
      (e.library_item_id &&
        (!e.category_id ||
          !choices(e.category_id).some((i) => i.id === e.library_item_id)))
    )
      throw Error("ID");
  }
}
const str = (v: unknown) => (v == null ? "" : String(v));
export function params(e: Element) {
  const adapter = adapterFor(e);
  if (adapter) return adapter.settings?.(e) ?? {};
  const ci = c.items.find((i) => i.id === e.library_item_id),
    mi = m.items.find((i) => i.id === e.library_item_id);
  const options: Record<string, readonly string[]> = earthParams(e);
  if (ci) {
    if ("variants" in ci) options.variant = ci.variants;
    if (ci.id !== "blinding" && ci.allowedUnits.length > 1)
      options.unit = ci.allowedUnits;
    if (ci.defaultMixRatio) {
      options.ratio = ci.id === "blinding" ? ci.mixOptions : [];
      options.factor = ["1.54", "1.52"];
    }
    if (ci.id === "formwork") {
      options.billing = ci.billing;
      options.contactAreaM2 = [];
    } else options.waste = [];
    if (
      ci.requiredInputs.some((k) => k === "contractClause") ||
      e.openings.length
    )
      options.clause = [];
    if (e.openings.length) options.threshold = ["0.1", "0.5"];
    if (ci.id === "stairs")
      for (const k of ci.requiredInputs)
        if (!["widthM", "thicknessM", "count"].includes(k)) options[k] = [];
    if (ci.id === "precast") {
      if (e.additional_properties.unit === "عدد") options.pieceM3 = [];
      if (e.additional_properties.unit === "م.ط") options.sectionM2 = [];
    }
    if (e.additional_properties.variant === "سقف هردي")
      options.voidVolumeM3 = [];
  } else if (mi) {
    options.variant = mi.variants.map((v) => v.name);
    if ("applications" in mi)
      options.application = mi.applications.map((v) => v.name);
    else if (mi.allowedUnits.length > 1) options.unit = mi.allowedUnits;
    options.waste = [];
    if (mi.id !== "dpc") {
      options.mortar = [
        ...new Set(
          m.items
            .flatMap((v) => [
              v.defaultMortar,
              ...v.variants.flatMap((x) =>
                "mortars" in x ? [...x.mortars] : [],
              ),
            ])
            .filter((x): x is NonNullable<typeof x> => !!x),
        ),
      ];
      options.mortarWaste = [];
      options.clause = [];
      if (mi.id === "aac") options.adhesive = [];
      if (mi.variants.some((v) => "grades" in v)) options.grade = ["ب", "ج"];
      if (["natural-stone", "hollow-clay", "facing-brick"].includes(mi.id)) {
        options.units = [];
        options.wet = [];
      }
    }
  }
  return options;
}
export function geometryFields(e: Element) {
  const keys: string[] = ["count"];
  const adapter = adapterFor(e);
  if (adapter) return [...keys, ...adapter.geometry(e)];
  const i = c.items.find((x) => x.id === e.library_item_id),
    j = m.items.find((x) => x.id === e.library_item_id);
  const a = e.additional_properties;
  if (earthKeys.includes(e.library_item_id ?? "")) {
    const item = e.library_item_id!,
      dims = ["length", "width"];
    if (e.geometry.coordinates.length || e.geometry.segments.length) {
      if (item === "strip") dims.shift();
      else dims.length = 0;
    }
    if (["footings", "strip", "raft", "bulk", "rock"].includes(item))
      dims.push("depth");
    else if (item === "trench") dims.push("diameter");
    else if (item !== "grading") dims.push("thickness");
    for (const k of dims) keys.push(k);
  }
  const req = i
    ? c.dimensions({
        ...c.start(i),
        fields: {
          ...c.start(i).fields,
          ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k, str(v)])),
        },
      })
    : [];
  for (const k of fields)
    if (
      req.includes(k + "M") ||
      (i?.id === "steel" && k === "diameter") ||
      (j &&
        ["length", "thickness", j.id === "dpc" ? "width" : "height"].includes(
          k,
        )) ||
      (e.library_item_id === clearing &&
        !e.geometry.coordinates.length &&
        !e.geometry.segments.length &&
        ["length", "width"].includes(k))
    )
      keys.push(k);
  return [...new Set([...keys, ...Object.keys(params(e)).filter(isGeometry)])];
}
export function missing(e: Element) {
  return [
    ...["tag_or_name", "category_id"].filter((k) => !e[k as keyof Element]),
    ...geometryFields(e).filter((k) =>
      k === "count"
        ? !e.count
        : Object.hasOwn(e.dimensions_m, k)
          ? e.dimensions_m[k as keyof Element["dimensions_m"]] == null
          : missingParams(e).includes(k),
    ),
  ];
}
export const isGeometry = (k: string) =>
  /M[23]?$|HV$|^slope[XY]$/.test(k) ||
  [
    "stepCount",
    "ground",
    "rockTop",
    "rockBottom",
    "existing",
    "design",
    "invert",
    "endGround",
    "endInvert",
    "wall",
    "bedding",
    "occupied",
  ].includes(k);
export const calculationMissing = (e: Element) =>
  missingParams(e).filter((k) => !isGeometry(k));
function missingParams(e: Element) {
  const keys: string[] = [],
    a = e.additional_properties;
  for (const [k, opts] of Object.entries(params(e)))
    if (!str(a[k]) || (opts.length && !opts.includes(str(a[k])))) keys.push(k);
  return keys;
}
export function calculate(a: Analysis, e: Element): NewEntry | null {
  if (
    e.review_status !== "approved" ||
    missing(e).length ||
    calculationMissing(e).length ||
    uncertain(e).length
  )
    throw Error("Review");
  const ci = c.items.find((i) => i.id === e.library_item_id),
    mi = m.items.find((i) => i.id === e.library_item_id);
  const d = e.dimensions_m,
    id = e.element_id;
  if (e.geometry.segments.length && !e.geometry.coordinates.length) {
    const chain = e.geometry.segments;
    if (
      chain.some(
        ([p], i) => i > 0 && p.some((v, j) => v !== chain[i - 1]![1][j]),
      )
    )
      throw Error("Path");
    if (
      e.library_item_id !== "strip" &&
      chain.at(-1)![1].some((v, j) => v !== chain[0]![0][j])
    )
      throw Error("Open boundary");
    e = {
      ...e,
      geometry: {
        ...e.geometry,
        coordinates: [
          ...chain.map((x) => x[0]),
          ...(e.library_item_id === "strip" ? [chain.at(-1)![1]] : []),
        ],
      },
    };
  }
  const properties = Object.fromEntries(
    Object.keys(params(e)).map((k) => [k, str(e.additional_properties[k])]),
  );
  const holes = e.openings.map((o) => ({
    width: str(o.width),
    height: str(o.height),
    widthM: str(o.width),
    heightM: str(o.height),
    count: str(o.count),
    kind: str(o.kind),
  }));
  const shared = {
    ...properties,
    count: str(e.count),
    description: e.tag_or_name!,
  };
  let result: NewEntry;
  const adapter = adapterFor(e);
  if (!calculatorFor(e)) return null;
  if (adapter) {
    result = adapter.calculate(e);
    if (
      result.categoryId !== e.category_id ||
      result.libraryItemId !== e.library_item_id
    )
      throw Error("ID");
  } else if (ci) {
    if (e.openings.length && !ci.requiredInputs.some((k) => k === "openings"))
      throw Error("Openings");
    const draft = c.start(ci);
    Object.assign(draft.fields, shared, {
      lengthM: str(d.length),
      widthM: str(d.width),
      heightM: str(d.height),
      thicknessM: str(d.thickness),
      diameterMm: d.diameter ? new D(d.diameter).mul(1000).toFixed() : "",
    });
    draft.holes = holes;
    result = construction(c.calculate(draft, id));
  } else if (mi) {
    const draft = m.start(mi);
    Object.assign(draft.f, shared, {
      length: str(d.length),
      width: str(d.width),
      height: str(d.height),
      thickness: new D(d.thickness!).mul(100).toFixed(),
      supply: "percentage",
      grade: properties.grade ?? "",
    });
    draft.holes = holes;
    result = construction(m.calculate(draft, id));
  } else if (e.library_item_id === clearing) {
    const polygon = e.geometry.coordinates.length > 0;
    if (e.openings.length || (polygon && e.count !== 1))
      throw Error("Geometry");
    const q = area({
      ...row(id),
      shape: polygon ? "polygon" : "rectangle",
      a: str(d.length),
      b: str(d.width),
      confirmed: true,
      points: e.geometry.coordinates.map((p) => p.join(" ")).join(";"),
    });
    result = {
      categoryId: earthworksDivision.id,
      libraryItemId: clearing,
      unit: "boq.m2",
      gross: q.value.mul(e.count!).toFixed(),
      formula: q.formula + " × " + e.count,
      ar: "تنظيف الموقع · " + e.tag_or_name,
      en: "Site clearing · " + e.tag_or_name,
    };
  } else {
    const item = earthItems.find((x) => x.id === e.library_item_id);
    if (!item) return null;
    result = earthResult(e, item.ar, item.en);
  }
  return {
    ...result,
    calculatorId: "drawing",
    recordId: identity(a, e),
    elementId: id,
    source: "drawing",
    specification: e.material_spec ?? "",
    inputs: JSON.stringify({
      drawing: a.drawing,
      session: a.session_id,
      element: e,
      calculator: result.inputs,
    }),
    payable: "0",
    reason: "Pending contractual approval",
    evidence: a.drawing.file_name,
  };
}
export function transfer(a: Analysis, e: Element, all: Analysis[]) {
  checkLinks(a);
  if (e.calculation_status !== "calculated") throw Error("Review");
  const result = calculate(a, e);
  if (
    !result ||
    conflicts(a, e, all).length ||
    boq
      .getBOQItems()
      .some(
        (x) =>
          x.calculatorId === "drawing" &&
          (x.recordId === result.recordId || x.elementId === e.element_id),
      )
  )
    throw Error("Duplicate");
  boq.addBOQItem(result);
}
