import { units as catalogue } from "@bunyan/units";
import { units as cadUnits } from "./cad/model.ts";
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

type Scale = { id: string; base: string; dimension: string; factor: string };
const scales = new Map<string, Scale>();
const canonical = (u: string) =>
  numbers(u)
    .replaceAll("²", "2")
    .replaceAll("³", "3")
    .replaceAll("^", "")
    .trim();
for (const [id, u] of Object.entries(catalogue)) {
  if (u.kind !== "physical") continue;
  const scale = {
    id,
    base: u.base,
    dimension: u.dimension,
    factor: new D(String(u.numerator)).div(String(u.denominator)).toFixed(),
  };
  for (const s of [id, u.symbol.ar, u.symbol.en])
    scales.set(canonical(s), scale);
}
for (const [symbol, id] of Object.entries({
  millimeters: "mm",
  millimetres: "mm",
  meters: "m",
  metres: "m",
  مليمتر: "mm",
  ملم: "mm",
  كغم: "kg",
  غم: "g",
  متر: "m",
  لتر: "L",
  ملم2: "mm2",
  ملم3: "mm3",
}))
  scales.set(symbol, scales.get(id)!);
for (const [id, factor] of Object.entries(cadUnits))
  for (const n of [1, 2, 3]) {
    const suffix = n === 1 ? "" : String(n);
    if (scales.has(id + suffix)) continue;
    scales.set(id + suffix, {
      id: id + suffix,
      base: "m" + suffix,
      dimension: n === 1 ? "length" : n === 2 ? "area" : "volume",
      factor: new D(factor).pow(n).toFixed(),
    });
  }
