import type { Box, Analysis } from "../schema.ts";
import type { Mark } from "../reader.ts";
import type { Document, Space, Feature } from "./dxf.ts";
import { num, rad, type P } from "./geometry.ts";
import type { Shape } from "../vector/model.ts";
type Parser = (file: File, signal: AbortSignal) => Promise<Document>;
const parsers = new Map<string, Parser>();
export function register(format: string, parser: Parser) {
  if (!/^[a-z0-9]+$/.test(format) || parsers.has(format))
    throw Error("CAD format");
  parsers.set(format, parser);
}
register("dxf", async (file, signal) => {
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const worker = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });
  try {
    return await new Promise<Document>((resolve, reject) => {
      worker.onmessage = ({ data }) =>
        data.doc ? resolve(data.doc) : reject(Error(data.error));
      worker.onerror = () => reject(Error("DXF worker"));
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
      worker.postMessage(bytes, [bytes]);
    });
  } finally {
    worker.terminate();
  }
});
export const pin = (s: Space, [x, y]: P) => ({
  x: (x - s.minX) / s.width,
  y: (s.maxY - y) / s.height,
});
export function visible(f: Feature, hide: Set<string>) {
  return !f.hidden && !hide.has(f.layer) && !f.parents.some((p) => hide.has(p));
}
export function marks(s: Space, page: number, hide: Set<string>) {
  const out: Mark[] = [];
  for (const f of s.items) {
    if (
      !f.text ||
      !visible(f, hide) ||
      !["TEXT", "MTEXT", "ATTRIB", "DIMENSION"].includes(f.source.type)
    )
      continue;
    const { x, y } = pin(s, f.points[0]!);
    out.push({ x, y, page, text: f.text.slice(0, 2000), kind: "cad:" + f.id });
    if (out.length === 10000) break;
  }
  return out;
}
export function hit(s: Space, x: number, y: number, hide: Set<string>) {
  let chosen: Feature | undefined,
    best = 0.009 * Math.max(s.width, s.height);
  const X = x * s.width + s.minX,
    Y = s.maxY - y * s.height;
  for (const f of s.items) {
    if (!visible(f, hide)) continue;
    for (let i = 0; i < f.points.length; i++) {
      const [a, b] = f.points[i]!,
        [c, d] = f.points[i + 1] ?? (f.closed ? f.points[0]! : f.points[i]!);
      const t = Math.max(
        0,
        Math.min(
          1,
          ((X - a) * (c - a) + (Y - b) * (d - b)) /
            ((c - a) ** 2 + (d - b) ** 2 || 1),
        ),
      );
      const dist = Math.hypot(X - a - t * (c - a), Y - b - t * (d - b));
      if (dist < best) {
        best = dist;
        chosen = f;
      }
    }
  }
  return chosen;
}
export function adapter(doc: Document) {
  const hide = new Set(
    [...doc.layers.values()]
      .filter((l) => l.frozen || l.hidden)
      .map((l) => l.name),
  );
  const cad = {
    doc,
    hide,
    selected: "",
    restore(a: Analysis) {
      if (a.cad) {
        hide.clear();
        a.cad.excluded.forEach((k) => hide.add(k));
      }
    },
  };
  const at = (page: number) => doc.spaces[page - 1]!;
  async function paint(
    canvas: HTMLCanvasElement,
    page: number,
    b: Box,
    edge: number,
    signal?: AbortSignal,
  ) {
    const s = at(page),
      factor = edge / Math.max(s.width * b.w, s.height * b.h);
    canvas.width = Math.max(1, Math.round(s.width * b.w * factor));
    canvas.height = Math.max(1, Math.round(s.height * b.h * factor));
    const c = canvas.getContext("2d")!;
    c.fillStyle = "#fff";
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.setTransform(
      factor,
      0,
      0,
      -factor,
      -(s.minX + b.x * s.width) * factor,
      (s.maxY - b.y * s.height) * factor,
    );
    let visited = 0;
    async function draw(
      space: Space,
      k: number,
      viewport = false,
      frozen = new Set<string>(),
    ) {
      for (const f of space.items) {
        if (++visited % 2500 === 0) {
          await new Promise((r) => setTimeout(r, 0));
          signal?.throwIfAborted();
        }
        if (
          !visible(f, hide) ||
          frozen.has(doc.layers.get(f.layer)?.raw.get(5)?.[0] ?? "")
        )
          continue;
        const { type, g } = f.source,
          [x, y] = f.points[0]!;
        const active = !signal && cad.selected === f.id;
        c.lineWidth = (active ? 3 : 1) / k;
        c.strokeStyle = c.fillStyle = active
          ? "#0076cf"
          : f.conflict
            ? "#ba2535"
            : f.approximate
              ? "#896110"
              : "#22384b";
        if (f.points.length > 1) {
          c.beginPath();
          c.moveTo(x, y);
          for (let i = 1; i < f.points.length; i++)
            c.lineTo(f.points[i]![0], f.points[i]![1]);
          if (f.closed) c.closePath();
          if (type === "HATCH" && f.closed) {
            c.save();
            c.globalAlpha = 0.18;
            c.fill();
            c.restore();
          }
          c.stroke();
        } else if (!f.text) c.fillRect(x - 2 / k, y - 2 / k, 4 / k, 4 / k);
        if (f.text) {
          c.save();
          c.translate(x, y);
          const axis = f.transform[0];
          c.rotate(Math.atan2(axis[1], axis[0]) + num(g, 50) * rad);
          c.scale(1 / k, -1 / k);
          c.font =
            Math.min(
              300,
              Math.max(
                8,
                ["MTEXT", "TEXT", "ATTRIB"].includes(type)
                  ? num(g, 40) * k * Math.hypot(...axis)
                  : 12,
              ),
            ) + "px sans-serif";
          c.fillText(f.text.slice(0, 1000), 0, 0);
          c.restore();
        }
        if (
          !viewport &&
          !s.model &&
          type === "VIEWPORT" &&
          num(g, 69) > 1 &&
          num(g, 68) > 0 &&
          num(g, 45) > 0 &&
          !g.has(340) &&
          num(g, 16) === 0 &&
          num(g, 26) === 0 &&
          num(g, 36, 1) === 1
        ) {
          const scale = num(g, 41) / num(g, 45);
          c.save();
          c.clip();
          c.translate(num(g, 10), num(g, 20));
          c.scale(scale, scale);
          c.translate(-num(g, 12), -num(g, 22));
          c.rotate(num(g, 51) * rad);
          c.translate(-num(g, 17), -num(g, 27));
          await draw(
            doc.spaces[0]!,
            scale * k,
            true,
            new Set(g.get(331) ?? []),
          );
          c.restore();
        }
      }
    }
    await draw(s, factor);
  }
  return {
    cad,
    async hasRaster() {
      return false;
    },
    pages: doc.spaces.length,
    close() {
      cad.selected = "";
    },
    async extent(page: number) {
      const { width, height } = at(page),
        k = 6000 / Math.max(width, height);
      return { width: width * k, height: height * k, pdf: false };
    },
    crop: paint,
    async render(canvas: HTMLCanvasElement, page: number) {
      await paint(canvas, page, { x: 0, y: 0, w: 1, h: 1 }, 3000);
      return marks(at(page), page, hide);
    },
    async textPage(page: number) {
      return marks(at(page), page, hide);
    },
    async vectors(page: number, signal: AbortSignal) {
      const s = at(page),
        k = 3000 / Math.max(s.width, s.height),
        width = s.width * k,
        height = s.height * k,
        shapes: Shape[] = [],
        viewport = [1, 0, 0, 1, 0, 0];
      let partial = !!doc.issues.size,
        n = 0;
      for (const [i, f] of s.items.entries()) {
        signal.throwIfAborted();
        if (
          f.points.length < 2 ||
          !visible(f, hide) ||
          f.approximate ||
          ["VIEWPORT", "DIMENSION"].includes(f.source.type)
        )
          continue;
        if ((n += f.points.length) > 300000 || shapes.length >= 30000) {
          partial = true;
          break;
        }
        if (f.points.length > 10000) {
          partial = true;
          continue;
        }
        const raw = f.points.flatMap(([x, y], j) => [
          j ? 1 : 0,
          (x - s.minX) * k,
          (s.maxY - y) * k,
        ]);
        if (f.closed) raw.push(4);
        shapes.push({
          id: "v" + i,
          operators: [i],
          matrix: viewport,
          raw,
          clips: [],
          stroke: "#22384b",
          fill: null,
          width: 1,
          dash: [],
          phase: 0,
          rule: "nonzero",
          masked: false,
          strokeAlpha: 1,
          fillAlpha: 0,
        });
      }
      return {
        width,
        height,
        shapes,
        viewport,
        rotation: 0,
        clips: [],
        partial,
        raster: false,
      };
    },
  };
}
let active = 0;
export async function openCAD(file: File, signal?: AbortSignal) {
  const parser = parsers.get(file.name.split(".").at(-1)!.toLowerCase());
  if (!parser) return;
  if (active >= 2) throw Error("CAD busy");
  active++;
  try {
    return adapter(
      await parser(
        file,
        AbortSignal.any([
          AbortSignal.timeout(30000),
          ...(signal ? [signal] : []),
        ]),
      ),
    );
  } finally {
    active--;
  }
}
export type Cad = ReturnType<typeof adapter>["cad"];
