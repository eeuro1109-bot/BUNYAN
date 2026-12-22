import type { Analysis, Element } from "../schema.ts";
import type { RecordSet } from "../archive.ts";
import { library } from "../../library/catalog.ts";
import {
  calculatorFor,
  geometryFields,
  params,
  isGeometry,
  checkLinks,
} from "../bridge.ts";
import { catalog, readAliases, type Index } from "./catalog.ts";
import { contexts, evidence, sameTerm, type Context } from "./context.ts";
import { information, nonElement } from "./information.ts";
import { contains, phrase } from "./terms.ts";
import type { Alias, Candidate, Classification } from "./model.ts";

function match(text: string, key: string) {
  if (!contains(text, key)) return false;
  return !/(?:^| )(?:not|non|without|except|ليس|غير|بدون|عدا) $/iu.test(
    text.slice(0, text.indexOf(key)),
  );
}
const wall = /\b(?:retaining|shear) wall\b|جدار (?:ساند|قص)/u;
const excavation = /\bexcavation\b|(?:^| )(?:حفريات|حفر|حفرية)(?: |$)/u;
const blinding = /\b(?:blinding|lean concrete)\b|نظافة|تعمية/u;
const foundation = /\b(?:foundation|footing)\b|(?:^| )(?:اساس|قاعدة)(?: |$)/u;
const concrete = /\b(?:reinforced concrete|concrete|rc|rcc)\b|خرسان|مسلح/u;
const steel = /\b(?:steel|metal|timber|wooden|aluminium)\b|فولاذ|خشبي|معدني/u;
function allowed(entry: Index[number], subject: string, scope: string) {
  const family = entry.terms.join(" ");
  if (wall.test(family) && !wall.test(subject)) return false;
  if (
    steel.test(subject) &&
    /\b(?:column|beam|slab)\b/.test(family) &&
    !concrete.test(subject)
  )
    return false;
  if (excavation.test(subject) && !excavation.test(family)) return false;
  if (
    blinding.test(subject) &&
    !excavation.test(subject) &&
    !blinding.test(family)
  )
    return false;
  if (
    foundation.test(family) &&
    entry.library_item_id &&
    !excavation.test(family) &&
    !concrete.test(subject + " " + scope) &&
    entry.terms.includes("foundation")
  )
    return false;
  return true;
}
function lineage(id: string | null) {
  const path = [];
  for (
    let c = id ? library.getCategory(id) : undefined;
    c;
    c = c.parentId ? library.getCategory(c.parentId) : undefined
  )
    path.unshift(c);
  return path;
}
type Match = Candidate & { direct: boolean; authority: boolean };
function rank(e: Element, ctx: Context, index: Index, aliases: Alias[]) {
  const subject = phrase([e.element_type, e.tag_or_name].join(" ")),
    scope = phrase(ctx.scope);
  const direct = ctx.proof
    .filter((f) => f.role === "direct" && f.source !== "vision")
    .map((f) => phrase(f.quote));
  const visual = ctx.proof
    .filter(
      (f) => f.source === "vision" && ["direct", "context"].includes(f.role),
    )
    .map((f) => phrase(f.quote));
  const legends = ctx.legends.map(phrase),
    near = ctx.near.map(phrase);
  const manual = aliases.filter(
    (a) =>
      (!a.scope || contains(scope, phrase(a.scope))) &&
      (sameTerm(a.term, e.tag_or_name ?? "") ||
        sameTerm(a.term, e.element_type ?? "")),
  );
  const p = e.source_references[0]!;
  for (const a of manual.slice(0, 3))
    ctx.proof.push(
      evidence(
        e,
        "dictionary",
        p,
        "legend",
        a.term + " → " + a.category_id + " / " + (a.library_item_id ?? "—"),
        a.term + "/" + a.category_id + "/" + a.library_item_id,
      ),
    );
  const facts = !!(
    e.count ||
    Object.values(e.dimensions_m).some(Boolean) ||
    e.geometry.coordinates.length ||
    e.geometry.segments.length ||
    e.additional_properties.size
  );
  const vector = ctx.proof.some((f) => f.source === "vector");
  const table = ctx.proof.some((f) => f.role === "schedule");
  const result: Match[] = [];
  for (const entry of index) {
    const alias = manual.find(
      (a) =>
        a.category_id === entry.category_id &&
        a.library_item_id === entry.library_item_id,
    );
    const legend = entry.terms.find((k) => legends.some((v) => match(v, k)));
    const word = entry.terms
      .filter(
        (k) =>
          match(subject, k) ||
          (e.conflicting_fields?.includes("element_type") &&
            direct.some((v) => match(v, k))),
      )
      .sort((a, b) => b.length - a.length)[0];
    const nearby = entry.terms.find((k) => near.some((v) => match(v, k)));
    const visualTerm = entry.terms.find((k) => visual.some((v) => match(v, k)));
    const term = alias?.term ?? legend ?? word ?? visualTerm ?? nearby;
    if (!term) continue;
    const source = !!word && direct.some((v) => match(v, word));
    const authority = !!(alias || legend);
    const category = index.find(
      (i) => i.category_id === entry.category_id && !i.library_item_id,
    );
    const contextual = !!category?.terms.some((k) => contains(scope, k));
    // Ordinal evidence weights for triage only. Geometry alone cannot assign an item.
    let score = authority ? 0.78 : source ? 0.57 : word ? 0.36 : 0.2;
    if (facts) score += 0.1;
    if (table) score += 0.06;
    if (vector) score += 0.04;
    if (contextual) score += 0.06;
    if (nearby && word) score += 0.04;
    if (visualTerm && source) score += 0.03;
    if (entry.library_item_id) score += 0.04;
    if (source && authority) score += 0.08;
    if (!allowed(entry, subject + " " + legends.join(" "), scope)) continue;
    result.push({
      category_id: entry.category_id,
      library_item_id: entry.library_item_id,
      term,
      score: Math.min(0.98, Number(score.toFixed(2))),
      direct: source,
      authority,
    });
  }
  return result
    .filter(
      (x) =>
        !result.some(
          (y) =>
            y !== x &&
            (y.direct || y.authority) &&
            !x.authority &&
            ((!x.library_item_id &&
              y.library_item_id &&
              x.category_id === y.category_id) ||
              (y.term !== x.term && contains(y.term, x.term)) ||
              (!x.library_item_id &&
                y.library_item_id &&
                y.term === x.term &&
                concrete.test(subject + " " + scope))),
        ),
    )
    .sort((x, y) => y.score - x.score);
}
function classify(e: Element, c: Context, index: Index, aliases: Alias[]) {
  const manual =
    e.classification?.status === "manual" ||
    e.field_evidence.some(
      (f) =>
        ["category_id", "library_item_id"].includes(f.field) &&
        ["manual", "measured"].includes(f.method),
    );
  const metadata = nonElement(e) && !manual;
  const ranked = metadata ? [] : rank(e, c, index, aliases);
  const best = ranked[0],
    second = ranked[1];
  const conflict =
    !!e.conflicting_fields?.length ||
    !!(
      best &&
      second &&
      (((best.direct || best.authority) &&
        (second.direct || second.authority)) ||
        best.score - second.score < 0.14)
    );
  const accept =
    best && !conflict && (best.direct || best.authority) && best.score >= 0.65;
  if (!manual) {
    e.category_id = accept ? best.category_id : null;
    e.library_item_id = accept ? best.library_item_id : null;
    e.field_evidence = e.field_evidence.filter(
      (f) => !["category_id", "library_item_id"].includes(f.field),
    );
    if (accept) {
      const f =
        c.proof.find(
          (f) =>
            ["direct", "legend"].includes(f.role) &&
            contains(phrase(f.quote), phrase(best.term)),
        ) ?? c.proof[0];
      if (f && f.source !== "dictionary" && f.source !== "vector")
        for (const field of ["category_id", "library_item_id"] as const)
          if (e[field] && e.field_evidence.length < 500)
            e.field_evidence.push({
              page: f.page,
              x: f.x,
              y: f.y,
              field,
              method: "inferred",
              origin: f.source,
              quote: f.quote,
            });
    }
  }
  const path = lineage(e.category_id),
    calculator = calculatorFor(e);
  const matched = index.find(
    (i) =>
      i.category_id === e.category_id &&
      i.library_item_id === e.library_item_id,
  );
  const status: Classification["status"] =
    manual && e.category_id
      ? "manual"
      : conflict
        ? "ambiguous"
        : e.category_id
          ? "suggested"
          : "unclassified";
  const reasons: string[] = [];
  if (manual) {
    reasons.push("correction");
    const p =
      e.field_evidence.findLast(
        (f) => f.field === "library_item_id" || f.field === "category_id",
      ) ?? e.source_references[0]!;
    c.proof.push(
      evidence(
        e,
        "manual",
        p,
        "correction",
        [e.category_id, e.library_item_id].filter(Boolean).join(" / ") || "—",
        "review",
      ),
    );
  }
  if (metadata) reasons.push("metadata");
  if (best?.direct) reasons.push("direct");
  if (best?.authority) reasons.push("mapping");
  if (c.proof.some((f) => f.role === "schedule")) reasons.push("schedule");
  if (c.proof.some((f) => f.source === "vector")) reasons.push("geometry");
  if (c.proof.some((f) => f.source === "vision")) reasons.push("vision");
  if (c.scope) reasons.push("context");
  if (conflict) reasons.push("conflict");
  if (c.proof.some((f) => f.role === "nearby")) reasons.push("nearby");
  if (!e.category_id) reasons.push("insufficient");
  if (e.category_id && !calculator) reasons.push("unavailable");
  const kind = metadata
    ? information(e.tag_or_name ?? e.element_type ?? "")
    : e.category_id || e.element_type
      ? "element"
      : "unknown";
  e.classification = {
    version: 1,
    kind,
    status,
    discipline: c.discipline,
    division_id: path[0]?.id ?? null,
    group: path.at(-1)?.id ?? null,
    type:
      e.element_type ??
      (accept ? best.term : null) ??
      matched?.terms[0] ??
      null,
    subtype:
      typeof e.additional_properties.variant === "string"
        ? e.additional_properties.variant || null
        : accept
          ? best.term
          : null,
    calculator_id: calculator,
    score: manual ? null : (best?.score ?? null),
    reasons,
    evidence: c.proof.slice(0, 60),
    alternatives: ranked
      .slice(0, 12)
      .map(({ direct, authority, ...option }) => option),
    required_geometry: geometryFields(e),
    calculation_settings: Object.keys(params(e)).filter((k) => !isGeometry(k)),
  };
  e.calculation_status =
    e.category_id && !calculator ? "awaiting_calculator" : "pending";
}
export async function classifyDocument(
  row: RecordSet,
  a: Analysis,
  signal: AbortSignal,
) {
  // Do not erase CAD, reviewed, edited or measured records on reclassification.
  a.extracted_elements = a.extracted_elements.filter(
    (e) =>
      e.cad ||
      e.review_status !== "pending" ||
      e.extraction_method === "manual" ||
      e.classification?.status === "manual" ||
      e.field_evidence.some(
        (f) => f.method === "manual" || f.method === "measured",
      ) ||
      !nonElement(e),
  );
  const index = catalog(),
    aliases = readAliases(row.project);
  const map = await contexts(a, row, signal);
  for (const [e, ctx] of map) {
    signal.throwIfAborted();
    classify(e, ctx, index, aliases);
  }
  checkLinks(a);
  return a;
}
