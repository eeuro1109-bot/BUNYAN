import { OPS as O, Util } from "pdfjs-dist";
import type { Shape, VectorPage } from "./model.ts";
import { decode, disjoint, type Decoded } from "./path.ts";
const strokes = new Set<number>([
  O.stroke,
  O.closeStroke,
  O.fillStroke,
  O.eoFillStroke,
  O.closeFillStroke,
  O.closeEOFillStroke,
]);
const fills = new Set<number>([
  O.fill,
  O.eoFill,
  O.fillStroke,
  O.eoFillStroke,
  O.closeFillStroke,
  O.closeEOFillStroke,
]);
const even = new Set<number>([O.eoFill, O.eoFillStroke, O.closeEOFillStroke]);
const images = new Set<number>([
  O.paintImageXObject,
  O.paintInlineImageXObject,
  O.paintInlineImageXObjectGroup,
  O.paintImageXObjectRepeat,
  O.paintImageMaskXObject,
  O.paintImageMaskXObjectGroup,
  O.paintImageMaskXObjectRepeat,
]);
const limit = () => {
  throw Error("Vector limit");
};
function pattern(args: unknown[]) {
  return args[0] === "TilingPattern"
    ? "TilingPattern " + args.slice(5, 9).join(" / ")
    : "Shading";
}
// PDF.js 6.5 emits the paint operation and compact DrawOPS together.
export async function extractPaths(
  list: { fnArray: number[]; argsArray: unknown[] },
  view: {
    width: number;
    height: number;
    transform: number[];
    rotation: number;
  },
  visible: (properties: unknown) => boolean,
  signal: AbortSignal,
) {
  const { width, height, rotation, transform: viewport } = view,
    { fnArray, argsArray } = list;
  if (
    fnArray.length > 250000 ||
    !(width > 0 && height > 0) ||
    Math.max(width, height) > 1e7
  )
    limit();
  let state: Omit<Shape, "id" | "operators" | "raw" | "rule"> = {
    matrix: viewport,
    clips: [],
    stroke: "#000000",
    fill: "#000000",
    strokeAlpha: 1,
    fillAlpha: 1,
    dash: [],
    phase: 0,
    width: 1,
    masked: false,
  };
  const stack: (typeof state)[] = [],
    visibility: boolean[] = [],
    clips: VectorPage["clips"] = [],
    bounds: Decoded["bounds"][] = [],
    shapes: Shape[] = [],
    duplicates = new Map<string, Shape>();
  let raster = false,
    partial = false,
    pending: Shape["rule"] | undefined,
    weight = 0,
    vertices = 0,
    hidden = false,
    maskDepth = 0;
  function clip(raw: number[], rule: Shape["rule"]) {
    if (state.clips.length >= 64 || clips.length >= 12000) limit();
    const c = { raw, rule, matrix: state.matrix };
    bounds.push(decode(c).bounds);
    state.clips = [...state.clips, clips.length];
    clips.push(c);
  }
  function dash(values: number[], phase: number) {
    if (values.length > 256) limit();
    state.dash = Array.from(values);
    state.phase = phase;
  }
  for (let i = 0; i < fnArray.length; i++) {
    if (i % 750 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      signal.throwIfAborted();
    }
    const op = fnArray[i]!,
      args = (argsArray[i] ?? []) as any[];
    if (maskDepth) {
      if (op === O.beginGroup) maskDepth++;
      if (op === O.endGroup) maskDepth--;
      continue;
    }
    if (op === O.beginGroup && args[0]?.smask) {
      maskDepth = 1;
      partial = true;
      continue;
    }
    if (op === O.beginMarkedContent || op === O.beginMarkedContentProps) {
      visibility.push(hidden);
      hidden = hidden || (args[0] === "OC" && !visible(args[1]));
      continue;
    }
    if (op === O.endMarkedContent) {
      hidden = visibility.pop() ?? false;
      continue;
    }
    if (hidden) continue;
    if (images.has(op)) {
      raster = true;
      continue;
    }
    switch (op) {
      case O.save:
      case O.paintFormXObjectBegin:
      case O.beginGroup: {
        if (stack.length > 128) limit();
        stack.push(state);
        state = { ...state };
        if (op === O.beginGroup && args[0]?.bbox) {
          const base = state.matrix;
          if (args[0].matrix)
            state.matrix = Util.transform(base, args[0].matrix);
          const [x, y, X, Y] = args[0].bbox;
          clip([0, x, y, 1, X, y, 1, X, Y, 1, x, Y, 4], "nonzero");
          state.matrix = base;
        }
        if (op === O.paintFormXObjectBegin) {
          if (args[0]) state.matrix = Util.transform(state.matrix, args[0]);
          if (args[1]) {
            const [x, y, X, Y] = args[1];
            clip([0, x, y, 1, X, y, 1, X, Y, 1, x, Y, 4], "nonzero");
          }
        }
        break;
      }
      case O.restore:
      case O.paintFormXObjectEnd:
      case O.endGroup:
        state = stack.pop() ?? state;
        break;
      case O.transform:
        state.matrix = Util.transform(state.matrix, args);
        break;
      case O.setLineWidth:
        state.width = args[0];
        break;
      case O.setDash:
        dash(args[0], args[1]);
        break;
      case O.setGState:
        for (const [key, value] of args[0]) {
          if (key === "LW") state.width = value;
          if (key === "D") dash(value[0], value[1]);
          if (key === "CA") state.strokeAlpha = value;
          if (key === "ca") state.fillAlpha = value;
          if (key === "SMask") state.masked = !!value;
        }
        break;
      case O.setStrokeRGBColor:
        state.stroke = args[0];
        break;
      case O.setFillRGBColor:
        state.fill = args[0];
        break;
      case O.setStrokeTransparent:
        state.stroke = null;
        break;
      case O.setFillTransparent:
        state.fill = null;
        break;
      case O.setStrokeColorN:
        state.stroke = pattern(args);
        break;
      case O.setFillColorN:
        state.fill = pattern(args);
        break;
      case O.clip:
        pending = "nonzero";
        break;
      case O.eoClip:
        pending = "evenodd";
        break;
      case O.shadingFill:
        partial = true;
        break;
      case O.constructPath: {
        const [paint, packed] = args,
          buffer = packed?.[0] as Float32Array | undefined;
        // rawFillPath is traced from an image mask, not source linework.
        if (paint === O.rawFillPath) {
          raster = true;
          break;
        }
        if ((buffer?.length ?? 0) > 32000) limit();
        const raw = Array.from(buffer ?? []);
        weight += raw.length + state.dash.length + state.clips.length;
        if (weight > 650000) limit();
        const stroke =
            strokes.has(paint) && state.strokeAlpha > 0 ? state.stroke : null,
          fill = fills.has(paint) && state.fillAlpha > 0 ? state.fill : null;
        if ((stroke || fill) && raw.length) {
          const rule = even.has(paint) ? "evenodd" : "nonzero";
          const s = { ...state, raw, stroke, fill, rule } as const;
          const { bounds: box, parts } = decode(s);
          vertices += parts.reduce((n, p) => n + p.points.length, 0);
          if (vertices > 350000) limit();
          if (state.masked) partial = true;
          if (
            (box.x < box.right || box.y < box.bottom) &&
            !disjoint(box, { x: 0, y: 0, right: width, bottom: height }) &&
            !state.clips.some((c) => disjoint(box, bounds[c]!))
          ) {
            const key = JSON.stringify(s),
              old = duplicates.get(key);
            if (old) old.operators.push(i);
            else {
              if (shapes.length >= 30000) limit();
              const shape = { ...s, id: "v" + i, operators: [i] };
              duplicates.set(key, shape);
              shapes.push(shape);
            }
          }
        }
        if (pending) {
          clip(raw, pending);
          pending = undefined;
        }
        break;
      }
    }
  }
  return { width, height, rotation, viewport, clips, shapes, raster, partial };
}
