import { codes } from "./model.ts";
import {
  type Groups,
  type P,
  type Matrix,
  world,
  compose,
  insert,
  get,
  num,
  point,
  path,
} from "./geometry.ts";
type Entity = { type: string; id: string; g: Groups; children: Entity[] };
type Block = { base: P; definition: Entity; items: Entity[]; xref: string };
type Layer = {
  name: string;
  hidden: boolean;
  frozen: boolean;
  locked: boolean;
  color: number;
  raw: Groups;
};
export type Feature = ReturnType<typeof path> & {
  id: string;
  source: Entity;
  parents: string[];
  layer: string;
  text: string;
  block: string;
  transform: Matrix;
  hidden: boolean;
};
export type Space = {
  name: string;
  model: boolean;
  items: Feature[];
  minX: number;
  maxY: number;
  width: number;
  height: number;
};
const supported = new Set(
  "LINE LWPOLYLINE POLYLINE CIRCLE ARC ELLIPSE SPLINE POINT HATCH DIMENSION TEXT MTEXT LEADER MULTILEADER MLEADER INSERT ATTRIB ATTDEF TABLE ACAD_TABLE VIEWPORT".split(
    " ",
  ),
);
const clean = (text: string) =>
  text
    .replace(/\\U\+([a-f\d]{4})/gi, (_, n) =>
      String.fromCharCode(parseInt(n, 16)),
    )
    .replace(/\\P/g, " ")
    .replace(/%%c/gi, "Ø")
    .replace(/%%d/gi, "°")
    .replace(/%%p/gi, "±")
    .trim();
