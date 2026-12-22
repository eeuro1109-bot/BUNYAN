import { coordinateValue } from "../observations.ts";
import { Graph } from "../knowledge/graph.ts";
import { inspect } from "../knowledge/query.ts";
import { update } from "../knowledge/engine.ts";
import { elementId } from "../knowledge/sources.ts";
import { earthKeys } from "../earth.ts";
import { codes, units as cadUnits } from "../cad/model.ts";
import { D } from "../../boq/store.ts";
import { input, convert, units, type UnitId } from "@bunyan/units";
import { library } from "../../library/catalog.ts";
import { element, fields, type Element } from "../schema.ts";
import { nonElement, numbers } from "../classification/information.ts";
import { identity, postingIdentity, uncertain } from "../review.ts";
import {
  calculatorFor,
  missing,
  calculationMissing,
  params,
  isGeometry,
  choices,
} from "../requirements.ts";
import {
  currentSnapshot,
  key,
  type Spatial,
  type Relationship,
} from "../spatial/model.ts";
import type { RecordSet } from "../archive.ts";
import { drawingId, type BOQEntry } from "../../boq/store.ts";
import {
  registry,
  result,
  type Context,
  type Rule,
  type Subject,
  type Finding,
} from "./registry.ts";
import {
  geometry,
  dimensions,
  openings,
  calibration,
  chains,
} from "./geometry.ts";

const pass = () => result("Passed"),
  na = () => result("NotApplicable"),
  unknown = (s: string) => result("NotEvaluated", s),
  error = (s: string) => result("Error", s);
