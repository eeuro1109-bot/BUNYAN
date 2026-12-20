import { postingIdentity, uncertain } from "./review.ts";

import { earthResult } from "./earth.ts";
import { earthworksDivision } from "@bunyan/boq-library";
import { evaluate } from "./validation/engine.ts";
import type { Context } from "./validation/registry.ts";
import { units } from "@bunyan/units";
import { area, row, D } from "@bunyan/clearing";
import { library } from "../library/catalog.ts";
import { construction } from "../boq/adapters.ts";
import { type NewEntry } from "../boq/store.ts";
import * as c from "../concrete/model.ts";
import * as m from "../masonry/model.ts";

export * from "./requirements.ts";
import {
  adapterFor,
  calculatorFor,
  missing,
  calculationMissing,
  params,
  earthItems,
  clearing,
  str,
} from "./requirements.ts";
export function calculate(context: Context): NewEntry | null {
  const a = context.a;
  let e = context.e;
  const gate = evaluate(context);
  if (!gate.canApprove || e.review_status !== "approved") throw Error("Review");
  if (!calculatorFor(e)) return null;
  if (!gate.ready) throw Error("Review");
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
  const def = library.getItem(result.libraryItemId ?? "");
  if (
    result.categoryId !== e.category_id ||
    result.libraryItemId !== e.library_item_id ||
    !Object.hasOwn(units, result.unit) ||
    (def && def.unit !== result.unit) ||
    !new D(result.gross).isFinite() ||
    new D(result.gross).lt(result.deductions ?? 0)
  )
    throw Error("BOQ");
  const materialKeys = new Set<string>();
  for (const m of result.materials ?? []) {
    const k = JSON.stringify([
      m.materialId,
      m.unit,
      m.specification,
      m.grade,
      m.variant,
      m.assembly,
    ]);
    if (
      materialKeys.has(k) ||
      !Object.hasOwn(units, m.unit) ||
      (m.quantityBasis === "inclusive" &&
        (!m.supplyQuantity || new D(m.supplyQuantity).lt(m.netQuantity)))
    )
      throw Error("Material");
    materialKeys.add(k);
  }
  return {
    ...result,
    calculatorId: "drawing",
    recordId: postingIdentity(a, e),
    elementId: id,
    source: "drawing",
    specification: e.material_spec ?? "",
    inputs: JSON.stringify({
      drawing: a.drawing,
      session: a.session_id,
      element: context.e,
      calculator: result.inputs,
    }),
    payable: result.payable ?? null,
    reason: result.reason || "Pending contractual approval",
    evidence: a.drawing.file_name,
  };
}
