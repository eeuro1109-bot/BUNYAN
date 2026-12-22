import type { Analysis, Element, Position } from "../schema.ts";
import type { RecordSet } from "../archive.ts";
import { loadPage } from "../vector/engine.ts";
import { sources, type Link } from "../vector/evidence.ts";
import { inside } from "../vector/model.ts";
import { decode } from "../vector/path.ts";
import { inspect } from "../vector/geometry.ts";
import type { Proof } from "./model.ts";
import { phrase } from "./terms.ts";
import { information } from "./information.ts";

export type Context = {
  proof: Proof[];
  scope: string;
  legends: string[];
  near: string[];
  discipline: string | null;
};
export function evidence(
  e: Element,
  source: Proof["source"],
  p: Position,
  role: Proof["role"],
  quote: string,
  suffix: string,
): Proof {
  return {
    id: (e.element_id + "/" + source + "/" + p.page + "/" + suffix).slice(
      0,
      3000,
    ),
    source,
    page: p.page,
    x: p.x,
    y: p.y,
    role,
    quote: quote.slice(0, 3000),
  };
}
const disciplinePattern =
  /\b(?:architectural|structural|mechanical|electrical|sanitary|plumbing|civil|railways?|transportation|infrastructure|hydraulic|industrial|landscape|power|HVAC|MEP|telecom|geotechnical|roads?|bridges?)\b|(?:معمارية?|إنشائية?|كهربائية?|صحية?|ميكانيكية?|طرق|جسور|مساحة|مدنية?|سكة حديد|بنية تحتية|هيدروليك|صناعية?|طاقة|اتصالات)/iu;
const legend =
  /^(?:(?:legend|symbol|الرمز|رمز|مفتاح الرموز)\s*[:：]?\s*)?([\p{L}][\p{L}\d_.-]{0,23})\s*(?:[:=：→]|\s[-–]\s)\s*(.{2,140})$/u;
const prefix = (s: string) =>
  phrase(s)
    .replace(/\s*\d+\p{L}?$/u, "")
    .trim();
export function sameTerm(term: string, name: string) {
  const k = phrase(term);
  return !!k && (k === phrase(name) || (!/\d/.test(k) && k === prefix(name)));
}
const sourceOf = (l: Link): Proof["source"] =>
  l.origin === "CAD"
    ? "cad"
    : l.origin === "Vision"
      ? "vision"
      : l.origin === "OCR"
        ? "ocr"
        : "pdf";