function rule(
  id: string,
  level: Rule["level"],
  ar: string,
  en: string,
  check: Rule["check"],
  required = false,
) {
  registry.register({ id, level, name: [ar, en], version: 1, required, check });
}
rule(
  "CAD01",
  "Data",
  "مرجع النموذج ووحدة القياس والطبقات",
  "CAD model, units and layer scope",
  ({ a, e }) => {
    const cfg = a.cad;
    if (!cfg) return e.cad ? error("CAD source") : na();
    if (e.source_references.every((p) => p.page !== 1))
      return error("Paper Space · Model reference required");
    if (e.cad) {
      const c = e.cad;
      const original = codes[cfg.code] ?? null;
      if (
        (cfg.unit !== original ||
          cfg.factor !== (original ? cadUnits[original] : null)) &&
        !cfg.approval.trim()
      )
        return error("CAD calibration basis");
      if (cfg.unit && cadUnits[cfg.unit] !== cfg.factor)
        return error("CAD factor");
      for (const field of ["length", "diameter"] as const) {
        if (
          !e.field_evidence.some((f) => f.origin === "cad" && f.field === field)
        )
          continue;
        const raw = c.properties[field];
        if (
          raw == null ||
          !cfg.factor ||
          (e.dimensions_m[field] !== coordinateValue(raw, cfg.factor) &&
            e.dimensions_m[field] !== raw * cfg.factor &&
            !e.field_evidence.some(
              (f) =>
                f.field === field && f.method === "manual" && f.quote?.trim(),
            ))
        )
          return error("CAD · " + field);
      }
      if (
        c.conflict ||
        cfg.excluded.includes(c.layer) ||
        c.parents.some((l) => cfg.excluded.includes(l))
      )
        return error("CAD · " + c.layer);
      if (
        c.unit !== cfg.unit ||
        c.factor !== cfg.factor ||
        c.approval !== cfg.approval
      )
        return error("CAD calibration changed");
      if (!cfg.factor && Object.keys(c.properties).length)
        return error("$INSUNITS");
      if (
        a.extracted_elements.some(
          (v) =>
            v !== e && v.review_status !== "rejected" && v.cad?.id === c.id,
        )
      )
        return error("CAD duplicate");
    }
    if (
      e.field_evidence.some(
        (f) =>
          f.origin === "cad" &&
          f.region_id &&
          cfg.inactive.includes(f.region_id),
      )
    )
      return error("CAD layer");
    return cfg.issues.length
      ? result("Warning", cfg.issues.slice(0, 3).join(" · "))
      : pass();
  },
  true,
);
rule(
  "D01",
  "Data",
  "بنية العنصر ومصادره",
  "Record and source structure",
  ({ a, e }) => {
    const parsed = element.safeParse(e);
    if (!parsed.success)
      return result("Critical", parsed.error.issues[0]?.path.join("."));
    if (
      e.field_evidence.some((f) => f.file_id && f.file_id !== a.drawing.id) ||
      (a.sheets?.length &&
        e.source_references.some(
          (p) => !a.sheets?.some((s) => s.page === p.page),
        ))
    )
      return result("Critical", "source");
    return pass();
  },
  true,
);
rule(
  "D02",
  "Data",
  "الحقول والأدلة الإلزامية",
  "Required fields and evidence",
  ({ e }) => {
    const absent = [...new Set([...missing(e), ...uncertain(e)])];
    return absent.length ? error(absent.join(", ")) : pass();
  },
  true,
);
rule(
  "D03",
  "Data",
  "وحدات القياس والتحويل إلى المتر",
  "Units and metre conversion",
  ({ e, a }) => {
    // The drawing unit of a DXF is a coordinate unit, not proof for annotations.
    const unit = e.cad
      ? e.cad.unit
      : (a.sheets?.find((s) => s.page === e.source_references[0]?.page)?.unit ??
        (a.cad ? null : a.drawing.original_unit));
    for (const f of e.field_evidence) {
      const k = fields.find(
        (x) => x === f.field.replace(/^dimensions_m\./, ""),
      );
      if (
        !k ||
        f.method !== "written" ||
        !f.quote ||
        e.dimensions_m[k] === null ||
        e.field_evidence.some(
          (x) => x.field === f.field && x.method === "manual",
        )
      )
        continue;
      const m = numbers(f.quote)
        .trim()
        .match(/^(\d+(?:\.\d+)?)\s*(mm|cm|m|مم|ملم|سم|م|ft|in)$/iu);
      if (!m) continue;
      const u = m[2]!
        .toLowerCase()
        .replace(/^(مم|ملم)$/, "mm")
        .replace(/^سم$/, "cm")
        .replace(/^م$/, "m");
      const value = input(
        m[1]!,
        u === "ft" || u === "in" ? "m" : (u as UnitId),
      );
      const q = convert(value, "m");
      const metres = new D(q.numerator.toString())
        .div(q.denominator.toString())
        .mul(u === "ft" ? "0.3048" : u === "in" ? "0.0254" : 1);
      if (!metres.eq(e.dimensions_m[k]!))
        return result("Error", k + " · " + m[0], f);
    }
    return unit || fields.some((k) => e.dimensions_m[k] != null)
      ? pass()
      : unknown("original_unit");
  },
);
rule(
  "G01",
  "Geometry",
  "الأبعاد والمناسيب",
  "Dimensions and levels",
  dimensions,
);
rule(
  "G02",
  "Geometry",
  "استمرارية المسار وصلاحية المضلع",
  "Path and polygon integrity",
  geometry,
  true,
);
rule(
  "G03",
  "Geometry",
  "حدود الفتحات ومساحاتها",
  "Opening bounds and areas",
  openings,
  true,
);
rule(
  "G04",
  "Geometry",
  "معايرة القياسات",
  "Measurement calibration",
  calibration,
  true,
);
rule(
  "G05",
  "Geometry",
  "الأبعاد المتسلسلة والمتجهية",
  "Dimension chains and vector measurements",
  chains,
);
rule(
  "S01",
  "Semantic",
  "توافق الباب والبند",
  "Category and item mapping",
  ({ e }) => {
    const cat = e.category_id,
      c = e.classification;
    if (
      !cat ||
      !library.getCategory(cat) ||
      (e.library_item_id &&
        !choices(cat).some((i) => i.id === e.library_item_id))
    )
      return result("Critical", "category_id / library_item_id");
    let root = library.getCategory(cat);
    while (root?.parentId) root = library.getCategory(root.parentId);
    if (
      c &&
      ((c.division_id && c.division_id !== root?.id) ||
        (c.group && c.group !== cat) ||
        (c.calculator_id && c.calculator_id !== calculatorFor(e)))
    )
      return error("classification");
    return pass();
  },
  true,
);
rule(
  "S02",
  "Semantic",
  "معنى الرمز وسياق التخصص",
  "Symbol and discipline context",
  ({ e, a }) => {
    if (nonElement(e))
      return result("Critical", e.tag_or_name ?? "element_type");
    const c = e.classification;
    if (c && ["ambiguous", "unclassified"].includes(c.status))
      return error(c.status);
    if (!c || !c.discipline || !a.drawing.drawing_type)
      return unknown("discipline");
    if (
      c.evidence.some((x) => x.role === "conflict") ||
      c.discipline.toLowerCase() !== a.drawing.drawing_type.toLowerCase()
    )
      return result("Warning", c.discipline + " ↔ " + a.drawing.drawing_type);
    return pass();
  },
);
rule(
  "KG01",
  "Semantic",
  "تعارضات المعرفة وروابطها",
  "Graph conflicts and links",
  (c) => (c.graphIssue ? error(c.graphIssue) : pass()),
);
rule("P01", "Spatial", "سلامة روابط العنصر", "Link integrity", (c) => {
  if (c.broken) return result("Critical", "spatial_id");
  if (c.stale) return error("stale");
  if (!c.spatial) return error("spatial");
  if (c.spatial.limited) return error("partial");
  if (!c.links.length) return na();
  for (const l of c.links) {
    if (l.review === "rejected") continue;
    if (
      earthKeys.includes(c.e.library_item_id ?? "") &&
      ["intersection", "overlap", "contains"].includes(l.kind) &&
      l.to &&
      (l.review !== "approved" || !l.note.trim())
    )
      return error("earth_scope");
    if (
      (l.conflict && l.review !== "approved") ||
      (["sameInstance", "possibleDuplicate"].includes(l.kind) &&
        l.review === "pending")
    )
      return error(l.kind);
    if (
      l.kind === "separated" &&
      c.links.some(
        (x) =>
          x.review !== "rejected" &&
          ["connected", "overlap", "intersection", "touch"].includes(x.kind) &&
          x.to &&
          l.to &&
          [l.from, l.to].includes(x.from) &&
          [l.from, l.to].includes(x.to),
      )
    )
      return error("connected ↔ separated");
  }
  return pass();
});
rule(
  "X01",
  "CrossDrawing",
  "مقارنة العناصر والإصدارات",
  "Compare elements and revisions",
  ({ e, peers, related }) => {
    for (const x of [...peers, ...related]) {
      const b = x.e;
      if (b.review_status === "rejected" || b === e) continue;
      const diff = [
        ...fields,
        "material_spec",
        "count",
        "library_item_id",
      ] as const;
      const conflicts = diff.filter((k) => {
        const left =
            k === "count" || k === "material_spec" || k === "library_item_id"
              ? e[k]
              : e.dimensions_m[k],
          right =
            k === "count" || k === "material_spec" || k === "library_item_id"
              ? b[k]
              : b.dimensions_m[k];
        return left != null && right != null && left !== right;
      });
      if (conflicts.length || peers.includes(x))
        return {
          ...result(
            "Error",
            [
              x.a.drawing.file_name,
              x.a.drawing.revision,
              conflicts.join(", ") || "duplicate",
            ]
              .filter(Boolean)
              .join(" · "),
            b.source_references[0],
          ),
          relatedFile: x.a.drawing.id,
        };
    }
    return related.length ? pass() : na();
  },
);
rule(
  "X02",
  "CrossDrawing",
  "العدد المكتوب ومواقع المسقط",
  "Schedule versus plan count",
  ({ links }) => {
    const counts = links.filter(
      (r) =>
        r.kind === "count" &&
        r.review !== "rejected" &&
        r.proof.measured !== null &&
        r.proof.written !== null,
    );
    const mismatch = counts.find((r) => r.proof.written !== r.proof.measured);
    return mismatch
      ? result(
          mismatch.review === "approved" && mismatch.note.trim()
            ? "Warning"
            : "Error",
          mismatch.proof.written + " ↔ " + mismatch.proof.measured,
        )
      : counts.length
        ? pass()
        : unknown("count");
  },
);
rule(
  "R01",
  "Specification",
  "توفر اشتراط موثّق منطبق",
  "Applicable documented requirement",
  () => unknown("reference"),
);
rule(
  "Q01",
  "QuantityReadiness",
  "الحاسبة الفعلية",
  "Registered calculator",
  ({ e }) =>
    calculatorFor(e) ? pass() : result("Information", "awaiting_calculator"),
);
rule(
  "Q02",
  "QuantityReadiness",
  "إعدادات الحساب وسندها",
  "Calculation settings and approval",
  ({ e }) => {
    if (!calculatorFor(e)) return na();
    const absent = calculationMissing(e);
    if (absent.length) return error(absent.join(", "));
    for (const k of Object.keys(params(e)).filter((k) => !isGeometry(k))) {
      const v = e.additional_properties[k];
      if (
        !String(v ?? "").trim() ||
        (/waste/i.test(k) &&
          (!/^\d+(\.\d+)?$/.test(String(v)) || !Number.isFinite(Number(v))))
      )
        return error(k);
      if (
        !e.field_evidence.some(
          (f) =>
            [k, "properties"].includes(f.field) &&
            ["manual", "written"].includes(f.method),
        )
      )
        return error(k);
    }
    return pass();
  },
  true,
);
rule(
  "B01",
  "BOQ",
  "وحدانية المصدر والترحيل",
  "Source and duplicate posting",
  ({ a, e, entries }) => {
    const own = entries.filter(
      (x) => x.elementId === e.element_id && drawingId(x) === a.drawing.id,
    );
    if (e.calculation_status === "transferred" && !own.length)
      return error("missing_boq");
    if (
      entries.length > own.length ||
      own.length > 1 ||
      (own.length && e.calculation_status !== "transferred")
    )
      return error("duplicate");
    const r = own[0];
    if (!r) return na();
    const stored = JSON.parse(r.inputs);
    if (
      stored.session !== a.session_id ||
      stored.element?.count !== e.count ||
      stored.element?.element_id !== e.element_id ||
      stored.element?.review_status !== "approved"
    )
      return error("source");
    const used = new Set<string>();
    for (const m of r.materials) {
      const name = key(
        m.materialId,
        m.specification,
        m.grade,
        m.variant,
        m.unit,
        m.assembly,
      );
      if (
        used.has(name) ||
        m.sourceItemId !== r.id ||
        (m.quantityBasis === "net" &&
          !new D(m.netQuantity)
            .mul(new D(m.wastePercentage).plus(100))
            .div(100)
            .eq(m.supplyQuantity))
      )
        return error("materials");
      used.add(name);
    }
    if (
      r.categoryId !== e.category_id ||
      r.libraryItemId !== e.library_item_id ||
      e.review_status !== "approved" ||
      !Object.hasOwn(units, r.unit) ||
      JSON.stringify(JSON.parse(r.inputs).element.dimensions_m) !==
        JSON.stringify(e.dimensions_m)
    )
      return error("source");
    if (
      !new D(r.gross).minus(r.deductions).eq(r.net) ||
      !new D(r.net).mul(new D(r.waste).plus(100)).div(100).eq(r.supply) ||
      (r.payable !== null && (!r.reason || !r.evidence))
    )
      return error("net / supply / payable");
    return pass();
  },
);
export const scopeKeys = (e: Element) =>
  [
    "roofId",
    "foundationId",
    "roof_id",
    "foundation_id",
    "Roof ID",
    "Foundation ID",
    "excavationId",
    "excavation_id",
    "Excavation ID",
  ].flatMap((k) => {
    const v = e.additional_properties[k];
    return v != null && String(v).trim()
      ? [key(k.toLowerCase().replace(/[ _]/g, ""), String(v).trim())]
      : [];
  });
