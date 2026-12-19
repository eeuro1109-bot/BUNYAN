import { blank, type Element } from "./schema.ts";
import { titleBlock, type Mark } from "./reader.ts";
import {
  assign,
  matchKey,
  numbers,
  observe,
  proof,
  size,
  symbols,
  stripView,
  type Key,
} from "./observations.ts";

type Column = { m: Mark; k: Key | "size" };
function column(m: Mark): Column[] {
  const key = m.text
    .replace(/\s*[([]?(?:mm|cm|m|ft|in|ملم|مم|سم|م)[)\]]?$/iu, "")
    .trim();
  const k =
    matchKey(m.text.replace(/\.$/, "")) ??
    matchKey(key) ??
    (/^(?:size|dimensions?|الأبعاد|ابعاد|أبعاد|[lwh](?:\s*[×*x]\s*[lwh]){1,2})$/iu.test(
      key,
    )
      ? "size"
      : null);
  return k ? [{ m, k }] : [];
}
function tableRow(line: Mark[], headers: Column[], units?: Mark) {
  const cells = new Map<Column, Mark[]>();
  if (headers.every((h) => h.m.x === headers[0]!.m.x)) {
    // Some PDF writers collapse a full row into a single text run.
    const cellsText = line.length === 1 ? splitRow(line[0]!) : line;
    if (cellsText.length !== headers.length) return;
    headers.forEach((h, i) => cells.set(h, [cellsText[i]!]));
  } else
    for (const m of line) {
      const h = headers.reduce((a, b) =>
        Math.abs(m.x - a.m.x) < Math.abs(m.x - b.m.x) ? a : b,
      );
      if (Math.abs(m.x - h.m.x) > 0.04) continue;
      if (!cells.has(h)) cells.set(h, []);
      cells.get(h)!.push(m);
    }
  const anchor =
    headers.find((h) => h.k === "tag_or_name") ??
    headers.find((h) => h.k === "element_type");
  const tag = anchor && cells.get(anchor)?.[0];
  if (!tag || cells.size < 2) return;
  const e = blank({ page: tag.page, x: tag.x, y: tag.y });
  e.extraction_method = "written";
  for (const [h, parts] of cells) {
    const m = { ...parts[0]!, text: parts.map((p) => p.text).join(" ") };
    if (h.k === "size") {
      size(e, m, h.m, units);
      continue;
    }
    const key = h === anchor ? "tag_or_name" : h.k;
    const n = e.field_evidence.length;
    assign(e, key, m.text, m, h.m);
    if (
      n === e.field_evidence.length &&
      units &&
      matchKey(h.m.text) &&
      key !== "count" &&
      /^[+-]?\d+(?:\.\d+)?$/.test(numbers(m.text))
    ) {
      assign(e, key, m.text + titleBlock([units]).original_unit, m, h.m);
      if (n !== e.field_evidence.length) proof(e, key + "_unit", units);
    }
  }
  if (e.tag_or_name && e.field_evidence.length > 2) return e;
}
const hasFact = (e: Element) =>
  e.field_evidence.some(
    (f) => !["tag_or_name", "element_type", "floor_level"].includes(f.field),
  );
const heading = (m: Mark) =>
  symbols(m.text).length === 1 &&
  symbols(m.text)[0] === numbers(stripView(m.text));
