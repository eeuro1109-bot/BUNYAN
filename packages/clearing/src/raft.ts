import clip, { type Pair, type MultiPolygon } from "polygon-clipping";
import {
  D,
  num,
  row,
  sum,
  fmt,
  requireValue as check,
  type Num,
} from "./common.ts";
import { area, clippedArea } from "./geometry.ts";
import { model, type Footing } from "./footing.ts";
import { priorCells, type Prior } from "./strip.ts";
import {
  adjacent,
  cut,
  exposed,
  loft,
  subtract,
  volume,
  type Cell,
  type Face,
  type P,
} from "./solids.ts";

const signed = (s: string) => num(s, true, true).toNumber();
const distance = (s: string) => num(s, true).toNumber();
const cross = (a: Pair, b: Pair, c: Pair) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const close = (ring: Pair[]): MultiPolygon => [[[...ring, ring[0]!]]];
const validate = (ok: unknown) =>
  check(
    ok,
    "تحقق من حدود الحفر والإحداثيات والمناسيب",
    "Check boundaries, coordinates and elevations",
  );
const flat = (z: number): Face => ({
  kind: "other",
  points: [[0, 0, z]],
  normal: [0, 0, 1],
});
const total = (cells: Cell[]) => cells.reduce((v, c) => v + volume(c), 0);
const split = (s: string) => s.trim().split(/[\s,،]+/);
const size = (r: Pair[]) => clippedArea(close(r));
function plan(f: Footing, needCentre: boolean) {
  if (f.outline === "polygon") {
    const ring = area({
      ...row(f.id),
      shape: "polygon",
      points: f.boundary,
      confirmed: f.projected,
    }).ring!;
    const gaps =
      f.raftType === "bulk"
        ? ring.map(() => 0)
        : split(f.offsets).map(distance);
    check(
      gaps.length === ring.length,
      "أدخل مسافة عمل لكل ضلع حسب ترتيب الرؤوس",
      "Enter one clearance for each successive edge",
    );
    const sign = Math.sign(
      ring.reduce(
        (s, p, i) => s + cross(ring[0]!, p, ring[(i + 1) % ring.length]!),
        0,
      ),
    );
    const edges = ring.map((p, i) => {
      const q = ring[(i + 1) % ring.length]!,
        dx = q[0] - p[0],
        dy = q[1] - p[1],
        k = (sign * gaps[i]!) / Math.hypot(dx, dy);
      return { x: p[0] + dy * k, y: p[1] - dx * k, dx, dy };
    });
    const base = edges.map((b, i): Pair => {
      const a = edges[(i + edges.length - 1) % edges.length]!,
        det = a.dx * b.dy - a.dy * b.dx;
      if (!det) {
        validate(gaps[i] === gaps[(i + edges.length - 1) % edges.length]);
        return [b.x, b.y];
      }
      const t = ((b.x - a.x) * a.dy - (b.y - a.y) * a.dx) / det;
      return [b.x + t * b.dx, b.y + t * b.dy];
    });
    validate(
      clip.union(close(base)).length === 1 &&
        !clip.difference(close(ring), close(base)).length,
    );
    for (const [i, a] of base.entries()) {
      const b = base[(i + 1) % base.length]!,
        d = edges[i]!;
      validate((b[0] - a[0]) * d.dx + (b[1] - a[1]) * d.dy > 0);
    }
    return { base, core: ring };
  }
  const x = needCentre || f.cx ? signed(f.cx) : 0,
    y = needCentre || f.cy ? signed(f.cy) : 0;
  const l = num(f.length).toNumber(),
    w = num(f.width).toNumber();
  const halfL = (f.blinding ? num(f.leanL).toNumber() : l) / 2,
    halfW = (f.blinding ? num(f.leanW).toNumber() : w) / 2;
  validate(halfL * 2 >= l && halfW * 2 >= w);
  function box(c: number[]): Pair[] {
    const a = x - halfL - c[0]!,
      b = x + halfL + c[1]!,
      d = y - halfW - c[2]!,
      e = y + halfW + c[3]!;
    return [
      [a, d],
      [b, d],
      [b, e],
      [a, e],
    ];
  }
  return { base: box(f.work.map(distance)), core: box([0, 0, 0, 0]) };
}
// Split any simple concave footprint into convex vertical slabs.
function slabs(ring: Pair[]) {
  const xs = [...new Set(ring.map((p) => p[0]))].sort((a, b) => a - b);
  const result: Pair[][] = [];
  for (let i = 1; i < xs.length; i++) {
    const x = xs[i - 1]!,
      y = xs[i]!,
      mid = (x + y) / 2;
    const edges = ring
      .flatMap((a, j) => {
        const b = ring[(j + 1) % ring.length]!;
        if (a[0] > mid === b[0] > mid) return [];
        return [
          (t: number) => a[1] + ((t - a[0]) * (b[1] - a[1])) / (b[0] - a[0]),
        ];
      })
      .sort((a, b) => a(mid) - b(mid));
    for (let j = 0; j < edges.length; j += 2) {
      const lo = edges[j]!,
        hi = edges[j + 1]!;
      result.push([
        [x, lo(x)],
        [y, lo(y)],
        [y, hi(y)],
        [x, hi(x)],
      ]);
    }
  }
  return result;
}
type Vertex = [number, number, number, number];
function surface(points: Vertex[], k: 2 | 3): Face {
  const a = points[0]!,
    b = points[1]!,
    c = points[2]!;
  const det = cross([a[0], a[1]], [b[0], b[1]], [c[0], c[1]]);
  validate(Math.abs(det) > 1e-10);
  const u =
    ((b[k] - a[k]) * (c[1] - a[1]) - (c[k] - a[k]) * (b[1] - a[1])) / det;
  const v =
    ((c[k] - a[k]) * (b[0] - a[0]) - (b[k] - a[k]) * (c[0] - a[0])) / det;
  const n = Math.hypot(u, v, 1);
  return {
    kind: "other",
    normal: [-u / n, -v / n, 1 / n],
    points: [[a[0], a[1], a[k]]],
  };
}
type Block = { cell: Cell; ground: Face };
function prism(r: Pair[], z: number) {
  return r.map(([x, y]): P => [x, y, z]);
}
function survey(
  f: Footing,
  base: Pair[],
  blocks: Block[],
  trace: string[],
  fills: Cell[],
) {
  const n = f.surface === "grid" ? 4 : 3;
  const boundary = close(base),
    tiles: MultiPolygon[] = [];
  const nodes = new Map<string, string>();
  const lines = f.mesh.trim().split(/\n+/);
  validate(f.projected && lines.length <= 300);
  let fill = 0;
  for (const [index, line] of lines.entries()) {
    const vertices = line.split(";").map((raw) => {
      const numbers = split(raw).map(signed);
      validate(numbers.length === 4);
      const key = numbers.slice(0, 2).join(","),
        levels = numbers.slice(2).join(",");
      validate(!nodes.has(key) || nodes.get(key) === levels);
      nodes.set(key, levels);
      numbers[2] = numbers[2]! - (f.strip ? distance(f.strip) : 0);
      return numbers as Vertex;
    });
    validate(vertices.length === n);
    const ring = vertices.map(([x, y]): Pair => [x, y]);
    const tile = close(ring);
    if (n === 4) {
      const [a, b, c, d] = vertices as [Vertex, Vertex, Vertex, Vertex];
      validate(
        Math.hypot(a[0] + c[0] - b[0] - d[0], a[1] + c[1] - b[1] - d[1]) <
          1e-7 &&
          Math.abs(
            (b[0] - a[0]) * (d[0] - a[0]) + (b[1] - a[1]) * (d[1] - a[1]),
          ) < 1e-7,
      );
    }
    const mask = clip.intersection(boundary, tile);
    if (mask.length) tiles.push(mask);
    // The centre fan preserves the four-corner mean on a full rectangle.
    const centre = vertices[0]!.map((_, i) =>
      vertices.reduce((s, v) => s + v[i]! / n, 0),
    ) as Vertex;
    const triangles =
      n === 3
        ? [vertices]
        : vertices.map((v, i) => [v, vertices[(i + 1) % n]!, centre]);
    const start = blocks.length;
    for (const tri of triangles) {
      const ground = surface(tri, 2),
        bottom = surface(tri, 3);
      const zs = tri.flatMap((p) => [p[2], p[3]]);
      const footprint = clip.intersection(
        boundary,
        close(tri.map(([x, y]): Pair => [x, y])),
      );
      for (const polygon of footprint)
        for (const part of slabs(polygon[0]!)) {
          const bounds = loft(
            prism(part, Math.min(...zs) - 1),
            prism(part, Math.max(...zs) + 1),
            false,
            false,
            true,
          );
          const [lower, upper] = cut(bounds, ground);
          const cell = cut(lower, bottom)[1];
          const filled = cut(upper, bottom)[0];
          if (volume(filled) > 1e-10) fills.push(filled);
          fill += volume(filled);
          if (volume(cell) > 1e-10) blocks.push({ cell, ground });
        }
    }
    const depths = vertices.map((p) => p[2] - p[3]);
    const whole =
      depths.every((x) => x >= 0) && !clip.difference(tile, boundary).length;
    trace.push(
      "#" +
        (index + 1) +
        " · " +
        (whole
          ? fmt(size(ring)) + " × (" + depths.join(" + ") + ") / " + n
          : "∫ max(H,0) dA") +
        " = " +
        fmt(new D(total(blocks.slice(start).map((b) => b.cell)))) +
        " m³",
    );
  }
  check(
    tiles.length &&
      !clip.difference(boundary, clip.union(tiles[0]!, ...tiles.slice(1)))
        .length &&
      sum(tiles.map(clippedArea))
        .minus(size(base))
        .abs()
        .lte(size(base).mul("1e-9")),
    "غطِّ كامل حدود الحفر بخلايا غير متداخلة",
    "Cover the entire excavation with non-overlapping cells",
  );
  return fill;
}
function build(f: Footing, located: boolean) {
  const variable = f.surface !== "constant";
  const { core, base } = plan(f, located || variable);
  const blocks: Block[] = [],
    trace: string[] = [];
  const benches: string[][] = [];
  const fills: Cell[] = [];
  let fill = 0,
    top = base;
  if (variable) fill = survey(f, base, blocks, trace, fills);
  else {
    const ground =
      f.byLevel || located || f.ground || f.water ? signed(f.ground) : 0;
    const bottom = f.byLevel
      ? signed(f.bottom)
      : ground - num(f.depth).toNumber();
    const start = ground - (f.strip ? distance(f.strip) : 0);
    if (f.raftType === "bulk" && start <= bottom) {
      check(
        f.shape === "vertical",
        "استخدم مقطعاً عمودياً لمناطق الردم",
        "Use a vertical profile in fill areas",
      );
      if (start < bottom)
        for (const r of slabs(base))
          fills.push(
            loft(prism(r, start), prism(r, bottom), false, false, true),
          );
      fill = total(fills);
      trace.push(
        "H = " +
          start +
          " − (" +
          bottom +
          ") = " +
          (start - bottom) +
          " m · V fill = " +
          fill +
          " m³",
      );
      return {
        f,
        blocks,
        raw: 0,
        fill,
        fills,
        core,
        base,
        top,
        trace,
        benches,
      };
    }
    validate(start > bottom);
    trace.push(
      "H = " +
        ground +
        " − (" +
        bottom +
        ") − " +
        (f.strip || 0) +
        " = " +
        fmt(new D(start - bottom)) +
        " m",
    );
    if (f.outline === "polygon") {
      for (const part of slabs(base))
        blocks.push({
          cell: loft(
            prism(part, bottom),
            prism(part, start),
            false,
            false,
            true,
          ),
          ground: flat(start),
        });
      trace.push(
        "½ |Σ (xᵢ yᵢ₊₁ − xᵢ₊₁ yᵢ)| × H = " +
          fmt(size(base)) +
          " × " +
          fmt(new D(start - bottom)),
      );
    } else {
      const m = model(
        { ...f, count: "1", layers: [{ ...f.layers[0]!, thickness: "" }] },
        false,
      );
      const x = f.cx ? signed(f.cx) : 0,
        y = f.cy ? signed(f.cy) : 0;
      trace.push(
        "Lb = " +
          (f.blinding ? f.leanL : f.length) +
          " + " +
          f.work[0] +
          " + " +
          f.work[1] +
          " = " +
          fmt(m.base[0]!.plus(m.base[1]!)) +
          " m",
      );
      trace.push(
        "Wb = " +
          (f.blinding ? f.leanW : f.width) +
          " + " +
          f.work[2] +
          " + " +
          f.work[3] +
          " = " +
          fmt(m.base[2]!.plus(m.base[3]!)) +
          " m",
      );
      trace.push(
        "A sides = Σ [(e₁ + e₂)/2 × ΔH × √(1 + m²)] = " +
          m.faces.map(fmt).join(" + ") +
          " = " +
          fmt(m.side) +
          " m²",
      );
      function ring(b: Num[]): Pair[] {
        const p = (i: number, j: number): Pair => [
          x + (i ? 1 : -1) * b[i]!.toNumber(),
          y + (j === 2 ? -1 : 1) * b[j]!.toNumber(),
        ];
        return [p(0, 2), p(1, 2), p(1, 3), p(0, 3)];
      }
      for (const d of m.detail) {
        top = ring(d.top);
        const bottomRing = ring(d.base),
          lo = m.bottom.plus(d.low),
          hi = m.bottom.plus(d.high);
        blocks.push({
          cell: loft(
            prism(bottomRing, lo.toNumber()),
            prism(top, hi.toNumber()),
            false,
            false,
            true,
          ),
          ground: flat(start),
        });
        const dims = (r: Num[]) =>
          fmt(r[0]!.add(r[1]!)) + " × " + fmt(r[2]!.add(r[3]!));
        benches.push([
          f.id,
          fmt(lo),
          fmt(hi),
          dims(d.base),
          dims(d.mid),
          dims(d.top),
          f.shape === "steps"
            ? f.steps
                .trim()
                .split(/\n+/)
                [benches.length]!.trim()
                .split(/[ ,،\t]+/)
                .slice(1)
                .join(" / ")
            : "—",
          fmt(d.volume),
        ]);
        trace.push("V = " + d.formula + " m³");
      }
    }
  }
  const raw = total(blocks.map((b) => b.cell));
  if (!variable && f.shape === "vertical")
    trace.push(
      "V = " +
        fmt(size(base)) +
        " × " +
        fmt(
          num(
            f.byLevel
              ? num(f.ground, true, true)
                  .minus(num(f.bottom, true, true))
                  .toFixed()
              : f.depth,
          ).minus(f.strip ? num(f.strip, true) : 0),
        ) +
        " = " +
        fmt(new D(raw)) +
        " m³",
    );
  return { f, blocks, raw, fill, fills, core, base, top, trace, benches };
}
function divide(block: Block, f: Footing) {
  let rest = block.cell,
    depth = 0;
  const pieces = f.layers.map((r, i) => {
    const key = f.id + " / " + (i + 1);
    if (!r.thickness && i === f.layers.length - 1) {
      const cell = rest;
      rest = [];
      return { cell, key, r };
    }
    depth += num(r.thickness).toNumber();
    const [x, y, z] = block.ground.points[0]!;
    const [below, cell] = cut(rest, {
      ...block.ground,
      points: [[x, y, z - depth]],
    });
    rest = below;
    return { cell, key, r };
  });
  check(
    volume(rest) < 1e-8,
    "الطبقات لا تغطي كامل عمق الحفر",
    "Layers must cover full depth",
  );
  return pieces;
}
export function raftExcavation(
  forms: Footing[],
  confirmed: boolean,
  pits: Prior[],
  strips: Prior[],
  previous: Prior[],
  bulk?: { exclusions: string; prior: Cell[] },
) {
  check(
    forms.length &&
      forms.every((f) => f.id.trim() && f.id === f.id.trim()) &&
      new Set(forms.map((f) => f.id)).size === forms.length,
    "تحقق من معرفات المناطق",
    "Unique zone IDs required",
  );
  check(
    confirmed || [...pits, ...strips, ...previous].every((p) => p.mapped),
    "أكد الانفصال عن الحفر غير الموقّع",
    "Confirm separation from unmapped excavations",
  );
  const masks = priorCells(pits, strips, [0, 0, 0]);
  for (const group of previous.filter((p) => p.mapped))
    for (const v of group.forms)
      masks.push(...build(v, true).blocks.map((b) => b.cell));
  if (bulk) masks.push(...bulk.prior);
  const located =
    forms.length > 1 || masks.length > 0 || !!bulk?.exclusions.trim();
  const zones = forms.map((f) => build(f, located));
  const exclusionStart = masks.length;
  const excluded: Pair[][] = [];
  const fillCells: Cell[] = [],
    netCells: Cell[] = [];
  let excludedVolume = 0;
  if (bulk?.exclusions.trim()) {
    const zs = zones
      .flatMap((z) => [...z.blocks.map((b) => b.cell), ...z.fills])
      .flatMap((c) => c.flatMap((f) => f.points.map((p) => p[2])));
    const min = zs.reduce((a, b) => Math.min(a, b), Infinity) - 1,
      max = zs.reduce((a, b) => Math.max(a, b), -Infinity) + 1;
    for (const text of bulk.exclusions.trim().split(/\n+/)) {
      const ring = area({
        ...row("mask"),
        shape: "polygon",
        points: text,
        confirmed: true,
      }).ring!;
      excluded.push(ring);
      if (zs.length)
        for (const poly of slabs(ring))
          masks.push(
            loft(prism(poly, min), prism(poly, max), false, false, true),
          );
    }
  }
  const all = zones.flatMap((z) => z.blocks.map((b) => b.cell));
  check(
    all.length + masks.length + zones.reduce((n, z) => n + z.fills.length, 0) <=
      800,
    "الحد 800 مجسم فرعي",
    "Maximum 800 solid cells",
  );
  if (bulk)
    for (const z of zones)
      for (const c of z.fills) {
        let pieces = [c];
        for (const mask of [...masks.slice(exclusionStart), ...fillCells]) {
          if (adjacent(c, mask))
            pieces = pieces.flatMap((piece) => subtract(piece, mask));
        }
        for (const cut of all)
          if (adjacent(c, cut))
            for (const piece of pieces) {
              check(
                volume(piece) - total(subtract(piece, cut)) < 1e-7,
                "تعارض الحفر والردم في الحيز نفسه",
                "Conflicting cut and fill in the same space",
              );
            }
        fillCells.push(...pieces);
      }
  type Material = Footing["layers"][number];
  const quantities: {
    key: string;
    r: Material;
    bank: Num;
    loose: Num | null;
    tons: Num | null;
  }[] = [];
  let wet = 0,
    known = 0,
    shared = 0,
    deducted = 0,
    sides = 0,
    extra = 0,
    index = 0;
  const blockers = [...masks, ...all];
  const results = zones.map((z, i) => {
    const f = z.f,
      water = f.water ? signed(f.water) : null;
    const amounts = f.layers.map(() => 0);
    const layerLevels = f.layers.map(() => ({
      low: Infinity,
      high: -Infinity,
    }));
    let zoneV = 0;
    for (const block of z.blocks) {
      const k = masks.length + index++;
      const near = blockers.flatMap((cell, j) =>
        j !== k && adjacent(block.cell, cell)
          ? [{ cell, prior: j < k, j }]
          : [],
      );
      for (const face of block.cell)
        if (face.kind === "side") sides += exposed(face, near);
      for (const [j, piece] of divide(block, f).entries()) {
        if (!piece.cell.length) continue;
        let pieces = [piece.cell];
        for (const mask of near) {
          if (!mask.prior) continue;
          const before = total(pieces);
          pieces = pieces.flatMap((c) => subtract(c, mask.cell));
          const diff = Math.max(0, before - total(pieces));
          if (mask.j >= exclusionStart && mask.j < masks.length)
            excludedVolume += diff;
          if (mask.j < masks.length) deducted += diff;
          else shared += diff;
        }
        if (bulk) netCells.push(...pieces);
        const amount = total(pieces);
        for (const cell of pieces)
          for (const face of cell)
            for (const point of face.points) {
              const level = layerLevels[j]!;
              level.low = Math.min(level.low, point[2]);
              level.high = Math.max(level.high, point[2]);
            }
        amounts[j] = amounts[j]! + amount;
        zoneV += amount;
        if (water !== null) {
          known += amount;
          wet += total(pieces.map((c) => cut(c, flat(water))[0]));
        }
      }
    }
    for (const [j, r] of f.layers.entries()) {
      const bank = new D(amounts[j]!);
      const loose = r.swell
        ? bank.mul(num(r.swell, true).div(100).plus(1))
        : null;
      const tons = r.density ? bank.mul(num(r.density)).div(1000) : null;
      if (bank.gt(0))
        quantities.push({ key: f.id + " / " + (j + 1), r, bank, loose, tons });
    }
    if (i) extra += zoneV;
    return {
      ...z,
      layerLevels,
      net: new D(zoneV),
      baseArea: size(z.base),
      topArea: size(z.top),
    };
  });
  const bank = sum(quantities.map((l) => l.bank)),
    soil = sum(
      quantities.filter((l) => l.r.kind === "soil").map((l) => l.bank),
    );
  return {
    zones: results,
    layers: quantities,
    raw: new D(total(all)),
    overlap: new D(shared),
    deducted: new D(deducted),
    sides: new D(sides),
    extra: new D(extra),
    bank,
    soil,
    rock: bank.minus(soil),
    excluded,
    netCells,
    fillCells,
    excludedVolume: new D(excludedVolume),
    fill: new D(bulk ? total(fillCells) : zones[0]!.fill),
    above: known ? new D(Math.max(0, known - wet)) : null,
    below: known ? new D(wet) : null,
    unknown: forms.every((f) => f.water)
      ? new D(0)
      : D.max(0, bank.minus(known)),
    loose: quantities.every((l) => l.loose)
      ? sum(quantities.map((l) => l.loose!))
      : null,
    tons: quantities.every((l) => l.tons)
      ? sum(quantities.map((l) => l.tons!))
      : null,
  };
}

// A geological mesh may pinch out or cover only part of the excavation.
// Reuse the survey triangulation on each tile before clipping to the cut.
export function rockMesh(f: Footing, trace: string[]) {
  const blocks: Block[] = [],
    nodes = new Map<string, string>();
  const lines = f.mesh.trim().split(/\n+/);
  validate(lines.length <= 300);
  for (const line of lines) {
    const ring = line.split(";").map((raw): Pair => {
      const [x, y, z, b, ...rest] = split(raw).map(signed);
      validate(!rest.length && z! >= b!);
      const key = x + "," + y,
        levels = z + "," + b;
      validate(!nodes.has(key) || nodes.get(key) === levels);
      nodes.set(key, levels);
      return [x!, y!];
    });
    validate(size(ring).gt(0));
    survey(
      { ...f, mesh: line, strip: "", projected: true },
      ring,
      blocks,
      trace,
      [],
    );
  }
  return blocks.map((b) => b.cell);
}