export function collision(a: Element, b: Element) {
  const p = a.additional_properties,
    q = b.additional_properties;
  return (
    a.library_item_id === b.library_item_id ||
    p.scope === "integrated" ||
    q.scope === "integrated" ||
    p.includes === b.library_item_id ||
    q.includes === a.library_item_id
  );
}
rule(
  "B02",
  "BOQ",
  "نطاق البنود المتكاملة والتفصيلية",
  "Integrated and detailed scopes",
  ({ e, scoped }) => {
    const ids = scopeKeys(e);
    if (!ids.length) return na();
    return scoped.some(
      ({ e: b }) =>
        b.review_status !== "rejected" &&
        scopeKeys(b).some((x) => ids.includes(x)) &&
        collision(e, b),
    )
      ? error("Roof ID / Foundation ID / Excavation ID")
      : pass();
  },
);
export type Phase =
  | "Extracted"
  | "Classified"
  | "ValidationPending"
  | "NeedsReview"
  | "Blocked"
  | "AwaitingCalculator"
  | "Approved"
  | "Calculated"
  | "BOQReady"
  | "Transferred";
export type Assessment = {
  findings: Finding[];
  path: Phase[];
  phase: Phase;
  canApprove: boolean;
  ready: boolean;
  canPost: boolean;
  complete: boolean;
  passed: boolean;
};
// Source snapshots are immutable after archival. Cache per context, never across users.
const results = new WeakMap<
  Context,
  { version: number; assessment: Assessment }
