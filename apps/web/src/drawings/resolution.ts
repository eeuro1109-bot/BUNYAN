import { phrase, contains } from "./classification/terms.ts";
import { information, nonElement } from "./classification/information.ts";
import {
  normalize,
  symbols,
  orientOpening,
  stripView,
} from "./observations.ts";
import type { Analysis, Element } from "./schema.ts";
import type { Mark } from "./reader.ts";

const key = (s: string) => {
  const v = stripView(s);
  return symbols(v).length ? normalize(v).replace(/\s+(?=\d)/g, "") : phrase(v);
};
const floor = (e: Element) => normalize(e.floor_level ?? "");
function combine(dest: Element, from: Element, shared = false) {
  const conflict = (k: string) => {
    if (!dest.conflicting_fields?.includes(k))
      (dest.conflicting_fields ??= []).push(k);
  };
  const skip = (k: string) =>
    shared &&
    [
      "tag_or_name",
      "element_type",
      "count",
      "floor_level",
      "category_id",
      "library_item_id",
    ].includes(k);
  const merge = (
    target: Record<string, unknown>,
    values: Record<string, unknown>,
  ) => {
    for (const [k, v] of Object.entries(values)) {
      if (skip(k) || v == null || dest.conflicting_fields?.includes(k))
        continue;
      const old = target[k];
      if (old == null) {
        target[k] = v;
        continue;
      }
      if (String(v) === String(old)) continue;
      const direct = (e: Element) =>
        e.field_evidence.some(
          (f) => f.field === k && ["written", "manual"].includes(f.method),
        );
      if (direct(dest) && !direct(from)) {
        conflict(k);
        continue;
      }
      if (!direct(dest) && direct(from)) {
        target[k] = v;
        continue;
      }
      if (k === "element_type" || k === "material_spec") {
        const a = phrase(String(old)),
          b = phrase(String(v));
        if (contains(a, b)) continue;
        if (contains(b, a)) {
          target[k] = v;
          continue;
        }
      }
      const proofs = dest.field_evidence.filter((f) => f.field === k);
      if (
        proofs.length &&
        proofs.every((f) => f.method === "inferred") &&
        from.field_evidence.some((f) => f.field === k && f.method === "written")
      ) {
        target[k] = v;
        continue;
      }
      conflict(k);
      target[k] = null;
    }
  };
  for (const k of from.conflicting_fields ?? []) {
    if (skip(k)) continue;
    conflict(k);
    if (Object.hasOwn(dest.dimensions_m, k))
      Object.assign(dest.dimensions_m, { [k]: null });
    else if (k === "count") dest.count = null;
    else if (Object.hasOwn(dest.additional_properties, k))
      dest.additional_properties[k] = null;
  }
  merge(dest.dimensions_m, from.dimensions_m);
  merge(dest.additional_properties, from.additional_properties);
  merge(dest, {
    count: from.count,
    material_spec: from.material_spec,
    element_type: from.element_type,
  });
  if (!shared) {
    for (const k of ["geometry", "openings"] as const) {
      const has = (e: Element) =>
        k === "geometry"
          ? e.geometry.shape ||
            e.geometry.coordinates.length ||
            e.geometry.segments.length
          : e.openings.length;
      if (!has(from)) continue;
      if (!has(dest)) Object.assign(dest, { [k]: from[k] });
      else if (JSON.stringify(dest[k]) !== JSON.stringify(from[k])) conflict(k);
    }
  }
  if (!shared)
    for (const p of from.source_references) {
      if (dest.source_references.length >= 500) break;
      if (
        !dest.source_references.some(
          (x) => x.page === p.page && x.x === p.x && x.y === p.y,
        )
      )
        dest.source_references.push(p);
    }
  for (const f of from.field_evidence) {
    if (dest.field_evidence.length >= 500) break;
    if (
      !skip(f.field.replace(/_(?:header|unit|review)$/, "")) &&
      !dest.field_evidence.some(
        (x) =>
          x.page === f.page &&
          x.x === f.x &&
          x.y === f.y &&
          x.field === f.field &&
          x.origin === f.origin &&
          x.region_id === f.region_id &&
          JSON.stringify(x.region_box) === JSON.stringify(f.region_box) &&
          x.model === f.model &&
          x.method === f.method &&
          x.quote === f.quote,
      )
    )
      dest.field_evidence.push(f);
  }
}
const editable = (e: Element) =>
  !e.cad &&
  e.classification?.status !== "manual" &&
  e.review_status === "pending" &&
  e.extraction_method !== "manual" &&
  !e.field_evidence.some(
    (f) => f.method === "manual" || f.method === "measured",
  );