export function parse(buffer: ArrayBuffer) {
  const raw = new Uint8Array(buffer);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    const code = new TextDecoder()
      .decode(raw.subarray(0, 65536))
      .match(/ANSI_(125[0-8]|932|936|950)/)?.[1];
    if (!code) throw Error("DXF encoding");
    text = new TextDecoder(
      (
        { "932": "shift_jis", "936": "gbk", "950": "big5" } as Record<
          string,
          string
        >
      )[code] ?? "windows-" + code,
      { fatal: true },
    ).decode(raw);
  }
  if (
    text.includes("\0") ||
    !/^\s*(?:999\s*\r?\n[^\n]*\s*)*0\s*\r?\n\s*SECTION\b/i.test(text)
  )
    throw Error("ASCII DXF required");
  const layers = new Map<string, Layer>(),
    blocks = new Map<string, Block>(),
    spaces = new Map<string, Space>(),
    issues = new Map<string, number>(),
    headers = new Map<string, Groups>(),
    entities: Entity[] = [],
    unsupported: Entity[] = [],
    layouts: Entity[] = [];
  function warn(k: string) {
    if (issues.size < 400 || issues.has(k))
      issues.set(k, (issues.get(k) ?? 0) + 1);
  }
  function space(name: string) {
    let s = spaces.get(name);
    if (!s) {
      if (spaces.size >= 300) throw Error("DXF layout limit");
      s = {
        name,
        model: name === "Model",
        items: [],
        minX: Infinity,
        maxY: -Infinity,
        width: -Infinity,
        height: Infinity,
      };
      spaces.set(name, s);
    }
    return s;
  }
  space("Model");
  const layer = (name: string, g: Groups = new Map()) => {
    const f = num(g, 70),
      color = num(g, 62, 7);
    layers.set(name, {
      name,
      hidden: color < 0,
      frozen: !!(f & 1),
      locked: !!(f & 4),
      color: Math.abs(color),
      raw: g,
    });
    if (layers.size > 10000) throw Error("DXF layers");
  };
  let section = "",
    block: Block | undefined,
    owner: Entity | undefined,
    serial = 0,
    current: Groups = new Map(),
    type = "",
    ended = false,
    found = false;
  const ids = new Set<string>();
  function flush() {
    const g = current,
      name = get(g, 2);
    if (!type) return;
    if (ended) throw Error("DXF trailing data");
    if (type === "SECTION") {
      section = name;
      found ||= name === "ENTITIES";
      return;
    }
    if (type === "ENDSEC") {
      section = "";
      owner = undefined;
      return;
    }
    if (type === "EOF") {
      ended = true;
      return;
    }
    if (section === "HEADER") {
      if (headers.has(type)) throw Error("DXF header conflict");
      headers.set(type, g);
      return;
    }
    if (++serial > 150000) throw Error("DXF entity limit");
    const id = get(g, 5) || "@" + serial;
    const e: Entity = { id, type, g, children: [] };
    if (type === "LAYER") {
      layer(name, g);
      return;
    }
    if (type === "LAYOUT") {
      layouts.push(e);
      return;
    }
    if (section !== "BLOCKS" && section !== "ENTITIES") return;
    if (ids.has(id) || id.length > 64 || id.includes("/"))
      throw Error("DXF duplicate handle");
    ids.add(id);
    if (type === "BLOCK") {
      block = { base: point(g), items: [], xref: get(g, 1), definition: e };
      if (blocks.has(name.toUpperCase())) throw Error("DXF duplicate block");
      blocks.set(name.toUpperCase(), block);
      if (block.xref || num(g, 70) & 12) warn("XREF · " + name);
      if (name.startsWith("*U")) warn("Dynamic / anonymous · " + name);
      return;
    }
    if (type === "ENDBLK") {
      block = undefined;
      owner = undefined;
      return;
    }
    if (type === "SEQEND") {
      owner = undefined;
      return;
    }
    if (
      owner &&
      ((type === "VERTEX" && owner.type === "POLYLINE") ||
        (type === "ATTRIB" && owner.type === "INSERT"))
    ) {
      owner.children.push(e);
      return;
    }
    owner = type === "POLYLINE" || type === "INSERT" ? e : undefined;
    if (!supported.has(type) || (type === "POLYLINE" && num(g, 70) & 80)) {
      warn("Unsupported · " + type);
      unsupported.push(e);
      return;
    }
    (block?.items ?? entities).push(e);
  }
  let pairs = 0,
    index = 0;
  const line = () => {
    const end = text.indexOf("\n", index),
      s = text.slice(index, end < 0 ? text.length : end).trim();
    index = end < 0 ? text.length : end + 1;
    return s;
  };
  while (index < text.length) {
    const k = line();
    if (!k && (ended || type === "EOF" || !type)) continue;
    if (!/^\d{1,4}$/.test(k) || index >= text.length || ++pairs > 1200000)
      throw Error("DXF group limit");
    const n = Number(k),
      v = line();
    if (v.length > 16384) throw Error("DXF string limit");
    if (n === 999) continue;
    if (
      n === 0 ||
      (n === 9 &&
        (section === "HEADER" ||
          (type === "SECTION" && get(current, 2) === "HEADER")))
    ) {
      flush();
      current = new Map();
      type = v.toUpperCase();
      continue;
    }
    const arr = current.get(n) ?? [];
    arr.push(v);
    current.set(n, arr);
  }
  flush();
  if (!found || !ended || section || block) throw Error("DXF incomplete");
  const unitCode = num(headers.get("$INSUNITS") ?? new Map(), 70),
    unit = codes[unitCode] ?? null;
  let count = 0,
    vertices = 0,
    budget = 0;
  function visit(
    e: Entity,
    s: Space,
    m: Matrix,
    prefix: string,
    inherited: string,
    hidden: boolean,
    stack: string[],
    parents: string[] = [],
  ) {
    if (++count > 100000 || stack.length > 20 || prefix.length > 1500)
      throw Error("DXF expansion limit");
    const { g, type } = e,
      local = get(g, 8) || "0",
      name = local === "0" ? inherited : local;
    if (!layers.has(name)) layer(name);
    const id = prefix + e.id,
      block = get(g, 2),
      key = block.toUpperCase();
    hidden ||= num(g, 60) === 1;
    let shape;
    try {
      shape = path(
        g,
        type,
        e.children.map((x) => x.g),
        m,
      );
    } catch {
      unsupported.push(e);
      warn("Invalid · " + type);
      return;
    }
    vertices += shape.points.length;
    if (vertices > 900000) throw Error("DXF point limit");
    if (
      type === "VIEWPORT" &&
      (g.has(340) ||
        num(g, 16) !== 0 ||
        num(g, 26) !== 0 ||
        num(g, 36, 1) !== 1 ||
        g.has(331))
    )
      warn("Partial · VIEWPORT");
    const label = clean(
      type === "TABLE" || type === "ACAD_TABLE"
        ? (g.get(1) ?? []).join(" | ")
        : (type === "MTEXT" ? (g.get(3) ?? []).join("") : "") +
            (get(g, 1) || get(g, 304)),
    );
    budget += label.length + id.length;
    if (budget > 8000000) throw Error("DXF text limit");
    if (shape.approximate) warn("Partial · " + type);
    if (shape.conflict) warn("DIMENSION ↔ " + id);
    if (type === "INSERT" && ![41, 42, 43].every((n) => num(g, n, 1) !== 0))
      throw Error("DXF scale");
    if (
      type === "INSERT" &&
      (!blocks.has(key) ||
        stack.includes(key) ||
        blocks.get(key)?.xref ||
        num(blocks.get(key)!.definition.g, 70) & 12)
    )
      shape.approximate = true;
    const f: Feature = {
      ...shape,
      id,
      parents,
      source: e,
      layer: name,
      text: label,
      block,
      transform: m,
      hidden,
    };
    s.items.push(f);
    for (const [x, y] of f.points) {
      s.minX = Math.min(s.minX, x);
      s.width = Math.max(s.width, x);
      s.maxY = Math.max(s.maxY, y);
      s.height = Math.min(s.height, y);
    }
    if (type !== "INSERT") return;
    const b = blocks.get(key);
    if (b && (b.xref || num(b.definition.g, 70) & 12)) return;
    if (!b || stack.includes(key)) {
      warn("Missing / cycle · " + block);
      return;
    }
    const rows = num(g, 71, 1),
      cols = num(g, 70, 1);
    if (
      !Number.isSafeInteger(rows) ||
      !Number.isSafeInteger(cols) ||
      rows < 1 ||
      cols < 1 ||
      rows * cols > 10000 ||
      (budget += rows * cols) > 8000000
    )
      throw Error("DXF array limit");
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        const local = insert(g, b.base, col, row);
        const child = compose(m, local),
          ref = id + "/" + row + "," + col + "/";
        for (const item of b.items)
          if (item.type !== "ATTDEF")
            visit(
              item,
              s,
              child,
              ref,
              name,
              hidden,
              [...stack, key],
              [...parents, name],
            );
      }
    for (const item of e.children)
      visit(item, s, m, id + "/", name, hidden, stack, [...parents, name]);
  }
  for (const e of entities) {
    const label = get(e.g, 410),
      paper = num(e.g, 67) === 1 || (label && label.toUpperCase() !== "MODEL");
    visit(
      e,
      space(
        paper && label.toUpperCase() !== "MODEL"
          ? label || "Paper"
          : paper
            ? "Paper"
            : "Model",
      ),
      world,
      "",
      "0",
      false,
      [],
    );
  }
  for (const s of spaces.values()) {
    if (!s.items.length) {
      s.minX = 0;
      s.maxY = 0;
      s.width = 1;
      s.height = 1;
    }
    const w = s.width - s.minX,
      h = s.maxY - s.height,
      d = Math.max(w, h) || 1;
    s.width = Math.max(w + d * 0.08, d / 8);
    s.height = Math.max(h + d * 0.08, d / 8);
    s.minX -= (s.width - w) / 2;
    s.maxY += (s.height - h) / 2;
  }
  if (
    spaces.size > 1 &&
    [...spaces.values()].reduce(
      (n, s) => n + s.items.filter((f) => f.source.type === "VIEWPORT").length,
      0,
    ) *
      vertices >
      5000000
  )
    throw Error("DXF viewport limit");
  if (
    [...spaces.values()].some(
      (s) => s.items.filter((f) => f.text).length > 10000,
    )
  )
    warn("Text index limit 10000");
  const origin = headers.get("$UCSORG"),
    x = headers.get("$UCSXDIR"),
    y = headers.get("$UCSYDIR");
  const ucs =
    origin && x && y
      ? { origin: point(origin), x: point(x), y: point(y) }
      : null;
  return {
    layers,
    blocks,
    spaces: [...spaces.values()],
    issues,
    unitCode,
    unit,
    ucs,
    layouts,
    unsupported,
  };
}
export type Document = ReturnType<typeof parse>;