>();
export function evaluate(c: Context): Assessment {
  const cached = results.get(c),
    version = registry.revision();
  if (cached?.version === version) return cached.assessment;
  const assessment = assess(c);
  results.set(c, { version, assessment });
  return assessment;
}
function assess(c: Context): Assessment {
  const findings = registry.evaluate(c),
    e = c.e;
  const canApprove = !findings.some(
    (f) =>
      f.status === "Critical" ||
      (f.blocking && f.level !== "QuantityReadiness"),
  );
  const ready =
    e.review_status === "approved" &&
    !!calculatorFor(e) &&
    !findings.some((f) => f.blocking);
  const canPost =
    ready && e.calculation_status === "calculated" && !c.entries.length;
  const complete =
    !!calculatorFor(e) && !missing(e).length && !calculationMissing(e).length;
  const phase: Phase =
    e.calculation_status === "transferred"
      ? "Transferred"
      : !canApprove
        ? "Blocked"
        : !calculatorFor(e)
          ? "AwaitingCalculator"
          : e.review_status !== "approved"
            ? "NeedsReview"
            : !ready
              ? "Blocked"
              : canPost
                ? "BOQReady"
                : "Approved";
  const path: Phase[] = ["Extracted"];
  if (e.category_id) path.push("Classified");
  path.push("ValidationPending");
  if (!canApprove) path.push("Blocked");
  else if (e.review_status !== "approved") path.push("NeedsReview");
  else path.push("Approved");
  if (
    e.calculation_status === "calculated" ||
    e.calculation_status === "transferred"
  )
    path.push("Calculated");
  if (path.at(-1) !== phase) path.push(phase);
  return {
    path,
    findings,
    phase,
    canApprove,
    ready,
    canPost,
    complete,
    passed:
      findings.some((f) => f.status === "Passed") &&
      !findings.some(
        (f) =>
          f.blocking ||
          f.status === "Warning" ||
          (f.status === "NotEvaluated" && f.level !== "Specification"),
      ),
  };
}
export type Row = RecordSet;
export function contexts(
  rows: Row[],
  saved: Spatial | undefined,
  entries: BOQEntry[],
  previous?: ReadonlyMap<string, Context>,
) {
  if (
    rows.some(
      (row) =>
        row.project !== rows[0]?.project ||
        row.session !== rows[0]?.session ||
        (row.data.session_id && row.data.session_id !== row.session),
    )
  )
    throw Error("Scope");
  const s = currentSnapshot(saved, rows),
    list = new Map<string, Context>(),
    tags = new Map<string, Subject[]>(),
    scopes = new Map<string, Subject[]>();
  const graph = new Graph({
    project: rows[0]?.project ?? "",
    session: rows[0]?.session ?? "",
    user: "validation",
  });
  const held = rows.length
    ? update(graph, rows, s, new Map(), { entries })
    : new Set<string>();
  const push = (map: Map<string, Subject[]>, id: string, x: Subject) => {
    const group = map.get(id) ?? [];
    group.push(x);
    map.set(id, group);
  };
  for (const { data: a } of rows)
    for (const e of a.extracted_elements) {
      const node = graph.node(elementId(a.drawing.id, e.element_id));
      const facts = node ? inspect(graph, node, held) : null;
      const x: Context = {
        graphIssue: facts
          ? [
              ...facts.conflicts,
              ...[...facts.absent].filter((k) =>
                ["calculator", "library_item_id", "occurrence"].includes(k),
              ),
            ].join(", ")
          : "instance",
        a,
        e,
        peers: [],
        related: [],
        scoped: [],
        links: [],
        spatial: s,
        broken: false,
        stale: !!saved && !s,
        entries: [],
      };
      const k = key(a.drawing.id, e.element_id);
      if (list.has(k)) throw Error("Duplicate ID");
      list.set(k, x);
      if (e.review_status !== "rejected") {
        if (e.tag_or_name) push(tags, identity(a, e), x);
        for (const value of scopeKeys(e)) push(scopes, value, x);
      }
    }
  const records = new Map<string, BOQEntry[]>();
  for (const r of entries)
    if (r.calculatorId === "drawing")
      for (const k of [key(drawingId(r), r.elementId), r.recordId]) {
        const group = records.get(k) ?? [];
        group.push(r);
        records.set(k, group);
      }
  for (const c of list.values()) {
    c.peers = (tags.get(identity(c.a, c.e)) ?? []).filter((x) => x !== c);
    c.scoped = scopeKeys(c.e)
      .flatMap((k) => scopes.get(k) ?? [])
      .filter((x) => x !== c);
    c.entries = [
      ...new Set([
        ...(records.get(key(c.a.drawing.id, c.e.element_id)) ?? []),
        ...(records.get(postingIdentity(c.a, c.e)) ?? []),
      ]),
    ];
  }
  if (s) {
    const views = new Map(s.views.map((v) => [v.id, v])),
      points = new Map(s.occurrences.map((p) => [p.id, p]));
    const sheetIds = new Set(
      rows.flatMap((r) =>
        (r.data.sheets ?? []).map((v) => key(r.data.drawing.id, v.id, v.page)),
      ),
    );
    let broken =
      new Set(s.instances.map((i) => i.id)).size !== s.instances.length ||
      s.instances.length !==
        [...list.values()].filter((c) => c.e.review_status !== "rejected")
          .length ||
      views.size !== s.views.length ||
      points.size !== s.occurrences.length ||
      s.views.some((v) => !sheetIds.has(key(v.file, v.sheet, v.page))) ||
      s.instances.some(
        (i) =>
          !list.has(i.id) ||
          list.get(i.id)?.e.review_status === "rejected" ||
          list.get(i.id)?.e.count !== i.count ||
          JSON.stringify(list.get(i.id)?.e.dimensions_m) !==
            JSON.stringify(i.dimensions) ||
          i.id !== key(i.file, i.element),
      ) ||
      s.occurrences.some(
        (p) =>
          !list.has(p.instance) ||
          views.get(p.view)?.file !== list.get(p.instance)?.a.drawing.id,
      );
    for (const r of s.links) {
      const a = list.get(points.get(r.from)?.instance ?? ""),
        b = r.to ? list.get(points.get(r.to)?.instance ?? "") : undefined;
      if (!a || (r.to && !b) || !views.has(r.proof.view)) {
        broken = true;
        continue;
      }
      a.links.push(r);
      if (b && b !== a) {
        b.links.push(r);
        if (
          [
            "sameInstance",
            "possibleDuplicate",
            "schedule",
            "detail",
            "section",
            "elevation",
          ].includes(r.kind) &&
          r.review !== "rejected"
        ) {
          a.related.push(b);
          b.related.push(a);
        }
        if (
          ["sameInstance", "possibleDuplicate"].includes(r.kind) &&
          r.review === "approved"
        )
          b.broken = true;
      }
    }
    if (broken) for (const c of list.values()) c.broken = true;
  }
  // Retain only unchanged assessments. Reuse requires identical rule inputs,
  // including the linked records and calibration context.
  if (previous)
    for (const [k, c] of list) {
      const old = previous.get(k);
      if (
        !old ||
        old.a !== c.a ||
        old.e !== c.e ||
        old.stale !== c.stale ||
        old.broken !== c.broken ||
        old.graphIssue !== c.graphIssue ||
        old.spatial !== c.spatial
      )
        continue;
      const same = (x: Subject[], y: Subject[]) =>
        x.length === y.length &&
        x.every((v, i) => v.e === y[i]?.e && v.a === y[i]?.a);
      if (
        same(old.related, c.related) &&
        same(old.peers, c.peers) &&
        same(old.scoped, c.scoped) &&
        old.entries.length === c.entries.length &&
        old.entries.every((v, i) => v === c.entries[i])
      ) {
        const prior = results.get(old);
        if (prior) results.set(c, prior);
      }
    }
  return list;
}
