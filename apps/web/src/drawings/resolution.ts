import { categories, choices } from "./bridge.ts";
import {
  normalize,
  symbols,
  orientOpening,
  stripView,
} from "./observations.ts";
import type { Analysis, Element } from "./schema.ts";
import type { Mark } from "./reader.ts";

// Inflection only. Item IDs and category membership always come from the catalogue.
const roots = new Map(
  Object.entries({
    ابواب: "باب",
    شبابيك: "شباك",
    نوافذ: "شباك",
    نافذة: "شباك",
    جدران: "جدار",
    حوائط: "جدار",
    حائط: "جدار",
    ساندة: "ساند",
    اعمدة: "عمود",
    اسقف: "سقف",
    سقوف: "سقف",
    جسور: "جسر",
    اعتاب: "عتب",
    اسس: "اساس",
    خرسانية: "خرساني",
    واجهات: "واجهة",
    قواطع: "قاطع",
    انابيب: "انبوب",
    طرق: "طريق",
    انفاق: "نفق",
    ركائز: "ركيزة",
    slabs: "slab",
    facades: "façade",
    bridges: "bridge",
    staircases: "staircase",
  }),
);
const phrase = (s: string) =>
  normalize(s)
    .split(" ")
    .map((v) => {
      const word = v.replace(/^ال(?=[ء-ي]{3})/u, "");
      return (
        roots.get(word) ??
        (/^[a-z]{3,}s$/.test(word) && !word.endsWith("ss")
          ? word.slice(0, -1)
          : word)
      );
    })
    .join(" ");
const contains = (text: string, key: string) =>
  (" " + text + " ").includes(" " + key + " ");
function terms(ar: string, en: string, division = false) {
  const names = [ar, en, ...ar.split(/\s+و(?=\p{L}{3})|\s*[/،]\s*/u)];
  // Coordinated adjectives share the final noun. Never index a bare modifier.
  const pair = en.match(/^(\w+) (?:&|and) (\w+) (\w+)$/i);
  if (pair && !division)
    names.push(pair[1] + " " + pair[3], pair[2] + " " + pair[3]);
  else if (division || en.includes("&"))
    names.push(...en.split(/\s*(?:,|&|\/|\band\b)\s*/iu));
  return [...new Set(names.map(phrase).filter((x) => x.length >= 3))];
}
function catalog() {
  return categories().flatMap((c) => [
    { cat: c.id, id: null, terms: terms(c.name.ar, c.name.en, true) },
    ...choices(c.id).map((i) => ({
      cat: c.id,
      id: i.id,
      terms: terms(i.ar, i.en),
    })),
  ]);
}
type Index = ReturnType<typeof catalog>;
function classify(e: Element, index: Index) {
  if (e.conflicting_fields?.includes("element_type")) return;
  const context = phrase([e.element_type, e.tag_or_name].join(" "));
  const matches = index.flatMap((entry) =>
    entry.terms.flatMap((term) => {
      if (!contains(context, term)) return [];
      const source = e.field_evidence.find(
        (f) =>
          f.method === "written" &&
          ["tag_or_name", "element_type"].includes(f.field) &&
          contains(phrase(f.quote ?? ""), term),
      );
      if (!source) return [];
      if (
        /(?:^| )(?:not|non|ليس|غير|بدون) $/iu.test(
          context.slice(0, context.indexOf(term)),
        )
      )
        return [];
      return [{ ...entry, source, term }];
    }),
  );
  const specific = matches.filter(
    (x) => !matches.some((y) => x.term !== y.term && contains(y.term, x.term)),
  );
  if (!specific.length || new Set(specific.map((x) => x.cat)).size !== 1)
    return;
  const hit = specific[0]!;
  e.category_id = hit.cat;
  const mark = (field: string, f: typeof hit.source) => {
    if (
      e.field_evidence.length < 500 &&
      !e.field_evidence.some((x) => x.field === field)
    )
      e.field_evidence.push({ ...f, field });
  };
  mark("category_id", hit.source);
  const items = specific.filter((x) => x.id);
  if (new Set(items.map((x) => x.id)).size === 1) {
    e.library_item_id = items[0]!.id;
    mark("library_item_id", items[0]!.source);
  }
}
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
      !skip(f.field) &&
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
  e.review_status === "pending" &&
  e.extraction_method !== "manual" &&
  !e.field_evidence.some(
    (f) => f.method === "manual" || f.method === "measured",
  );
export function resolve(a: Analysis, observations: Element[], marks: Mark[]) {
  const index = catalog(),
    byTag = new Map<string, Element[]>(),
    notes: Element[] = [];
  const register = (e: Element) => {
    if (!e.tag_or_name) return;
    const k = key(e.tag_or_name);
    if (!byTag.has(k)) byTag.set(k, []);
    byTag.get(k)!.push(e);
  };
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
              q.page === p.page && Math.hypot(p.x - q.x, p.y - q.y) < 0.006,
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
    const ids = symbols(name);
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
      (v) => !floor(e) || floor(v) === floor(e),
    );
    if (!ids.length && !matches.length && !archived.has(e)) {
      // Only an exact, unique type in the same scope can anchor an untagged fact.
      const byType = a.extracted_elements.filter(
        (v) =>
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
      if (archived.has(e)) a.extracted_elements.push(e);
      else unresolved(e);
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
        (ids.length
          ? ids.includes(key(e.tag_or_name))
          : scope &&
            contains(phrase([e.tag_or_name, e.element_type].join(" ")), scope)),
    );
    if (
      !targets.length ||
      (ids.length > 0 &&
        !floor(note) &&
        targets.some((e) => (byTag.get(key(e.tag_or_name!))?.length ?? 0) > 1))
    ) {
      if (archived.has(note)) a.extracted_elements.push(note);
      else unresolved(note);
      continue;
    }
    for (const e of targets) if (editable(e)) combine(e, note, true);
  }
  for (const m of marks) {
    const list = byTag.get(key(m.text));
    if (!list) continue;
    const level = a.sheets?.find((s) => s.page === m.page)?.floor;
    const matches = list.filter(
      (e) => !level || !e.floor_level || floor(e) === normalize(level),
    );
    const e = matches[0];
    if (!e || matches.length !== 1 || !editable(e)) continue;
    if (
      e.source_references.length < 500 &&
      !e.source_references.some(
        (p) => p.page === m.page && p.x === m.x && p.y === m.y,
      )
    ) {
      const { page, x, y } = m;
      e.source_references.push({ page, x, y });
    }
  }
  for (const e of a.extracted_elements) {
    if (!editable(e)) continue;
    e.category_id = null;
    e.library_item_id = null;
    e.field_evidence = e.field_evidence.filter(
      (f) => !["category_id", "library_item_id"].includes(f.field),
    );
    classify(e, index);
    if (e.field_evidence.length < 498) orientOpening(e);
  }
}
