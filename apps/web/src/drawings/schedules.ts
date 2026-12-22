import { annotation } from "./classification/information.ts";
import { blank, type Element } from "./schema.ts";
import { titleBlock, type Mark } from "./reader.ts";
import {
  assign,
  matchKey,
  numbers,
  observe,
  proof,
  size,
  sizeAxes,
  unitAtEnd,
  symbols,
  stripView,
  type Key,
} from "./observations.ts";

type Column = { m: Mark; k: Key | "size" };
function column(m: Mark): Column[] {
  const u = unitAtEnd(m.text);
  const key = (
    u
      ? m.text.slice(0, m.text.lastIndexOf(u)).replace(/[(\[]\s*$/u, "")
      : m.text
  )
    .trim()
    .replace(/\.$/, "");
  const axes = sizeAxes(key);
  const k =
    matchKey(key) ??
    (/^[BDT]$/u.test(key) && u ? axes[0] : null) ??
    (/^(?:qty|quantity|count|عدد|الكمية)\s*[(\[]?(?:pcs|nos\.?|each|ea|عدد|قطعة)[)\]]?$/iu.test(
      key,
    )
      ? "count"
      : null) ??
    (/^(?:(?:[\p{L} ]+\s+)?(?:size|dimensions?)|(?:الأبعاد|ابعاد|أبعاد|المقطع)(?:\s+[\p{L} ]+)?)$/iu.test(
      key,
    ) ||
    (axes.length >= 2 && axes.every(Boolean))
      ? "size"
      : null);
  return k ? [{ m, k }] : [];
}
function tableRow(
  line: Mark[],
  headers: Column[],
  consumed: Set<Mark>,
  units?: Mark,
) {
  const cells = new Map<Column, Mark[]>();
  if (headers.every((h) => h.m.x === headers[0]!.m.x)) {
    // Some PDF writers collapse a full row into a single text run.
    const cellsText = line.length === 1 ? splitRow(line[0]!) : line;
    if (line.length === 1 && /[|\t]\s*[|\t]/.test(line[0]!.text)) return;
    if (cellsText.length !== headers.length) return;
    headers.forEach((h, i) => cells.set(h, [cellsText[i]!]));
  } else
    for (const m of line) {
      const center = (p: Mark) =>
        p.bounds ? p.bounds.x + p.bounds.w / 2 : p.x;
      const distance = (p: Mark) =>
        Math.min(Math.abs(p.x - m.x), Math.abs(center(p) - center(m)));
      const ranked = headers
        .map((h) => ({ h, d: distance(h.m) }))
        .sort((a, b) => a.d - b.d);
      const { h, d } = ranked[0]!,
        second = ranked[1]!;
      const pitch = Math.abs(center(h.m) - center(second.h.m));
      if (!pitch || d > pitch * 0.48 || second.d - d < pitch * 0.06) continue;
      if (!cells.has(h)) cells.set(h, []);
      cells.get(h)!.push(m);
    }
  const anchor =
    headers.find((h) => h.k === "tag_or_name") ??
    headers.find((h) => h.k === "element_type");
  const tag = anchor && cells.get(anchor)?.[0];
  if (
    !tag ||
    cells.size < 2 ||
    (anchor?.k === "tag_or_name" && cells.get(anchor)!.length !== 1)
  )
    return;
  const e = blank({ page: tag.page, x: tag.x, y: tag.y });
  e.extraction_method = "written";
  for (const [h, parts] of cells) {
    const m = { ...parts[0]!, text: parts.map((p) => p.text).join(" ") };
    if (h.k === "size") {
      size(e, m, h.m, units);
      continue;
    }
    const key = h === anchor ? "tag_or_name" : h.k;
    if (
      key === "count" &&
      (parts.length !== 1 || /^(?:quantity|الكمية)$/iu.test(h.m.text.trim()))
    )
      continue;
    assign(e, key, m.text, m, h.m, units);
  }
  if (
    e.tag_or_name &&
    e.field_evidence.some(
      (f) => f.field !== "tag_or_name" && !f.field.endsWith("_header"),
    )
  ) {
    if (line.length === 1) consumed.add(line[0]!);
    else
      for (const parts of cells.values())
        for (const m of parts) consumed.add(m);
    return e;
  }
}
const hasFact = (e: Element) =>
  e.field_evidence.some(
    (f) =>
      !f.field.endsWith("_unit") &&
      !f.field.endsWith("_header") &&
      !["tag_or_name", "element_type", "floor_level"].includes(f.field),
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
    .replace(/(?<=[LWHBDT])\s*[x×*]\s*(?=[LWHBDT]\b)/giu, "×")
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
    text.match(/^(.+?)\s+schedule(?:\s*[(\[][^)\]]+[)\]])?$/iu)?.[1];
  return type ? { ...m, type } : undefined;
}
// CAD model space and written dimensions are independent. Only a written
// declaration can supply a missing unit to a cell or an inline observation.
export function observations(marks: Mark[], coordinateUnit?: string | null) {
  const sources = marks.filter((m) => titleBlock([m]).original_unit);
  const declared = new Set(sources.map((m) => titleBlock([m]).original_unit));
  const units = declared.size === 1 ? sources[0] : undefined;
  const heights = marks
    .flatMap((m) => (m.bounds?.h ? [m.bounds.h] : []))
    .sort((a, b) => a - b);
  const h = heights[Math.floor(heights.length / 2)] ?? 1 / 260;
  const lines: Mark[][] = [];
  for (const m of [...marks].sort((a, b) => a.y - b.y)) {
    const row = lines.at(-1);
    if (
      row &&
      Math.abs(row[0]!.y - m.y) <=
        Math.min(h, row[0]!.bounds?.h ?? h, m.bounds?.h ?? h) * 0.42
    )
      row.push(m);
    else lines.push([m]);
  }
  const result: Element[] = [];
  let unresolved = 0,
    anchor: Mark | undefined;
  type Title = ReturnType<typeof scheduleTitle>;
  let titles: NonNullable<Title>[] = [];
  type Table = {
    cols: Column[];
    left: number;
    right: number;
    scope: Title;
    last: number;
    step: number;
  };
  let tables: Table[] = [];
  for (const row of lines) {
    let line = row.sort((a, b) => a.x - b.x);
    const y = line[0]!.y;
    const labels = line.map(scheduleTitle).filter((x) => x !== undefined);
    if (!labels.length && line.length > 1 && line.length <= 6) {
      const joined = scheduleTitle({
        ...line[0]!,
        text: line.map((m) => m.text).join(" "),
      });
      if (joined) {
        titles = [joined];
        tables = [];
        anchor = undefined;
        continue;
      }
    }
    if (labels.length && labels.length === line.length) {
      titles = labels;
      tables = [];
      anchor = undefined;
      continue;
    }
    const isTitle = (m: Mark) =>
      Object.keys(titleBlock([m])).length > 0 &&
      !/^(?:type|نوع)\s*[:=]/iu.test(m.text);
    if (line.some(isTitle)) {
      tables = [];
      titles = [];
      anchor = undefined;
      line = line.filter((m) => !isTitle(m));
      if (!line.length) continue;
    }
    const headings = line.length === 1 ? splitRow(line[0]!) : [];
    // A header and its parenthesized unit are often emitted as adjacent PDF runs.
    if (line.length > 1)
      for (const m of line) {
        const prev = headings.at(-1);
        const edge = prev ? prev.x + (prev.bounds?.w ?? 0) : 0;
        if (
          prev &&
          column(prev).length &&
          /^[(\[][^)\]]+[)\]]$/u.test(m.text) &&
          unitAtEnd(m.text) &&
          Math.abs(m.x - edge) <= h * 3
        ) {
          headings[headings.length - 1] = {
            ...prev,
            text: prev.text + " " + m.text,
          };
        } else headings.push(m);
      }
    const cols = headings.flatMap(column);
    if (
      cols.length >= 2 &&
      (line.length > 1 || cols.length === headings.length) &&
      cols.some((c) => c.k === "tag_or_name" || c.k === "element_type")
    ) {
      const groups: Column[][] = [];
      for (const c of cols) {
        const group = groups.at(-1);
        if (!group || group.some((x) => x.k === c.k)) groups.push([c]);
        else group.push(c);
      }
      tables = groups.flatMap((g, i) => {
        if (
          g.length < 2 ||
          !g.some((c) => c.k === "tag_or_name" || c.k === "element_type")
        )
          return [];
        const first = g[0]!.m.x,
          last = g.at(-1)!.m.x;
        const left = i ? (first + groups[i - 1]!.at(-1)!.m.x) / 2 : 0;
        const right = groups[i + 1] ? (last + groups[i + 1]![0]!.m.x) / 2 : 1;
        const candidates = titles.filter(
          (t) => t.x >= left && t.x <= right && y - t.y < h * 12,
        );
        return [
          {
            cols: g,
            left,
            right,
            scope: candidates.length === 1 ? candidates[0] : undefined,
            last: y,
            step: 0,
          },
        ];
      });
      titles = [];
      anchor = undefined;
      continue;
    }
    tables = tables.filter(
      (t) => y - t.last <= Math.max(h * 5, t.step ? 2.1 * t.step : h * 10),
    );
    const consumed = new Set<Mark>();
    for (const t of tables) {
      const cells = line.filter(
        (m) =>
          !consumed.has(m) && m.x >= t.left && (m.x < t.right || t.right === 1),
      );
      if (!cells.length) continue;
      const record = tableRow(
        cells,
        t.cols,
        consumed,
        t.scope && unitAtEnd(t.scope.text) ? t.scope : units,
      );
      if (!record) continue;
      if (t.scope && !record.element_type)
        assign(record, "element_type", t.scope.type, t.scope);
      result.push(record);
      t.step = t.step ? Math.min(t.step, y - t.last) : y - t.last;
      t.last = y;
      anchor = undefined;
    }
    line = line.filter((m) => !consumed.has(m) && !annotation(m.text));
    if (!line.length) continue;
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
        m.x - prev.at(-1)!.x >
          (prev.at(-1)!.bounds?.w ?? 0) +
            Math.min(0.1, Math.max(0.015, h * 9)) ||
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
        m.y - anchor.y < Math.min(0.045, h * 4) &&
        Math.abs(m.x - anchor.x) < Math.min(0.012, h * 1.5)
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
  // Geometry units do not imply annotation units. Keep the two scopes separate.
  return {
    result,
    coordinateUnit,
    writtenUnit: units ? titleBlock([units]).original_unit : null,
    unresolved: unresolved + (declared.size > 1 ? 1 : 0),
  };
}
