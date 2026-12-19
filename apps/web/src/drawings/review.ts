import type { Analysis, Element } from "./schema.ts";
import { fields } from "./schema.ts";
const key = (s: string | null) =>
  s?.normalize("NFKC").toLowerCase().replace(/\s/g, "") ?? "";
export function identity(a: Analysis, e: Element) {
  return JSON.stringify([
    key(e.floor_level ?? a.drawing.floor_level),
    key(e.tag_or_name),
  ]);
}
export function conflicts(a: Analysis, e: Element, all: Analysis[]) {
  const issues: string[] = [];
  if (!e.tag_or_name || e.review_status === "rejected") return issues;
  for (const other of all)
    for (const f of other.extracted_elements) {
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
          diff.join(", ") || "×2",
        ].join(" · "),
      );
    }
  return issues;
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
