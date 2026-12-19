import { D } from "@bunyan/clearing";
import { blank, type Element } from "./schema.ts";
import type { Mark } from "./reader.ts";
import { numbers, information } from "./classification/information.ts";
export { numbers };
export const normalize = (v: string) =>
  numbers(v)
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/[\u064b-\u065fـ]/g, "")
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();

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
  tag_or_name:
    "mark|tag|id|ref|symbol|code|الرمز الهندسي|كود|رمز|الرمز|وسم|رمز العنصر",
  length: "length|الطول|طول|L",
  width: "width|العرض|عرض|W",
  height: "height|ارتفاع|الارتفاع|H",
  thickness: "thickness|سمك|السماكة|السمك|سماكة|سُمك|thk",
  depth: "depth|العمق|عمق",
  diameter: "diameter|dia|قطر|القطر|Ø|⌀|Φ|ø",
  count: "count|quantity|qty|nos|pcs|قطع|قطعة|عدد|العدد|الكمية",
  level: "level|elevation|منسوب|المنسوب|RL|FFL|EL",
  material_spec: "material|specification|spec|grade|المواصفة|المادة|الصنف",
  element_type: "type|description|نوع|النوع|الوصف",
  floor_level: "floor|storey|طابق|الطابق",
};
export type Key = keyof typeof names;
const keys = Object.keys(names) as Key[];
export const matchKey = (s: string) =>
  keys.find((k) =>
    names[k].split("|").some((x) => x.toLowerCase() === s.toLowerCase()),
  );