function inline(parts: Mark[], units?: Mark) {
  const m = { ...parts[0]!, text: parts.map((p) => p.text).join(" ") };
  const e = observe(m, units);
  if (parts.length > 1) {
    for (const f of e.field_evidence) {
      if (f.field.endsWith("_unit")) continue;
      const p = parts.find((p) =>
        f.field === "tag_or_name"
          ? p.text.includes(e.tag_or_name ?? "")
          : f.field === "size"
            ? /[×x*]/iu.test(p.text)
            : matchKey(p.text.split(/[\s:=]/)[0]!) === f.field,
      );
      if (p) {
        f.x = p.x;
        f.y = p.y;
      }
    }
  }
  return e;
}
function splitRow(m: Mark) {
  const cleaned = m.text
    .replace(/\s+([([](?:mm|cm|m|ft|in|ملم|مم|سم|م)[)\]])/giu, "$1")
    .replace(/\s*([×*]|(?<=\d)\s*x(?=\s*\d))\s*/giu, (_, x: string) => x.trim())
    .replace(/(\d)\s+(mm|cm|m|ft|in|ملم|مم|سم|م)(?=\s|$)/giu, "$1$2");
  const separator = /[|\t]/.test(cleaned) ? /[|\t]/ : /\s+/;
  return cleaned
    .split(separator)
    .map((text) => ({ ...m, text: text.trim() }))
    .filter((x) => x.text);
}
function scheduleTitle(m: Mark) {
  const text = m.text.trim();
  const type =
    text.match(/^(?:جدول|كشف)\s+(.+)$/u)?.[1] ??
    text.match(/^(.+?)\s+schedule$/iu)?.[1];
  return type ? { ...m, type } : undefined;
}
export function observations(marks: Mark[]) {
  const rows = new Map<number, Mark[]>();
  for (const m of marks) {
    const y = Math.round(m.y * 600);
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y)!.push(m);
  }
  const sources = marks.filter((m) => titleBlock([m]).original_unit);
  const units = sources.length === 1 ? sources[0] : undefined;
  let headers: Column[] = [],
    last = -Infinity,
    anchor: Mark | undefined;
  const result: Element[] = [];
  let unresolved = 0;
  let title: ReturnType<typeof scheduleTitle>;
  let scope: ReturnType<typeof scheduleTitle>;
  for (const [y, line] of [...rows].sort(([a], [b]) => a - b)) {
    line.sort((a, b) => a.x - b.x);
    if (line.length === 1 && scheduleTitle(line[0]!)) {
      title = scheduleTitle(line[0]!);
      headers = [];
      anchor = undefined;
      continue;
    }
    const headings = line.length === 1 ? splitRow(line[0]!) : line;
    const cols = headings.flatMap(column);
    if (
      cols.length >= 2 &&
      (line.length > 1 || cols.length === headings.length) &&
      cols.some((h) => h.k === "tag_or_name" || h.k === "element_type")
    ) {
      headers = cols;
      scope = title && y - title.y * 600 < 60 ? title : undefined;
      last = y;
      anchor = undefined;
      continue;
    }
    if (y - last > 35) headers = [];
    if (headers.length) {
      const record = tableRow(line, headers, units);
      if (record) {
        if (scope && !record.element_type)
          assign(record, "element_type", scope.type, scope);
        result.push(record);
        last = y;
        continue;
      }
    }
    const clusters: Mark[][] = [];
    const runs = line.flatMap((m) => {
      // Split independently labelled clauses, keeping shared symbol lists intact.
      const parts = m.text.split(/\s*[;؛|]\s*(?=[\p{L}]{1,5}[-_]?\d)/u);
      return parts.length > 1 &&
        parts.every((p) => symbols(p).length && /[:=×]/u.test(p))
        ? parts.map((text) => ({ ...m, text }))
        : [m];
    });
    for (const m of runs) {
      const prev = clusters.at(-1);
      if (
        !prev ||
        m.x - prev.at(-1)!.x > 0.13 ||
        prev.length > 36 ||
        (symbols(m.text).length &&
          !/^(?:Ø|Φ|⌀|[WHL]\s*\d+\s*(?:mm|cm|m|مم|سم|م))/iu.test(m.text) &&
          prev.some((p) => symbols(p.text).length) &&
          !/^([,،&]|and |و)/iu.test(m.text))
      )
        clusters.push([m]);
      else prev.push(m);
    }
    for (const parts of clusters) {
      const m = parts[0]!;
      if (
        parts.length === 1 &&
        Object.keys(titleBlock(parts)).length &&
        !/(?:[×⌀Ø]|(?:length|width|height|qty|count|سمك|طول|ارتفاع|عدد)\s*[:=])/iu.test(
          m.text,
        )
      )
        continue;
      const e = inline(parts, units);
      if (!hasFact(e)) {
        if (e.tag_or_name && e.element_type && symbols(e.tag_or_name).length)
          result.push(e);
        if (
          parts.length === 1 &&
          (heading(m) || (e.element_type && e.tag_or_name))
        )
          anchor = m;
        else if (line.length === 1) anchor = undefined;
        if (
          /(?:[×⌀Ø]|(?:length|width|height|سمك|طول|ارتفاع)\s*[:=])/iu.test(
            m.text,
          )
        )
          unresolved++;
        continue;
      }
      if (
        !e.tag_or_name &&
        anchor &&
        line.length === 1 &&
        m.y - anchor.y < 0.045 &&
        Math.abs(m.x - anchor.x) < 0.012
      ) {
        // Alignment is a hypothesis. Never promote it to a written relation.
        for (const f of e.field_evidence) f.method = "inferred";
        const id = symbols(anchor.text)[0];
        if (id) assign(e, "tag_or_name", id, anchor);
      }
      if (!e.tag_or_name) {
        unresolved++;
        continue;
      }
      result.push(e);
      if (
        symbols(e.tag_or_name).length === 1 &&
        line.length === 1 &&
        symbols(m.text).length === 1
      )
        anchor = m;
    }
  }
  return { result, unresolved };
}
