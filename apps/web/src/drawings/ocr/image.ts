import type { Box } from "../schema.ts";
import type { Token } from "./provider.ts";
export type Point = { x: number; y: number };
const clamp = (v: number) => Math.min(1, Math.max(0, v));

// Map rectified coordinates back to the four engineer-selected corners, clockwise.
function homography(points: Point[]) {
  if (!points.length) return (x: number, y: number) => ({ x, y });
  if (points.length !== 4) throw Error("Corners");
  for (let i = 0; i < 4; i++) {
    const a = points[i]!,
      b = points[(i + 1) % 4]!,
      c = points[(i + 2) % 4]!;
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) < 1e-5)
      throw Error("Corners");
  }
  const [a, b, c, d] = points as [Point, Point, Point, Point];
  const dx = b.x - c.x,
    dy = b.y - c.y,
    ex = d.x - c.x,
    ey = d.y - c.y,
    sx = a.x - b.x + c.x - d.x,
    sy = a.y - b.y + c.y - d.y,
    det = dx * ey - ex * dy,
    g = (sx * ey - ex * sy) / det,
    h = (dx * sy - sx * dy) / det;
  const axis = (p: number, q: number, r: number) => (x: number, y: number) =>
    (p + (q - p + g * q) * x + (r - p + h * r) * y) / (1 + g * x + h * y);
  const X = axis(a.x, b.x, d.x),
    Y = axis(a.y, b.y, d.y);
  return (x: number, y: number) => ({ x: clamp(X(x, y)), y: clamp(Y(x, y)) });
}

// Projection-profile search on sparse dark pixels. Keep zero when the peak is weak.
function deskew(gray: Uint8ClampedArray, w: number, h: number) {
  const points: number[] = [];
  for (let i = 0; i < w * h; i += Math.max(1, Math.ceil((w * h) / 160000))) {
    if (gray[4 * i]! < 135) points.push(i % w, Math.floor(i / w));
  }
  if (points.length < 180 || points.length > 75000) return 0;
  let best = 0,
    angle = 0;
  for (let n = -20; n <= 20; n++) {
    const slope = Math.tan((n * Math.PI) / 360),
      bins = new Uint32Array(h + w + 2);
    let score = 0;
    for (let j = 0; j < points.length; j += 2) {
      const k = Math.floor(points[j + 1]! + slope * points[j]! + w / 2);
      score += 2 * bins[k]! + 1;
      bins[k] = bins[k]! + 1;
    }
    if (n === 0 && score >= best / 1.12) {
      angle = 0;
      best = score * 1.12;
    } else if (score > best) {
      best = score;
      angle = n / 2;
    }
  }
  return angle;
}
export function prepare(
  source: HTMLCanvasElement,
  box: Box,
  rotation: number | null,
  corners: Point[],
  enhance: boolean,
) {
  const w = source.width,
    h = source.height,
    ctx = source.getContext("2d")!;
  const project = homography(
    corners.map((p) => ({
      x: (p.x - box.x) / box.w,
      y: (p.y - box.y) / box.h,
    })),
  );
  const pixels = ctx.getImageData(0, 0, w, h),
    data = pixels.data,
    gray = new Uint8Array(w * h);
  const blocks = Math.ceil(w / 64),
    light = new Uint8Array(blocks * Math.ceil(h / 64));
  const cell = (x: number, y: number) => (y >> 6) * blocks + (x >> 6);
  for (let i = 0; i < w * h; i++) {
    const a = data[4 * i + 3]! / 255;
    gray[i] =
      (data[4 * i]! * 0.299 +
        data[4 * i + 1]! * 0.587 +
        data[4 * i + 2]! * 0.114) *
        a +
      255 * (1 - a);
    const j = cell(i % w, Math.floor(i / w));
    light[j] = Math.max(light[j]!, gray[i]!);
  }
  // Local paper illumination and edge-preserving smoothing without binarization or erosion.
  for (let i = 0; i < w * h; i++) {
    let x = i % w,
      y = Math.floor(i / w);
    if (corners.length) {
      const p = project((x + 0.5) / w, (y + 0.5) / h);
      x = Math.min(w - 1, Math.floor(p.x * w));
      y = Math.min(h - 1, Math.floor(p.y * h));
    }
    const j = y * w + x,
      v = gray[j]!;
    let value = v;
    if (enhance) {
      const bg = Math.max(150, light[cell(x, y)]!);
      const near = (k: number) =>
        Math.abs((gray[k] ?? v) - v) < 14 ? (gray[k] ?? v) : v;
      const smooth =
        (v * 4 + near(j - 1) + near(j + 1) + near(j - w) + near(j + w)) / 8;
      value = ((smooth * 255) / bg - 128) * 1.15 + 128;
    }
    data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = value;
    data[4 * i + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  const turn = rotation ?? deskew(data, w, h),
    rad = (turn * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad);
  const image = document.createElement("canvas");
  const W = (image.width = Math.ceil(Math.abs(w * c) + Math.abs(h * s)) + 24),
    H = (image.height = Math.ceil(Math.abs(h * c) + Math.abs(w * s)) + 24);
  const out = image.getContext("2d")!;
  out.fillStyle = "white";
  out.fillRect(0, 0, W, H);
  out.translate(W / 2, H / 2);
  out.rotate(rad);
  out.drawImage(source, -w / 2, -h / 2);
  function map(x: number, y: number) {
    x -= W / 2;
    y -= H / 2;
    const p = project(
      clamp(0.5 + (x * c + y * s) / w),
      clamp(0.5 + (y * c - x * s) / h),
    );
    return { x: clamp(box.x + box.w * p.x), y: clamp(box.y + box.h * p.y) };
  }
  function locate({ x0, y0, x1, y1 }: Token) {
    const p = [map(x0, y0), map(x1, y0), map(x1, y1), map(x0, y1)];
    const xs = p.map((v) => v.x),
      ys = p.map((v) => v.y),
      x = Math.min(...xs),
      y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  return { image, locate, angle: -turn };
}