export function proof(e: Element, field: string, m: Mark, quote = m.text) {
  if (e.field_evidence.length >= 500) return;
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
export function assign(e: Element, k: Key, v: string, m: Mark, header?: Mark) {
  v = numbers(v)
    .trim()
    .replace(/^[:=]\s*/, "")
    .replace("−", "-");
  if (!v || v.length > 3000) return;
  const previous =
    k === "level"
      ? e.additional_properties.level
      : k in e.dimensions_m
        ? e.dimensions_m[k as keyof Element["dimensions_m"]]
        : k === "count"
          ? e.count
          : null;
  const n = v.match(
    /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:\/\d+)?)\s*(mm|cm|m|ft|in|ملم|مم|سم|م)?$/iu,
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
    const [num, den = "1"] = n[1]!.split("/");
    if (+den === 0) return;
    const value = new D(num!).div(den).times(unit[u.toLowerCase()]!).toNumber();
    if (!Number.isFinite(value) || Math.abs(value) > 1e9) return;
    if (k === "level") e.additional_properties.level = value;
    else if (value > 0)
      e.dimensions_m[k as keyof Element["dimensions_m"]] = value;
    else return;
  } else
    e[k as "tag_or_name" | "element_type" | "material_spec" | "floor_level"] =
      v;
  if (previous != null || e.conflicting_fields?.includes(k)) {
    const target =
      k === "level"
        ? e.additional_properties
        : k === "count"
          ? e
          : e.dimensions_m;
    const value = Object.entries(target).find(([key]) => key === k)?.[1];
    if (previous !== value) {
      if (!e.conflicting_fields?.includes(k))
        (e.conflicting_fields ??= []).push(k);
      Object.assign(target, { [k]: null });
    }
  }
  proof(e, k, m, header ? header.text + " · " + m.text : m.text);
  if (header) proof(e, k + "_header", header);
}
// A mark can provide a fragment. Only the resolver creates register entries.
const scalar = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:/\\d+)?";
const suffix = "(?:" + Object.keys(unit).join("|") + ")";
const quantity = scalar + "\\s*" + suffix + "?";
const numeric = new RegExp(
  "(^|[\\s,،;|()])(" +
    keys
      .filter(
        (k) =>
          ![
            "tag_or_name",
            "element_type",
            "material_spec",
            "floor_level",
          ].includes(k),
      )
      .map((k) => names[k])
      .join("|") +
    ")\\s*[:=]?\\s*(" +
    quantity +
    ")(?=$|[\\s,،;|()])",
  "giu",
);
const compound = new RegExp(
  "(?:\\(?((?:[LWH]|طول|عرض|ارتفاع|سمك)(?:\\s*[×x*]\\s*(?:[LWH]|طول|عرض|ارتفاع|سمك)){1,2})\\)?\\s*[:=]?\\s*)?(" +
    quantity +
    "(?:\\s*[×x*]\\s*" +
    quantity +
    "){1,2})(?![\\p{L}\\d.])",
  "iu",
);
const textual = new RegExp(
  "(^|[\\s,،;|])(" +
    [
      names.tag_or_name,
      names.material_spec,
      names.element_type,
      names.floor_level,
    ].join("|") +
    ")\\s*[:=]\\s*",
  "giu",
);
export const stripView = (v: string) =>
  v
    .replace(
      /^(?:section|detail|plan|elevation view|مقطع|تفصيل|مسقط|قطاع)\s*[:#-]?\s+/iu,
      "",
    )
    .trim();
export const symbols = (v: string) =>
  [
    ...numbers(v).matchAll(
      /(?<![\p{L}\d])[\p{L}]{1,5}[-_]?\d{1,6}[\p{L}]?(?![\p{L}\d])/gu,
    ),
  ].map((m) => m[0]);
const clean = (s: string) =>
  s.replace(/^[\s,،;|:=()]+|[\s,،;|:=()]+$/gu, "").replace(/\s+/g, " ");
const unitAtEnd = (s: string) =>
  numbers(s).match(
    new RegExp("(?<!\\p{L})(" + suffix + ")[)\\]]?$", "iu"),
  )?.[1];
export function size(e: Element, m: Mark, header?: Mark, units?: Mark) {
  const match = numbers(m.text).match(compound);
  if (!match) return;
  const pieces = match[2]!.split(/\s*[×x*]\s*/iu);
  const axes = (
    match[1] ??
    header?.text.replace(
      /\s*[([]?(?:mm|cm|m|ft|in|ملم|مم|سم|م)[)\]]?$/iu,
      "",
    ) ??
    ""
  )
    .split(/\s*[×x*]\s*/iu)
    .map((x) => matchKey(x.trim()));
  const common =
    unitAtEnd(pieces.at(-1)!) ??
    unitAtEnd(header?.text ?? "") ??
    unitAtEnd(units?.text ?? "");
  if (
    axes.length === pieces.length &&
    new Set(axes).size === axes.length &&
    axes.every((k) => k && k in e.dimensions_m)
  ) {
    pieces.forEach((v, i) => {
      const k = axes[i]!;
      assign(e, k, unitAtEnd(v) ? v : v + (common ?? ""), m, header);
      if (units && !unitAtEnd(match[2]!) && !unitAtEnd(header?.text ?? ""))
        proof(e, k + "_unit", units);
    });
  } else {
    // A written pair is evidence of size, not necessarily of axis order.
    e.additional_properties.size =
      match[2]!.trim() + (unitAtEnd(match[2]!) ? "" : (common ?? ""));
    proof(e, "size", m);
    if (header) proof(e, "size_header", header);
    if (units && !unitAtEnd(match[2]!) && !unitAtEnd(header?.text ?? ""))
      proof(e, "size_unit", units);
  }
  return match[0];
}
export function orientOpening(e: Element) {
  const raw = e.additional_properties.size;
  if (
    typeof raw !== "string" ||
    !/(?:\b(?:doors?|windows?)\b|باب|أبواب|ابواب|شباك|شبابيك|نافذة|نوافذ)/iu.test(
      [e.tag_or_name, e.element_type].join(" "),
    )
  )
    return;
  const source = e.field_evidence.find((f) => f.field === "size");
  if (!source) return;
  const pair = raw.split(/\s*[×x*]\s*/iu);
  if (pair.length !== 2) return;
  const u = unitAtEnd(raw);
  for (const [i, k] of (["width", "height"] as const).entries()) {
    const v = pair[i]!;
    if (e.dimensions_m[k] != null || e.conflicting_fields?.includes(k))
      continue;
    assign(e, k, unitAtEnd(v) ? v : v + (u ?? ""), {
      ...source,
      text: source.quote ?? raw,
      kind: "dimension",
    });
    const last = e.field_evidence.at(-1);
    if (last?.field === k)
      Object.assign(last, { ...source, field: k, method: "inferred" });
  }
}
export function observe(m: Mark, units?: Mark) {
  const e = blank({ page: m.page, x: m.x, y: m.y });
  e.extraction_method = "written";
  let s = stripView(numbers(m.text).replaceAll("−", "-"));
  const kind = information(m.text);
  if (
    [
      "scale",
      "revision",
      "sheet",
      "grade",
      "legend",
      "space",
      "axis",
      "schedule",
    ].includes(kind)
  )
    return e;
  if (
    kind === "note" &&
    !/^(?:all|typical|جميع|كافة|كل)\s/iu.test(s) &&
    !/(?:all|جميع|كل)\s/iu.test(s)
  )
    return e;
  // Keep labels in front of a named subject attached to the same observation.
  s = s
    .replace(
      /^(height|length|width|thickness|depth|diameter|ارتفاع|طول|عرض|سماكة|سمك|عمق|قطر)\s+(?:of\s+)?([\p{L}][^:=]*?)\s*[:=]\s*(?=[\d.])/iu,
      "$2 $1=",
    )
    .replace(
      /^(?:عدد|count of|qty of)\s+([\p{L}][^:=]*?)\s*[:=]?\s+(\d+)(?=\s|$)/iu,
      "$1 count=$2",
    )
    .replace(/^(?:ملاحظة|note)\s*[:=]\s*/iu, "");
  // An explicit grade alongside a distinct element mark belongs to the specification.
  if (symbols(s).some((id) => information(id) === "unknown"))
    s = s.replace(
      /(?<![\p{L}\d])(?:C\d{2,3}(?:\/\d+)?|B\d{3}[A-Z]?|S\d{3}[A-Z]*)(?![\p{L}\d])/giu,
      (grade) => {
        if (!e.material_spec) {
          e.material_spec = grade;
          proof(e, "material_spec", m);
        }
        return " ";
      },
    );
  const compact = size(e, m, undefined, units);
  if (compact)
    s = s
      .replace(compact, " ")
      .replace(/(?:dimensions?|size|الأبعاد|ابعاد|أبعاد)\s*[:=]?\s*$/iu, " ");
  s = s
    .replace(/(?:^|\s)(\d+)\s*(?:nos\.?|pcs|قطعة|قطع)(?=\s|$)/giu, " count=$1 ")
    .replace(
      /(?:^|\s)(عدد|count|qty)\s+([^\d=:]+?)\s*[:=]\s*(\d+)(?=\s|$)/giu,
      " $2 count=$3 ",
    )
    .replace(
      /(^|\s)(height|thickness|width|length|ارتفاع|سمك|سماكة|عرض|طول)\s+(?:of\s+)?((?:all|جميع|كل)\s+[^:=]+)\s*[:=]/iu,
      "$1$3 $2=",
    );
  s = s.replace(numeric, (whole, sep: string, key: string, value: string) => {
    const k = matchKey(key)!;
    // Bare W1 and L2 are tags, not axis labels.
    if (
      /^[LWH]$/i.test(key) &&
      /^[LWH][+-]?\d/i.test(whole.trim()) &&
      !unitAtEnd(value)
    )
      return whole;
    const fallback =
      units && k !== "count" && !unitAtEnd(value)
        ? unitAtEnd(units.text)
        : undefined;
    const before = e.field_evidence.length;
    assign(e, k, value.trim() + (fallback ?? ""), m);
    if (fallback && e.field_evidence.length > before)
      proof(e, k + "_unit", units!);
    return sep + " ";
  });
  const hits = [...s.matchAll(textual)];
  for (const [i, h] of hits.entries()) {
    const k = matchKey(h[2]!)!;
    assign(e, k, clean(s.slice(h.index + h[0].length, hits[i + 1]?.index)), m);
  }
  let subject = clean(s.slice(0, hits[0]?.index))
    .replace(/(?:^|\s)(?:dimensions?|size|الأبعاد|ابعاد|أبعاد)$/iu, "")
    .trim();
  const implicit =
    subject.match(/^(\d+)\s+([\p{L}].*)$/u) ??
    subject.match(/^([\p{L}].*?)\s*(?:[:=]\s*|\s+)(\d+)$/u);
  if (implicit && !e.count) {
    const first = /^\d+$/.test(implicit[1]!);
    const noun = clean(implicit[first ? 2 : 1]!);
    if (
      !/^(?:sheet|rev|revision|scale|floor|section|detail|level|لوحة|طابق|مقطع|منسوب|مقياس|صفحة|إصدار|mm|cm|m|سم|مم|م)$/iu.test(
        noun,
      ) &&
      !/^(?:grid|axis|page|drawing|طابق|محور|رقم|لوحة|تفصيل|مقياس|مخطط|ملاحظة|note|scale|level|floor|room|detail|zone)\s/iu.test(
        noun + " ",
      ) &&
      !symbols(noun).includes(noun) &&
      noun.length > 1
    ) {
      assign(e, "count", implicit[first ? 1 : 2]!, m);
      subject = noun;
    }
  }
  const tag = e.tag_or_name ?? subject;
  if (tag && /\p{L}/u.test(tag)) {
    const ids = symbols(tag);
    const id = ids.length === 1 ? ids[0] : undefined;
    const type = id ? clean(tag.replace(id, "")) : subject;
    if (e.tag_or_name !== (id ?? tag)) assign(e, "tag_or_name", id ?? tag, m);
    if (
      !e.element_type &&
      type &&
      type !== e.tag_or_name &&
      !/^(?:tag|mark|رمز)$/iu.test(type)
    )
      assign(e, "element_type", type, m);
  }
  return e;
}
