import { blank, type Analysis, type Element } from "./schema.ts";
import { type Mark, type Reader, titleBlock, pageIndex } from "./reader.ts";
import { categories, choices, missing } from "./bridge.ts";
import { identity } from "./review.ts";
import { vision } from "./vision.ts";
const numbers = (v: string) =>
  v
    .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
    .replaceAll("٫", ".");
const normalize = (v: string) =>
  numbers(v)
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/[\u064b-\u065fـ]/g, "")
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();
import { D } from "../boq/store.ts";
const unit: Record<string, string> = {
  mm: "0.001",
  ملم: "0.001",
  مم: "0.001",
  cm: "0.01",
  سم: "0.01",
  m: "1",
  م: "1",
  ft: "0.3048",
  in: "0.0254",
};
const names = {
  tag_or_name: "mark|tag|id|ref|رمز|الرمز|وسم|رمز العنصر",
  length: "length|الطول|طول|L",
  width: "width|العرض|عرض|W",
  height: "height|ارتفاع|الارتفاع|H",
  thickness: "thickness|سمك|السماكة|السمك|سماكة|thk",
  depth: "depth|العمق|عمق",
  diameter: "diameter|dia|قطر|القطر|Ø|⌀|Φ",
  count: "count|quantity|qty|nos|عدد|العدد|الكمية",
  level: "level|elevation|منسوب|المنسوب|RL",
  material_spec: "material|specification|spec|grade|المواصفة|المادة|الصنف",
  element_type: "type|description|نوع|النوع|الوصف",
  floor_level: "floor|storey|طابق|الطابق",
};
type Key = keyof typeof names;
const keys = Object.keys(names) as Key[];
const label = new RegExp(
  "(^|[\\s,،;|])(" +
    Object.values(names).join("|") +
    ")\\s*(?:[:=]|(?=\\s*[+−.\\d-]))\\s*",
  "giu",
);
const matchKey = (s: string) =>
  keys.find((k) =>
    names[k].split("|").some((x) => x.toLowerCase() === s.toLowerCase()),
  );
