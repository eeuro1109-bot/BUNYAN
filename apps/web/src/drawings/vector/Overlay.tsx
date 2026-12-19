import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Area, Pin, VectorPage } from "./model.ts";
import { decode, type Decoded } from "./path.ts";
export function paths(v: VectorPage) {
  return {
    clips: v.clips.map((c) => decode(c).path),
    items: v.shapes.map(decode),
  };
}
export type Drawing = ReturnType<typeof paths>;
function clipped(
  ctx: CanvasRenderingContext2D,
  v: VectorPage,
  d: Drawing,
  i: number,
) {
  for (const n of v.shapes[i]!.clips) ctx.clip(d.clips[n]!, v.clips[n]!.rule);
}
export function pick(v: VectorPage, d: Drawing, p: Pin) {
  const ctx = document.createElement("canvas").getContext("2d")!,
    x = p.x * v.width,
    y = p.y * v.height;
  ctx.lineWidth = Math.max(v.width, v.height) / 350;
  let fill = -1;
  for (let i = d.items.length - 1; i >= 0; i--) {
    const s = v.shapes[i]!,
      path = d.items[i]!.path;
    if (
      !s.clips.every((n) =>
        ctx.isPointInPath(d.clips[n]!, x, y, v.clips[n]!.rule),
      )
    )
      continue;
    if (ctx.isPointInStroke(path, x, y)) return i;
    if (fill < 0 && s.fill && ctx.isPointInPath(path, x, y, s.rule)) fill = i;
  }
  return fill;
}
export function Overlay({
  host,
  v,
  d,
  index,
  area,
  points,
}: {
  host: HTMLElement;
  v: VectorPage;
  d: Drawing;
  index: number;
  area: Area;
  points: Pin[];
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const scale = 3200 / Math.max(v.width, v.height);
    canvas.width = Math.max(1, Math.round(v.width * scale));
    canvas.height = Math.max(1, Math.round(v.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.scale(canvas.width / v.width, canvas.height / v.height);
    function paint(item: Decoded, i: number) {
      const s = v.shapes[i]!;
      ctx.save();
      clipped(ctx, v, d, i);
      ctx.strokeStyle = i === index ? "#e83d06" : "#007fbc";
      ctx.lineWidth = (i === index ? 6 : 2) / scale;
      if (s.dash.length) ctx.setLineDash([10 / scale, 6 / scale]);
      if (s.fill && i === index) {
        ctx.fillStyle = "rgba(244,116,36,.18)";
        ctx.fill(item.path, s.rule);
      }
      ctx.stroke(item.path);
      ctx.restore();
    }
    d.items.forEach(paint);
    if (d.items[index]) paint(d.items[index]!, index);
    ctx.strokeStyle = "#007b51";
    ctx.lineWidth = 4 / scale;
    if (area.w < 1 || area.h < 1)
      ctx.strokeRect(
        area.x * v.width,
        area.y * v.height,
        area.w * v.width,
        area.h * v.height,
      );
    for (const p of points) {
      ctx.beginPath();
      ctx.arc(p.x * v.width, p.y * v.height, 12 / scale, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, [v, d, index, area, points]);
  return createPortal(
    <canvas
      ref={ref}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
      }}
    />,
    host,
  );
}