export async function contexts(
  a: Analysis,
  row: RecordSet,
  signal: AbortSignal,
) {
  const map = new Map<Element, Context>();
  const shared: { code: string; meaning: string; link: Link; page: number }[] =
    [];
  for (const s of a.sheets ?? []) {
    for (const l of sources(a, s)) {
      if (
        !l.trusted ||
        shared.length >= 500 ||
        !/^(?:legend|symbol|مفتاح الرموز|الرمز)\s/iu.test(l.text)
      )
        continue;
      const m = l.text.match(legend);
      if (m && information(m[2]!) === "unknown")
        shared.push({ code: m[1]!, meaning: m[2]!, link: l, page: s.page });
    }
  }
  const sheets = new Map<number, Element[]>();
  for (const e of a.extracted_elements) {
    if (e.review_status !== "pending") continue;
    const proof: Proof[] = [];
    for (const [i, f] of e.field_evidence.entries()) {
      if (!f.quote || ["category_id", "library_item_id"].includes(f.field))
        continue;
      const source =
        f.origin ??
        (f.method === "manual"
          ? "manual"
          : f.method === "written"
            ? "pdf"
            : "vision");
      if (
        proof.some(
          (x) =>
            x.page === f.page &&
            x.quote === f.quote &&
            x.source === source &&
            x.x === f.x &&
            x.y === f.y,
        )
      )
        continue;
      proof.push(
        evidence(
          e,
          source,
          f,
          f.field.endsWith("_header")
            ? "schedule"
            : f.method === "inferred"
              ? "context"
              : "direct",
          f.quote,
          f.field + "-" + i,
        ),
      );
      if (proof.length >= 20) break;
    }
    const page = a.sheets?.find((s) => s.page === e.source_references[0]?.page);
    const discipline = page?.discipline ?? a.drawing.drawing_type;
    const scope = [
      discipline,
      e.floor_level ?? page?.floor ?? a.drawing.floor_level,
    ]
      .join(" ")
      .trim();
    map.set(e, {
      proof,
      scope,
      legends: [],
      near: [],
      discipline: discipline?.match(disciplinePattern)?.[0] ?? null,
    });
    for (const n of new Set(
      [...e.source_references, ...e.field_evidence].map((p) => p.page),
    )) {
      if (!sheets.has(n)) sheets.set(n, []);
      sheets.get(n)!.push(e);
    }
  }
  for (const sheet of a.sheets ?? []) {
    signal.throwIfAborted();
    const marks = a.page_index?.find((p) => p.page === sheet.page)?.marks ?? [];
    const elements = sheets.get(sheet.page) ?? [];
    const anchors = new Set(
      a.extracted_elements.flatMap((e) =>
        e.source_references
          .filter((p) => p.page === sheet.page)
          .map((p) => p.x + "/" + p.y),
      ),
    );
    const kind = (text: string, x: number, y: number) => {
      const k = information(text);
      return k === "unknown" && anchors.has(x + "/" + y)
        ? ("element" as const)
        : k;
    };
    sheet.information = {
      pdf: marks.map((m) => kind(m.text, m.x, m.y)),
      ocr: (sheet.ocr?.words ?? []).map((w) =>
        kind(w.raw ?? "", w.box.x, w.box.y),
      ),
    };
    if (!elements.length) continue;
    const links = sources(a, sheet);
    const legends: { code: string; meaning: string; link: Link }[] = [],
      titles: Link[] = [],
      near = new Map<string, Link[]>();
    for (const l of links) {
      const k = information(l.text);
      if (
        titles.length < 8 &&
        (k === "schedule" ||
          /^(?:drawing type|title|نوع المخطط|عنوان اللوحة)\s*[:=]/iu.test(
            l.text,
          ) ||
          (disciplinePattern.test(l.text) &&
            /plan|layout|مخطط|لوحة/iu.test(l.text)))
      )
        titles.push(l);
      const m = l.text.match(legend);
      if (
        m &&
        ["unknown", "legend"].includes(k) &&
        information(m[2]!) === "unknown" &&
        legends.length < 500
      )
        legends.push({ code: m[1]!, meaning: m[2]!, link: l });
      const key = Math.floor(l.x * 20) + ":" + Math.floor(l.y * 20);
      if (!near.has(key)) near.set(key, []);
      if (near.get(key)!.length < 150) near.get(key)!.push(l);
    }
    for (const e of elements) {
      const c = map.get(e)!;
      const p =
        e.source_references.find((p) => p.page === sheet.page) ??
        e.field_evidence.find((p) => p.page === sheet.page)!;
      const add = (l: Link, role: Proof["role"]) => {
        if (c.proof.length < 54)
          c.proof.push(
            evidence(
              e,
              sourceOf(l),
              { ...l, page: sheet.page },
              role,
              l.text,
              role + "-" + l.x + "-" + l.y,
            ),
          );
      };
      for (const l of titles) {
        if (information(l.text) === "schedule" && Math.abs(p.y - l.y) > 0.15)
          continue;
        if (l.trusted) c.scope = (c.scope + " " + l.text).slice(0, 3000);
        if (l.trusted)
          c.discipline ??= l.text.match(disciplinePattern)?.[0] ?? null;
        add(l, "context");
      }
      for (const l of legends) {
        if (!sameTerm(l.code, e.tag_or_name ?? "")) continue;
        add(l.link, "legend");
        if (l.link.trusted) c.legends.push(l.meaning);
        else c.near.push(l.meaning);
      }
      for (const l of shared) {
        if (
          l.page === sheet.page ||
          !sameTerm(l.code, e.tag_or_name ?? "") ||
          c.proof.length >= 54
        )
          continue;
        c.proof.push(
          evidence(
            e,
            sourceOf(l.link),
            { ...l.link, page: l.page },
            "legend",
            l.link.text,
            "legend-" + l.link.x + "-" + l.link.y,
          ),
        );
        c.legends.push(l.meaning);
      }
      const col = Math.floor(p.x * 20),
        r = Math.floor(p.y * 20);
      for (let i = col - 1; i <= col + 1; i++)
        for (let j = r - 1; j <= r + 1; j++)
          for (const l of near.get(i + ":" + j) ?? []) {
            if (
              c.near.length >= 8 ||
              Math.hypot(p.x - l.x, p.y - l.y) > 0.032 ||
              !l.text.trim() ||
              c.proof.some((x) => x.quote === l.text)
            )
              continue;
            if (["note", "unknown", "schedule"].includes(information(l.text))) {
              c.near.push(l.text);
              add(l, "nearby");
            }
          }
      for (const reg of sheet.regions ?? []) {
        if (
          ["overview", "tile", "focus", "other"].includes(reg.kind) ||
          !inside(reg.box, p) ||
          c.proof.length >= 54
        )
          continue;
        c.proof.push(
          evidence(
            e,
            "vision",
            p,
            reg.kind === "schedule" ? "schedule" : "context",
            reg.kind,
            reg.id,
          ),
        );
      }
    }
    if (sheet.vector?.count) {
      const v = await loadPage({ ...row, data: a }, sheet, signal);
      if (!v) continue;
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.lineWidth = Math.max(v.width, v.height) * 0.002;
      const clips = v.clips.map((c) => decode(c).path);
      const points = elements.flatMap((e) =>
        e.source_references
          .filter((p) => p.page === sheet.page)
          .slice(0, 3)
          .map((p) => ({ e, p, x: p.x * v.width, y: p.y * v.height })),
      );
      const bins = new Map<number, typeof points>();
      for (const q of points) {
        const k = Math.floor(q.p.x * 32);
        if (!bins.has(k)) bins.set(k, []);
        bins.get(k)!.push(q);
      }
      for (const [i, s] of v.shapes.entries()) {
        if (i % 500 === 0) {
          await new Promise((r) => setTimeout(r, 0));
          signal.throwIfAborted();
        }
        if (s.masked || sheet.vector.reviews[s.id] === "rejected") continue;
        const d = decode(s),
          b = d.bounds,
          tol = ctx.lineWidth;
        if ((b.right - b.x) * (b.bottom - b.y) > 0.2 * v.width * v.height)
          continue;
        for (
          let k = Math.max(0, Math.floor(((b.x - tol) / v.width) * 32));
          k <= Math.min(32, Math.floor(((b.right + tol) / v.width) * 32));
          k++
        ) {
          for (const { e, p, x, y } of bins.get(k) ?? []) {
            if (
              y < b.y - tol ||
              y > b.bottom + tol ||
              x < b.x - tol ||
              x > b.right + tol
            )
              continue;
            const c = map.get(e)!;
            if (
              c.proof.length >= 57 ||
              c.proof.filter((f) => f.source === "vector").length >= 3
            )
              continue;
            if (
              !s.clips.every((n) =>
                ctx.isPointInPath(clips[n]!, x, y, v.clips[n]!.rule),
              )
            )
              continue;
            const info = inspect(s, d);
            if (
              ctx.isPointInStroke(d.path, x, y) ||
              (info.closed && ctx.isPointInPath(d.path, x, y, s.rule))
            ) {
              const f = evidence(
                e,
                "vector",
                p,
                "geometry",
                info.kind,
                v.sheet + "/" + s.id,
              );
              if (!c.proof.some((x) => x.id === f.id)) c.proof.push(f);
            }
          }
        }
      }
    }
  }
  return map;
}