function proof(e: Element, field: string, m: Mark, quote = m.text) {
  const { page, x, y } = m;
  e.field_evidence.push({
    page,
    x,
    y,
    field,
    quote: quote.slice(0, 3000),
    method: "written",
  });
}
function assign(e: Element, k: Key, v: string, m: Mark, header?: Mark) {
  v = numbers(v)
    .trim()
    .replace(/^[:=]\s*/, "")
    .replace("−", "-");
  if (!v) return;
  const n = v.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(mm|cm|m|ft|in|ملم|مم|سم|م)?$/iu,
  );
  if (k === "count") {
    if (!n || n[2] || !Number.isSafeInteger(+v) || +v < 1 || +v > 1e8) return;
    e.count = +v;
  } else if (k === "level" || k in e.dimensions_m) {
    const u =
      n?.[2] ??
      header?.text.match(
        /(?:\(|\[|\s)(mm|cm|m|ft|in|ملم|مم|سم|م)[)\]]?$/iu,
      )?.[1];
    if (!n || !u) return;
    const value = new D(n[1]!).times(unit[u.toLowerCase()]!).toNumber();
    if (!Number.isFinite(value) || Math.abs(value) > 1e9) return;
    if (k === "level") e.additional_properties.level = value;
    else if (value > 0)
      e.dimensions_m[k as keyof Element["dimensions_m"]] = value;
    else return;
  } else
    e[k as "tag_or_name" | "element_type" | "material_spec" | "floor_level"] =
      v;
  proof(e, k, m, header ? header.text + " · " + m.text : m.text);
  if (header) proof(e, k + "_header", header);
}
function parse(m: Mark) {
  const text = numbers(m.text).replace(
      /(?:^|\s)(\d+)\s*(?:nos\.?|pcs|قطعة|قطع)(?=\s|$)/giu,
      " count=$1",
    ),
    hits = [...text.matchAll(label)];
  // An explicit axis order is required for compact dimension strings.
  const triple = text.match(
    /^(.+?)\s+\(?([LWH]|طول|عرض|ارتفاع)\s*[×x*]\s*([LWH]|طول|عرض|ارتفاع)(?:\s*[×x*]\s*([LWH]|طول|عرض|ارتفاع))?\)?\s*[:=]\s*(\d+(?:\.\d+)?)\s*[×x*]\s*(\d+(?:\.\d+)?)(?:\s*[×x*]\s*(\d+(?:\.\d+)?))?\s*(mm|cm|m|ملم|سم|م)$/iu,
  );
  if (triple && !!triple[4] === !!triple[7]) {
    const e = blank({ page: m.page, x: m.x, y: m.y });
    e.extraction_method = "written";
    assign(e, "tag_or_name", triple[1]!, m);
    for (let i = 2; i <= 4; i++)
      if (triple[i])
        assign(e, matchKey(triple[i]!)!, triple[i + 3]! + triple[8]!, m);
    return e;
  }
  if (!hits.length) return;
  const e = blank({ page: m.page, x: m.x, y: m.y });
  e.extraction_method = "written";
  const tag = text
    .slice(0, hits[0]!.index)
    .trim()
    .replace(/^(?:section|detail|plan|مقطع|تفصيل|مسقط)\s*[:#-]?\s+/iu, "");
  if (tag) assign(e, "tag_or_name", tag, m);
  for (const [i, h] of hits.entries()) {
    const field = matchKey(h[2]!)!;
    const v = text
      .slice(h.index + h[0].length, hits[i + 1]?.index)
      .replace(/[,،;|]$/, "");
    assign(e, field, v, m);
  }
  return e.tag_or_name && e.field_evidence.length > 1 ? e : undefined;
}
function terms(...values: string[]) {
  return [
    ...new Set(
      values
        .flatMap((v) => [v, ...v.split(/\s+(?:&|\/|and)\s+/i)])
        .map(normalize)
        .filter((v) => v.length >= 3)
        .flatMap((v) => (/^[a-z ]{4,}s$/.test(v) ? [v, v.slice(0, -1)] : [v])),
    ),
  ];
}
function catalogue() {
  return categories().map((c) => ({
    category: c.id,
    terms: terms(c.name.ar, c.name.en, c.id),
    items: choices(c.id).map((i) => ({
      id: i.id,
      terms: terms(i.ar, i.en, ...(i.id.length > 4 ? [i.id] : [])),
    })),
  }));
}
function classify(e: Element, catalog: ReturnType<typeof catalogue>) {
  const context =
    " " + normalize([e.tag_or_name, e.element_type].join(" ")) + " ";
  const matches = (s: string) =>
    s.length > 2 && context.includes(" " + s + " ");
  const items = catalog.flatMap((c) =>
    c.items
      .filter((i) => i.terms.some(matches))
      .map((i) => ({ id: i.id, category: c.category })),
  );
  const cats = new Set([
    ...catalog.filter((c) => c.terms.some(matches)).map((c) => c.category),
    ...items.map((i) => i.category),
  ]);
  if (cats.size !== 1) return;
  const f = e.field_evidence.find(
    (x) =>
      x.method === "written" &&
      ["tag_or_name", "element_type"].includes(x.field) &&
      catalog.some(
        (c) =>
          c.category === [...cats][0] &&
          [...c.terms, ...c.items.flatMap((i) => i.terms)].some(
            (s) =>
              matches(s) &&
              (" " + normalize(x.quote ?? "") + " ").includes(" " + s + " "),
          ),
      ),
  );
  if (!f || f.method !== "written") return;
  e.category_id = [...cats][0]!;
  e.field_evidence.push({ ...f, field: "category_id" });
  if (items.length === 1) {
    e.library_item_id = items[0]!.id;
    e.field_evidence.push({ ...f, field: "library_item_id" });
  }
}
function candidates(marks: Mark[]) {
  const groups = new Map<number, Mark[]>();
  for (const m of marks) {
    const key = Math.round(m.y * 600);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(m);
  }
  const result: Element[] = [];
  const pageUnits = marks.filter((m) => titleBlock([m]).original_unit);
  const pageUnit = pageUnits.length === 1 ? pageUnits[0] : undefined;
  type Col = { m: Mark; k: Key };
  let headers: Col[] = [],
    last = 0;
  for (const [y, line] of [...groups].sort(([a], [b]) => a - b)) {
    line.sort((a, b) => a.x - b.x);
    const cols = line.flatMap((m) => {
      const k =
        matchKey(
          m.text
            .replace(/\s*[([]?(?:mm|cm|m|ft|in|ملم|مم|سم|م)[)\]]?$/iu, (x) =>
              x.length === m.text.length ? x : "",
            )
            .trim(),
        ) ?? matchKey(m.text);
      return k ? [{ k, m }] : [];
    });
    if (cols.length >= 2 && cols.some((h) => h.k === "tag_or_name")) {
      headers = cols;
      last = y;
      continue;
    }
    if (y - last > 35) headers = [];
    const explicit = line.map(parse).filter((e): e is Element => !!e);
    if (explicit.length) {
      result.push(...explicit);
      continue;
    }
    if (!headers.length) {
      if (
        line.length > 1 &&
        line.some((m) => /[:=]/.test(m.text)) &&
        line.every((m, i) => !i || m.x - line[i - 1]!.x < 0.14)
      ) {
        const combined = parse({
          ...line[0]!,
          text: line.map((m) => m.text).join(" "),
        });
        if (combined) {
          for (const f of combined.field_evidence) {
            const cell = line.find((m) =>
              f.field === "tag_or_name"
                ? m === line[0]
                : new RegExp(
                    "^(?:" + names[f.field as Key] + ")(?:\\s|[:=])",
                    "iu",
                  ).test(m.text),
            );
            if (cell) {
              f.x = cell.x;
              f.y = cell.y;
            }
          }
          result.push(combined);
        }
      }
      continue;
    }
    const cells = new Map<Col, Mark>();
    for (const m of line) {
      const h = headers.reduce((a, b) =>
        Math.abs(m.x - a.m.x) < Math.abs(m.x - b.m.x) ? a : b,
      );
      if (Math.abs(m.x - h.m.x) < 0.035 && !cells.has(h)) cells.set(h, m);
    }
    const tag = cells.get(headers.find((h) => h.k === "tag_or_name")!);
    if (!tag) continue;
    const e = blank({ page: tag.page, x: tag.x, y: tag.y });
    e.extraction_method = "written";
    for (const [h, m] of cells) {
      const evidenceCount = e.field_evidence.length;
      assign(e, h.k, m.text, m, h.m);
      if (
        e.field_evidence.length === evidenceCount &&
        pageUnit &&
        h.k !== "count" &&
        /^\d+(?:\.\d+)?$/.test(numbers(m.text))
      ) {
        const u = titleBlock([pageUnit]).original_unit;
        if (
          u &&
          /^(?:length|width|height|thickness|diameter|depth)$/.test(h.k) &&
          matchKey(h.m.text)
        ) {
          assign(e, h.k, m.text + u, m, h.m);
          proof(e, h.k + "_unit", pageUnit);
        }
      }
    }
    if (e.field_evidence.length > 2) {
      result.push(e);
      last = y;
    }
  }
  return result;
}
function linkViews(a: Analysis, marks: Mark[]) {
  const byTag = new Map<string, Element[]>();
  for (const e of a.extracted_elements) {
    if (!e.tag_or_name || e.review_status !== "pending") continue;
    const k = normalize(e.tag_or_name);
    if (!byTag.has(k)) byTag.set(k, []);
    byTag.get(k)!.push(e);
  }
  for (const m of marks) {
    const k = normalize(
      m.text.replace(
        /^(?:section|detail|plan|مقطع|تفصيل|مسقط)\s*[:#-]?\s+/iu,
        "",
      ),
    );
    const matches = byTag.get(k);
    if (!matches || matches.length !== 1 || !k) continue;
    const e = matches[0]!,
      floor = a.sheets?.find((s) => s.page === m.page)?.floor;
    if (floor && e.floor_level && normalize(e.floor_level) !== normalize(floor))
      continue;
    if (
      e.source_references.length < 500 &&
      !e.source_references.some(
        (x) => x.page === m.page && x.x === m.x && x.y === m.y,
      )
    )
      e.source_references.push({ page: m.page, x: m.x, y: m.y });
  }
}
const attrs = (e: Element): Record<string, unknown> => ({
  ...e.dimensions_m,
  ...e.additional_properties,
  count: e.count,
  material_spec: e.material_spec,
  element_type: e.element_type,
  category_id: e.category_id,
  library_item_id: e.library_item_id,
});
function merge(a: Analysis, e: Element) {
  const same = a.extracted_elements.filter(
    (v) => v.tag_or_name && e.tag_or_name && identity(a, v) === identity(a, e),
  );
  const values = attrs(e);
  for (const old of same) {
    const prev = attrs(old);
    const unequal = Object.keys(values).some(
      (k) =>
        values[k] != null &&
        prev[k] != null &&
        String(values[k]) !== String(prev[k]),
    );
    if (
      unequal ||
      JSON.stringify(old.geometry) !== JSON.stringify(e.geometry) ||
      JSON.stringify(old.openings) !== JSON.stringify(e.openings)
    )
      continue;
    const added = Object.keys(values).filter(
      (k) => values[k] != null && prev[k] == null,
    );
    if (old.review_status !== "pending" && added.length) continue;
    if (old.review_status === "pending") {
      for (const k of added) {
        if (k in old.dimensions_m)
          Object.assign(old.dimensions_m, { [k]: values[k] });
        else if (Object.hasOwn(e.additional_properties, k))
          old.additional_properties[k] = e.additional_properties[k]!;
        else Object.assign(old, { [k]: values[k] });
      }
      for (const p of e.source_references)
        if (
          old.source_references.length < 500 &&
          !old.source_references.some(
            (x) => x.page === p.page && x.x === p.x && x.y === p.y,
          )
        )
          old.source_references.push(p);
      for (const f of e.field_evidence)
        if (
          old.field_evidence.length < 500 &&
          !old.field_evidence.some(
            (x) =>
              x.page === f.page &&
              x.field === f.field &&
              x.x === f.x &&
              x.y === f.y,
          )
        )
          old.field_evidence.push(f);
    }
    return;
  }
  a.extracted_elements.push(e);
}
export function summarize(a: Analysis) {
  const p = a.project_report,
    items = a.extracted_elements.filter((e) => e.review_status !== "rejected");
  const groups = new Map<string, number>();
  for (const e of a.extracted_elements) e.missing_fields = missing(e);
  for (const e of items) {
    const name =
      e.element_type ??
      (e.category_id
        ? categories().find((c) => c.id === e.category_id)?.name.ar
        : null) ??
      "غير مصنف / Unclassified";
    groups.set(name, (groups.get(name) ?? 0) + 1);
  }
  p.executive_summary = [
    "Records / سجلات " + items.length,
    ...[...groups].map(([k, n]) => k + " × " + n),
  ]
    .join(" · ")
    .slice(0, 3000);
}
export async function analyzeFile(
  r: Reader,
  a: Analysis,
  signal: AbortSignal,
  visual: boolean,
  progress: (n: number) => void,
) {
  const temp = document.createElement("canvas"),
    catalog = catalogue(),
    index = [],
    metadata = [],
    systems = new Set<string>();
  for (let page = 1; page <= r.pages; page++) {
    signal.throwIfAborted();
    progress(page);
    const marks = await r.render(temp, page);
    signal.throwIfAborted();
    const data = visual ? await vision(temp, page, signal) : null;
    if (data) {
      const meta = (a.drawing_evidence ??= []);
      for (const f of data.drawing_evidence ?? []) {
        if (f.page !== page || !f.quote || f.method !== "written") continue;
        if (
          !meta.some(
            (m) =>
              m.page === page && m.field === f.field && m.quote === f.quote,
          ) &&
          meta.length < 1000
        )
          meta.push(f);
        if (
          f.field === "structural_system" &&
          data.project_report.structural_system &&
          f.quote.includes(data.project_report.structural_system)
        )
          systems.add(data.project_report.structural_system);
      }
    }
    const title = titleBlock(marks),
      floor = title.floor_level ?? data?.drawing.floor_level ?? null;
    metadata.push({
      page,
      id: a.sheets?.find((s) => s.page === page)?.id ?? crypto.randomUUID(),
      number: title.sheet_number ?? data?.drawing.sheet_number ?? null,
      revision: title.revision ?? data?.drawing.revision ?? null,
      floor,
      unit: title.original_unit ?? data?.drawing.original_unit ?? null,
    });
    index.push({ page, marks, table_candidates: pageIndex(marks) });
    for (const m of marks) {
      const s = m.text.match(
        /^(?:النظام الإنشائي|النظام الانشائي|structural system)\s*[:=]\s*(.+)$/i,
      );
      if (s) {
        systems.add(s[1]!);
        const { page, x, y } = m;
        if (
          !a.drawing_evidence?.some(
            (f) =>
              f.field === "structural_system" &&
              f.page === page &&
              f.x === x &&
              f.y === y,
          )
        )
          (a.drawing_evidence ??= []).push({
            page,
            x,
            y,
            field: "structural_system",
            quote: m.text,
            method: "written",
          });
      }
    }
    for (const e of [
      ...candidates(marks),
      ...(data?.extracted_elements ?? []),
    ]) {
      if (
        !e.tag_or_name &&
        a.extracted_elements.some(
          (v) =>
            !v.tag_or_name &&
            v.source_references.some((x) =>
              e.source_references.some(
                (y) => y.page === x.page && y.x === x.x && y.y === x.y,
              ),
            ),
        )
      )
        continue;
      e.element_id = crypto.randomUUID();
      e.category_id = null;
      e.library_item_id = null;
      e.review_status = "pending";
      e.calculation_status = "pending";
      if (!e.floor_level && floor) {
        const m = marks.find((x) => titleBlock([x]).floor_level === floor);
        if (m) {
          e.floor_level = floor;
          proof(e, "floor_level", m);
        }
      }
      classify(e, catalog);
      merge(a, e);
    }
    if (data) {
      for (const name of [
        "sheet_number",
        "revision",
        "floor_level",
        "drawing_type",
        "scale",
        "original_unit",
      ] as const) {
        const v = data.drawing[name];
        if (
          r.pages === 1 &&
          v &&
          !a.drawing[name] &&
          a.drawing_evidence?.some(
            (f) =>
              f.field === name &&
              f.page === page &&
              f.method === "written" &&
              f.quote?.includes(v),
          )
        )
          Object.assign(a.drawing, { [name]: v });
      }
      for (const k of [
        "technical_observations",
        "dimension_conflicts",
        "missing_data_alerts",
      ] as const)
        a.project_report[k] = [
          ...new Set([
            ...a.project_report[k],
            ...data.project_report[k].map((x) =>
              ("p" + page + " · " + x).slice(0, 3000),
            ),
          ]),
        ].slice(0, 500);
    }
  }
  signal.throwIfAborted();
  a.page_index = index;
  a.sheets = metadata;
  linkViews(
    a,
    index.flatMap((p) => p.marks),
  );
  const meta = (a.drawing_evidence ??= []);
  for (const m of index.flatMap((p) => p.marks)) {
    for (const [k, value] of Object.entries(titleBlock([m]))) {
      if (
        !meta.some(
          (f) =>
            f.page === m.page && f.x === m.x && f.y === m.y && f.field === k,
        ) &&
        meta.length < 1000
      )
        meta.push({
          page: m.page,
          x: m.x,
          y: m.y,
          field: k,
          method: "written",
          quote: m.text,
        });
      if (r.pages === 1 && value && !a.drawing[k as keyof Analysis["drawing"]])
        Object.assign(a.drawing, { [k]: value });
    }
  }
  if (systems.size === 1) a.project_report.structural_system = [...systems][0]!;
  if (systems.size > 1) {
    a.project_report.structural_system = null;
    a.project_report.dimension_conflicts.push(
      "Structural system · " + [...systems].join(" / "),
    );
  }
  summarize(a);
  return a;
}