function scaleFor(s: string) {
  const k = canonical(s);
  return (
    scales.get(k) ??
    (/^[a-z]{5,}$/i.test(k) ? scales.get(k.toLowerCase()) : undefined) ??
    (/^(?:mm|cm|km|m|kg|ft|in)[23]?$/i.test(k)
      ? scales.get(k.toLowerCase())
      : undefined)
  );
}
export const unitAtEnd = (s: string) => {
  if (/(?:^|[×x*]\s*)[LWHBDT]$/i.test(s.trim())) return;
  const suffix = numbers(s)
    .trim()
    .replace(/بالـ?(?=ملم$|مم$|متر$|مليمتر$|سم$)/u, " ")
    .match(/(?:^|[\s:=（(\[]|\d)([\p{L}%][\p{L}²³\d/^%]*)[)\]]?$/u)?.[1];
  return suffix && scaleFor(suffix) ? suffix : undefined;
};
const extra = {
  spacing: "length",
  area: "area",
  volume: "volume",
  mass: "mass",
  density: "density",
  pressure: "pressure",
  force: "force",
  power: "power",
  flow: "volumeFlow",
  massFlow: "massFlow",
  energy: "energy",
  time: "time",
  stress: "pressure",
} as const;
export function coordinateValue(
  value: number,
  factor: number,
  power: 1 | 2 | 3 = 1,
) {
  return new D(value).mul(new D(factor).pow(power)).toNumber();
}
const names = {
  tag_or_name:
    "mark|tag|id|ref|symbol|code|الرمز الهندسي|كود|رمز|الرمز|وسم|رمز العنصر",
  length: "length|الطول|طول|L",
  width: "width|breadth|العرض|عرض|W",
  height: "height|ارتفاع|الارتفاع|H",
  thickness: "thickness|بسماكة|بسمك|سمك|السماكة|السمك|سماكة|سُمك|thk",
  depth: "depth|العمق|عمق",
  diameter: "diameter|dia|قطر|القطر|Ø|⌀|Φ|ø",
  count: "count|quantity|qty|nos|pcs|قطع|قطعة|عدد|العدد|الكمية",
  spacing: "spacing|pitch|تباعد|التباعد|المسافة",
  area: "area|المساحة|مساحة",
  volume: "volume|الحجم|حجم",
  mass: "mass|weight|الكتلة|الوزن|وزن",
  density: "density|الكثافة",
  pressure: "pressure|الضغط",
  force: "force|القوة",
  power: "power|القدرة",
  flow: "flow|التدفق",
  massFlow: "mass flow|التدفق الكتلي",
  energy: "energy|الطاقة",
  time: "duration|time|الزمن|المدة",
  stress: "stress|الإجهاد|الاجهاد",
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
  if (
    e.field_evidence.some(
      (f) =>
        f.page === page &&
        f.x === x &&
        f.y === y &&
        f.field === field &&
        f.quote === quote &&
        f.method === "written",
    )
  )
    return;
  e.field_evidence.push({
    page,
    x,
    y,
    field,
    quote: quote.slice(0, 3000),
    method: "written",
  });
}
export function assign(
  e: Element,
  k: Key,
  v: string,
  m: Mark,
  header?: Mark,
  units?: Mark,
  sharedUnit?: string,
) {
  const raw = v.trim();
  v = numbers(raw)
    .replace(/^[:=]\s*/, "")
    .replaceAll("−", "-");
  if (!v || v.length > 3000) return;
  const target: Record<string, unknown> =
    k in extra || k === "level"
      ? e.additional_properties
      : k in e.dimensions_m
        ? e.dimensions_m
        : e;
  let value: number | string = v;
  let conversion: Element["field_evidence"][number]["conversion"];
  const conflict = () => {
    if (!e.conflicting_fields?.includes(k))
      (e.conflicting_fields ??= []).push(k);
    target[k] = null;
    proof(e, k + "_review", m);
    if (header) proof(e, k + "_header", header);
    if (units) proof(e, k + "_unit", units);
  };
  if (k === "count") {
    if (
      !/^\d+$/.test(v) ||
      +v < 1 ||
      +v > 1e8 ||
      (header && unitAtEnd(header.text))
    )
      return;
    value = +v;
  } else if (target !== e) {
    const n = v.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:\/\d+)?)\s*(.*)$/u);
    if (!n || n[1]!.length > 120) return;
    const written = n[2]!.trim(),
      h = unitAtEnd(header?.text ?? "");
    const dimension = extra[k as keyof typeof extra] ?? "length";
    const general =
      dimension === "length" ? unitAtEnd(units?.text ?? "") : undefined;
    const symbol = written || sharedUnit || h || general;
    if (
      general &&
      (written || sharedUnit || h) &&
      scaleFor(general)?.id !== scaleFor(symbol!)?.id
    )
      return conflict();
    const scale = symbol ? scaleFor(symbol) : undefined;
    if (
      !scale ||
      scale.dimension !== dimension ||
      ((written || sharedUnit) && h && scaleFor(h)?.id !== scale.id)
    )
      return conflict();
    const [a, b = "1"] = n[1]!.split("/");
    if (+b === 0) return conflict();
    const exact = new D(a!).div(b).times(scale.factor);
    value = exact.toNumber();
    if (
      !Number.isFinite(value) ||
      Math.abs(value) > 1e9 ||
      (k !== "level" && value <= 0)
    )
      return conflict();
    conversion = {
      raw,
      unit: symbol!,
      factor: scale.factor,
      base: scale.base,
      value: exact.toFixed(),
      source: written
        ? "text"
        : sharedUnit
          ? "compound"
          : h
            ? "header"
            : "sheet",
    };
    if (!written && !sharedUnit && !h && units) proof(e, k + "_unit", units);
  }
  const old = target[k];
  if (e.conflicting_fields?.includes(k) || (old != null && old !== value))
    return conflict();
  target[k] = value;
  const before = e.field_evidence.length;
  proof(e, k, m, header ? header.text + " · " + m.text : m.text);
  if (conversion && e.field_evidence.length > before)
    e.field_evidence.at(-1)!.conversion = conversion;
  if (header) proof(e, k + "_header", header);
}
// A mark can provide a fragment. Only the resolver creates register entries.
const scalar = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:/\\d+)?";
const suffix =
  "(?:" +
  [...scales.keys()]
    .sort((a, b) => b.length - a.length)
    .map((v) =>
      v
        .replace(/[.*+?^$()|[\]\\]/g, "\\$&")
        .replace(/([23])$/u, (_, d) =>
          d === "2" ? "(?:²|\\^?2)" : "(?:³|\\^?3)",
        ),
    )
    .join("|") +
  ")";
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
const axis =
  "(?:length|width|height|depth|thickness|thk|[LWHBDT]|(?:ال)?(?:طول|عرض|ارتفاع|سمك|سماكة|عمق))";