export function resolve(
  a: Analysis,
  observations: Element[],
  _marks: Mark[],
  refreshed?: (f: Element["field_evidence"][number]) => boolean,
) {
  // Matching tags identify a family, not a physical location.
  function sameSite(v: Element, e: Element) {
    if (v.element_id && v.element_id === e.element_id) return true;
    if (v.cad || e.cad) return !!v.cad && v.cad.id === e.cad?.id;
    const a = v.source_references[0],
      b = e.source_references[0];
    if (!a || !b || a.page !== b.page || a.x !== b.x || a.y !== b.y)
      return false;
    if (
      v.element_type &&
      e.element_type &&
      phrase(v.element_type) !== phrase(e.element_type)
    )
      return false;
    const marks = (x: Element) =>
      x.field_evidence.find(
        (f) => f.field === "tag_or_name" && f.origin === "cad",
      )?.region_id;
    if (marks(v) && marks(e) && marks(v) !== marks(e)) return false;
    return ["instanceId", "axis", "grid", "location", "zone"].every(
      (k) =>
        v.additional_properties[k] == null ||
        e.additional_properties[k] == null ||
        v.additional_properties[k] === e.additional_properties[k],
    );
  }
  const byTag = new Map<string, Element[]>(),
    notes: Element[] = [];
  const register = (e: Element) => {
    if (!e.tag_or_name) return;
    const k = key(e.tag_or_name);
    if (!byTag.has(k)) byTag.set(k, []);
    byTag.get(k)!.push(e);
  };
  // Retire only machine observations replaced by a successful read of the same scope.
  if (refreshed) {
    const anchor = (e: Element) =>
      JSON.stringify([key(e.tag_or_name ?? ""), e.source_references[0]]);
    const fresh = new Map<string, Element[]>();
    for (const e of observations) {
      const k = anchor(e),
        list = fresh.get(k) ?? [];
      list.push(e);
      fresh.set(k, list);
    }
    a.extracted_elements = a.extracted_elements.filter((e) => {
      if (
        !editable(e) ||
        !e.field_evidence.length ||
        !e.field_evidence.every(refreshed)
      )
        return true;
      const match = fresh.get(anchor(e))?.shift();
      if (match) match.element_id = e.element_id;
      return false;
    });
  }
  // Re-index untouched legacy fragments too, keeping the first stored ID.
  const prior = a.extracted_elements.filter(
    (e) => editable(e) && !!e.tag_or_name,
  );
  const archived = new Set(prior);
  a.extracted_elements = a.extracted_elements.filter((e) => !archived.has(e));
  for (const e of a.extracted_elements) register(e);
  const unresolved = (e: Element) => {
    const sheet = a.sheets?.find(
      (s) => s.page === e.source_references[0]?.page,
    );
    if (sheet) sheet.unresolved = (sheet.unresolved ?? 0) + 1;
  };
  // Establish floor-qualified identities before considering unscoped details.
  const fragments = [...prior, ...observations].map((e) => ({
    e,
    qualified: !!symbols(e.tag_or_name ?? "").length,
  }));
  for (const { e } of fragments.sort(
    (x, y) =>
      Number(y.qualified) - Number(x.qualified) ||
      Number(!!y.e.floor_level) - Number(!!x.e.floor_level),
  )) {
    const name = stripView(e.tag_or_name ?? "");
    if (
      !archived.has(e) &&
      !/^(?:all|typical|جميع|كافة|كل)\s/iu.test(name) &&
      nonElement(e)
    ) {
      unresolved(e);
      continue;
    }
    if (!name) {
      // Only coalesce anonymous sightings sharing the page, anchor, type and written evidence.
      const p = e.source_references[0]!;
      const same = a.extracted_elements.find(
        (v) =>
          !v.tag_or_name &&
          v.element_type === e.element_type &&
          floor(v) === floor(e) &&
          v.source_references.some(
            (q) =>
              sameSite(v, e) && q.page === p.page && q.x === p.x && q.y === p.y,
          ) &&
          v.field_evidence.some(
            (f) =>
              f.quote &&
              e.field_evidence.some(
                (g) => g.field === f.field && g.quote === f.quote,
              ),
          ),
      );
      if (same) {
        if (editable(same)) combine(same, e);
        continue;
      }
      if (
        e.element_type ||
        e.geometry.shape ||
        e.geometry.coordinates.length ||
        e.geometry.segments.length
      ) {
        a.extracted_elements.push(e);
      } else unresolved(e);
      continue;
    }
    const ids = symbols(name).filter(
      (id) => !["grade", "sheet"].includes(information(id)),
    );
    if (/^(?:all|typical|جميع|كافة|كل)\s/iu.test(name) || ids.length > 1) {
      notes.push(e);
      continue;
    }
    if (ids.length === 1 && !e.element_type && name !== ids[0]) {
      e.element_type = name.replace(ids[0]!, "").trim() || null;
      const f = e.field_evidence.find((f) => f.field === "tag_or_name");
      if (f && e.element_type && e.field_evidence.length < 500)
        e.field_evidence.push({ ...f, field: "element_type" });
    }
    e.tag_or_name = ids[0] ?? name;
    const matches = (byTag.get(key(e.tag_or_name)) ?? []).filter(
      (v) => (!floor(e) || floor(v) === floor(e)) && sameSite(v, e),
    );
    if (!ids.length && !matches.length && !archived.has(e)) {
      // Only an exact, unique type in the same scope can anchor an untagged fact.
      const byType = a.extracted_elements.filter(
        (v) =>
          sameSite(v, e) &&
          v.element_type &&
          phrase(v.element_type) === phrase(name) &&
          (!floor(e) || floor(e) === floor(v)),
      );
      if (byType.length === 1) {
        for (const f of e.field_evidence) {
          if (f.field === "tag_or_name") f.field = "element_type";
          else if (f.field !== "floor_level") f.method = "inferred";
        }
        if (editable(byType[0]!)) combine(byType[0]!, e);
        continue;
      }
      if (byType.length > 1) {
        unresolved(e);
        continue;
      }
    }
    if (matches.length > 1) {
      register(e);
      a.extracted_elements.push(e);
      unresolved(e);
      continue;
    }
    const dest = matches[0];
    if (dest) {
      if (editable(dest)) combine(dest, e);
      else if (archived.has(e)) a.extracted_elements.push(e);
      else if (
        e.field_evidence.some(
          (f) => f.origin === "vision" || f.origin === "ocr",
        ) &&
        dest.review_status !== "rejected"
      ) {
        const diff = [
          ...Object.keys(e.dimensions_m),
          "count",
          "material_spec",
        ].filter((k) => {
          const val = (x: Element) =>
            k in x.dimensions_m
              ? x.dimensions_m[k as keyof Element["dimensions_m"]]
              : x[k as "count" | "material_spec"];
          return val(e) != null && val(dest) != null && val(e) !== val(dest);
        });
        if (diff.length) {
          const note = (
            name +
            " · p" +
            e.source_references[0]!.page +
            " · " +
            diff
              .map(
                (k) =>
                  k +
                  " " +
                  (e.field_evidence.find((f) => f.field === k)?.quote ?? ""),
              )
              .join(" / ")
          ).slice(0, 3000);
          const issues = a.project_report.dimension_conflicts;
          if (issues.length < 500 && !issues.includes(note)) issues.push(note);
          if (dest.calculation_status !== "transferred")
            dest.conflicting_fields = [
              ...new Set([...(dest.conflicting_fields ?? []), ...diff]),
            ];
        }
      }
    } else {
      register(e);
      a.extracted_elements.push(e);
    }
  }
  for (const note of notes) {
    const name = note.tag_or_name!,
      ids = symbols(name).map(key);
    const scope = phrase(name.replace(/^\S+\s+/u, ""));
    const targets = a.extracted_elements.filter(
      (e) =>
        e.tag_or_name &&
        (!floor(note) || floor(note) === floor(e)) &&
        note.source_references[0]?.page === e.source_references[0]?.page &&
        (ids.length
          ? ids.includes(key(e.tag_or_name))
          : scope &&
            contains(phrase([e.tag_or_name, e.element_type].join(" ")), scope)),
    );
    if (
      !targets.length ||
      (ids.length > 0 &&
        targets.some((e) => (byTag.get(key(e.tag_or_name!))?.length ?? 0) > 1))
    ) {
      if (archived.has(note)) a.extracted_elements.push(note);
      else unresolved(note);
      continue;
    }
    for (const e of targets) if (editable(e)) combine(e, note, true);
  }
  // Unqualified text marks remain in the page index. A reference in a
  // note or legend cannot create a new physical occurrence.
  for (const e of a.extracted_elements) {
    if (!editable(e)) continue;
    e.category_id = null;
    e.library_item_id = null;
    e.field_evidence = e.field_evidence.filter(
      (f) => !["category_id", "library_item_id"].includes(f.field),
    );
    if (e.field_evidence.length < 498) orientOpening(e);
  }
}
