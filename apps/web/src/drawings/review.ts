import type { Analysis, Element } from "./schema.ts";
import { fields } from "./schema.ts";
const key = (s: string | null) =>
  s?.normalize("NFKC").toLowerCase().replace(/\s/g, "") ?? "";
export function identity(a: Analysis, e: Element) {
  const instance = e.additional_properties.instanceId;
  if (typeof instance === "string" && instance.trim())
    return JSON.stringify(["instance", instance.trim()]);
  if (e.cad) return JSON.stringify(["cad", a.drawing.id, e.cad.id]);
  const p = e.source_references[0];
  const axis = ["axis", "grid", "zone"].map((k) =>
    key(String(e.additional_properties[k] ?? "")),
  );
  // This key selects review candidates only. File/page IDs identify views,
  // not physical instances. Without a named location, require a matching
  // anchor as well as the tag and scope; never merge or post on this basis.
  const tag = key(e.tag_or_name);
  const location = key(String(e.additional_properties.location ?? ""));
  const anchor = location ? ["location", location] : ["anchor", p?.x, p?.y];
  return JSON.stringify([
    "review",
    a.session_id,
    tag && (location || p) ? anchor : [a.drawing.id, e.element_id],
    ...axis,
    key(e.floor_level ?? a.drawing.floor_level),
    tag,
  ]);
}
// A repeated mark is a review candidate, never a unique posting identifier.
export function postingIdentity(a: Analysis, e: Element) {
  const instance = e.additional_properties.instanceId;
  return typeof instance === "string" && instance.trim()
    ? identity(a, e)
    : JSON.stringify(["source", a.drawing.id, e.element_id]);
}
export function conflictIndex(all: Analysis[]) {
  const byMark = new Map<string, { other: Analysis; f: Element }[]>();
  for (const other of all)
    for (const f of other.extracted_elements) {
      if (!f.tag_or_name || f.review_status === "rejected") continue;
      const id = identity(other, f),
        group = byMark.get(id) ?? [];
      group.push({ other, f });
      byMark.set(id, group);
    }
  return byMark;
}
export function conflicts(
  a: Analysis,
  e: Element,
  all: Analysis[] | ReturnType<typeof conflictIndex>,
) {
  const issues: string[] = [];
  if (!e.tag_or_name || e.review_status === "rejected") return issues;
  const index = Array.isArray(all) ? conflictIndex(all) : all;
  for (const { other, f } of index.get(identity(a, e)) ?? []) {
    if (
      (other.drawing.id === a.drawing.id && f.element_id === e.element_id) ||
      f.review_status === "rejected" ||
      identity(a, e) !== identity(other, f)
    )
      continue;
    const values = (v: Element): Record<string, unknown> => ({
      ...v.additional_properties,
      ...v.dimensions_m,
      count: v.count,
      material_spec: v.material_spec,
      library_item_id: v.library_item_id,
    });
    const x = values(e),
      y = values(f);
    const diff = Object.keys(x).filter(
      (k) => x[k] != null && y[k] != null && String(x[k]) !== String(y[k]),
    );
    issues.push(
      [
        other.drawing.sheet_number ?? other.drawing.file_name,
        f.source_references[0]?.page,
        diff.join(", ") || "?",
      ].join(" · "),
    );
  }
  return [...new Set(issues)];
}
export function uncertain(e: Element) {
  const present = [
    ...fields.filter((k) => e.dimensions_m[k] != null),
    ...(
      [
        "count",
        "material_spec",
        "tag_or_name",
        "floor_level",
        "element_type",
      ] as const
    ).filter((k) => e[k] != null),
    ...Object.keys(e.additional_properties).filter(
      (k) => e.additional_properties[k] != null,
    ),
  ];
  if (e.openings.length) present.push("openings");
  if (e.geometry.coordinates.length || e.geometry.segments.length)
    present.push("geometry");
  return [
    ...new Set([
      ...(e.classification &&
      ["ambiguous", "unclassified"].includes(e.classification.status)
        ? ["category_id"]
        : []),
      ...(e.conflicting_fields ?? []),
      ...(e.field_evidence.some((f) => f.field === "size_review") &&
      !e.field_evidence.some(
        (f) =>
          f.method === "manual" &&
          (f.field === "properties" || fields.some((k) => f.field === k)),
      )
        ? ["size"]
        : []),
      ...present.filter(
        (k) =>
          !e.field_evidence.some(
            (x) =>
              (x.field === k ||
                x.field === "dimensions_m." + k ||
                (x.field === "properties" &&
                  Object.hasOwn(e.additional_properties, k))) &&
              (["written", "manual"].includes(x.method) ||
                (x.method === "measured" && x.quote)),
          ),
      ),
    ]),
  ];
}