const compound = new RegExp(
  "(?<![\\p{L}\\d.])(?:\\(?(" +
    axis +
    "(?:\\s*[×x*]\\s*" +
    axis +
    "){1,2})\\)?\\s*[:=]?\\s*)?(" +
    quantity +
    "(?:\\s*[×x*]\\s*" +
    quantity +
    "){1,2})(?![\\p{L}\\d.])",
  "iu",
);
export function sizeAxes(s: string) {
  return s
    .trim()
    .replace(/^(?:size|dimensions?|الأبعاد|أبعاد|ابعاد)\s*/iu, "")
    .replace(/\s*[(\[]?(?:mm|cm|km|m|ft|in|ملم|مم|سم|م)[)\]]?$/iu, "")
    .replace(/[()]/g, "")
    .split(/\s*[×x*]\s*/iu)
    .map(
      (x) =>
        matchKey(x.trim()) ??
        ({ b: "width", d: "depth", t: "thickness" } as Record<string, Key>)[
          x.trim().toLowerCase()
        ],
    );
}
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
export function size(e: Element, m: Mark, header?: Mark, units?: Mark) {
  const text = numbers(m.text);
  const match = text.match(compound);
  if (!match) return;
  const rest = text.slice(match.index! + match[0].length);
  if (compound.test(rest) || /^\s*[x×*]\s*\d/iu.test(rest)) {
    e.additional_properties.size = m.text.slice(0, 3000);
    proof(e, "size", m);
    proof(e, "size_review", m);
    return text.slice(match.index!);
  }
  const pieces = match[2]!.split(/\s*[×x*]\s*/iu);
  const headerAxes = sizeAxes(header?.text ?? "");
  const axes = match[1] ? sizeAxes(match[1]) : headerAxes;
  const common = unitAtEnd(pieces.at(-1)!);
  e.additional_properties.size = match[2]!.trim();
  proof(e, "size", m);
  if (header) proof(e, "size_header", header);
  if (units) proof(e, "size_unit", units);
  if (
    (match[1] || headerAxes.length > 1) &&
    (axes.length !== pieces.length ||
      axes.some((k) => !k || !(k in e.dimensions_m)) ||
      new Set(axes).size !== axes.length ||
      (headerAxes.length > 1 && headerAxes.join() !== axes.join()))
  ) {
    proof(e, "size_review", m);
    return match[0];
  }
  if (
    axes.length === pieces.length &&
    new Set(axes).size === axes.length &&
    axes.every((k) => k && k in e.dimensions_m)
  ) {
    pieces.forEach((v, i) => {
      const k = axes[i]!;
      assign(e, k, v, m, header, units, common);
    });
  }
  return match[0];
}
// Explicit axes win. Contextual section sizes never supply a span or installed height.
export function orientOpening(e: Element) {
  const raw = e.additional_properties.size;
  if (typeof raw !== "string" || e.conflicting_fields?.includes("size")) return;
  const source = e.field_evidence.find((f) => f.field === "size");
  if (!source || e.field_evidence.some((f) => f.field === "size_review"))
    return;
  const header = e.field_evidence.find((f) => f.field === "size_header");
  if (
    numbers(source.quote ?? "").match(compound)?.[1] ||
    sizeAxes(header?.quote ?? "").length > 1
  )
    return;
  const context = [e.element_type, e.tag_or_name, header?.quote].join(" ");
  const parts = raw.split(/\s*[×x*]\s*/iu);
  const matches: Key[][] = [];
  if (parts.length === 2) {
    if (
      /\b(?:doors?|windows?|ducts?|ductwork)\b|باب|أبواب|ابواب|شباك|شبابيك|نافذة|نوافذ|مجاري الهواء|مجرى (?:الهواء|تكييف|التكييف)/iu.test(
        context,
      )
    )
      matches.push(["width", "height"]);
    if (/\b(?:columns?|piers?)\b|عمود|أعمدة|اعمدة/iu.test(context))
      matches.push(["length", "width"]);
    if (
      /\b(?:beams?|girders?)\b|كمرة|كمرات|عتبة|جسر خرساني|جسور خرسانية|مقطع جسر|^جسر(?:\s+[A-Za-z]+[-_]?\d+)?$/iu.test(
        context.trim(),
      )
    )
      matches.push(["width", "depth"]);
  } else if (
    parts.length === 3 &&
    /\b(?:footings?|pads?|foundations?)\b|أساس|اساس|الأسس|الاسس|قاعدة|قواعد/iu.test(
      context,
    )
  )
    matches.push(["length", "width", "thickness"]);
  const keys = matches.length === 1 ? matches[0] : undefined;
  if (
    !keys ||
    /\b(?:bridge|road|clearance|opening in|span)\b|طريق|مجاز|فتحة في/iu.test(
      context,
    )
  ) {
    if (
      !e.field_evidence.some((f) => f.field === "size_review") &&
      e.field_evidence.length < 500
    )
      e.field_evidence.push({
        ...source,
        field: "size_review",
        method: "unknown",
      });
    return;
  }
  const toMark = (f: Element["field_evidence"][number] | undefined) =>
    f?.quote ? { ...f, text: f.quote, kind: "dimension" } : undefined;
  const declared = e.field_evidence.find((f) => f.field === "size_unit");
  const common = unitAtEnd(parts.at(-1)!);
  for (const [i, k] of keys.entries()) {
    const v = parts[i]!;
    const n = e.field_evidence.length;
    assign(
      e,
      k,
      v,
      { ...source, text: source.quote ?? raw, kind: "dimension" },
      toMark(header),
      toMark(declared),
      common,
    );
    for (const f of e.field_evidence.slice(n)) {
      const evidence = f.field.endsWith("_unit")
        ? declared
        : f.field.endsWith("_header")
          ? header
          : source;
      if (evidence)
        Object.assign(f, {
          ...evidence,
          field: f.field,
          method: f.field === k ? "inferred" : evidence.method,
        });
    }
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
      "material",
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
  if (
    symbols(s).some((id) => information(id) === "unknown") ||
    (compound.test(s) &&
      /\b(?:column|beam|footing|foundation|wall|slab|door|window|duct)\b|عمود|جسر|قاعدة|أساس|جدار|سقف|باب|شباك|مجرى/iu.test(
        s,
      ))
  )
    s = s.replace(
      /(?<![\p{L}\d])(?:C\d{2,3}(?:\/\d+)?|B\d{3}[A-Z]?|S\d{3}[A-Z]*)(?![\p{L}\d])/giu,
      (grade) => {
        assign(e, "material_spec", grade, m);
        return " ";
      },
    );
  const compact = size(e, { ...m, text: s }, undefined, units);
  for (const f of e.field_evidence)
    if (f.field !== "size_unit" && f.quote === s)
      f.quote = m.text.slice(0, 3000);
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
  s = s.replace(
    numeric,
    (whole, sep: string, key: string, value: string, offset: number) => {
      const k = matchKey(key)!;
      // Bare W1 and L2 are tags, not axis labels.
      if (
        /^[LWH]$/i.test(key) &&
        /^[LWH][+-]?\d/i.test(whole.trim()) &&
        !unitAtEnd(value)
      )
        return whole;
      if (
        k === "count" &&
        (!/^\d+$/.test(value.trim()) ||
          /^(?:quantity|الكمية)$/iu.test(key) ||
          /^\s*(?:[×@²³°]|mm|cm|m\b|kg|طن|مم|ملم|سم|م(?:\s|$))/iu.test(
            s.slice(offset + whole.length),
          ))
      )
        return whole;
      assign(e, k, value, m, undefined, units);
      return sep + " ";
    },
  );
  const hits = [...s.matchAll(textual)];
  for (const [i, h] of hits.entries()) {
    const k = matchKey(h[2]!)!;
    assign(e, k, clean(s.slice(h.index + h[0].length, hits[i + 1]?.index)), m);
  }
  const subject = clean(s.slice(0, hits[0]?.index))
    .replace(/(?:^|\s)(?:dimensions?|size|الأبعاد|ابعاد|أبعاد)$/iu, "")
    .trim();
  const tag = e.tag_or_name ?? subject;
  if (tag && /\p{L}/u.test(tag)) {
    const ids = symbols(tag).filter(
      (id) => information(id) !== "grade" && information(id) !== "sheet",
    );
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
