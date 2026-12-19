import {
  apply,
  distance,
  type P,
  type Shape,
  type VectorPage,
} from "./model.ts";
type Path = Pick<Shape, "matrix" | "raw">;
export interface Part {
  points: P[];
  closed: boolean;
  curves: number;
  lines: number;
}
export function decode({ raw, matrix }: Path) {
  const path = new Path2D(),
    parts: Part[] = [];
  let i = 0,
    part: Part | undefined;
  const point = () => apply(matrix, raw[i++]!, raw[i++]!);
  while (i < raw.length) {
    const op = raw[i++];
    if (op === 0) {
      const p = point();
      path.moveTo(...p);
      part = { points: [p], closed: false, curves: 0, lines: 0 };
      parts.push(part);
    } else if (part) {
      const start = part.points.at(-1)!;
      if (op === 4) {
        path.closePath();
        part.closed = true;
        if (distance(start, part.points[0]!) > 0)
          part.points.push(part.points[0]!);
        continue;
      }
      if (part.closed) {
        part = { points: [start], closed: false, curves: 0, lines: 0 };
        parts.push(part);
      }
      if (op === 1) {
        const p = point();
        path.lineTo(...p);
        part.lines++;
        part.points.push(p);
      } else if (op === 2 || op === 3) {
        const a = point(),
          b = point(),
          end = op === 2 ? point() : b;
        if (op === 2) path.bezierCurveTo(...a, ...b, ...end);
        else path.quadraticCurveTo(...a, ...end);
        part.curves++;
        // Flatten only for numerical inspection. Keep the original Bézier for display.
        for (let k = 1; k <= 32; k++) {
          const t = k / 32,
            u = 1 - t;
          const axis = (j: 0 | 1) =>
            op === 2
              ? u ** 3 * start[j] +
                3 * u * u * t * a[j] +
                3 * u * t * t * b[j] +
                t ** 3 * end[j]
              : u * u * start[j] + 2 * u * t * a[j] + t * t * b[j];
          part.points.push([axis(0), axis(1)]);
        }
      } else throw Error("Path");
    } else throw Error("Path");
  }
  const points = parts.flatMap((p) => p.points);
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const p of points) {
    x = Math.min(x, p[0]);
    y = Math.min(y, p[1]);
    right = Math.max(right, p[0]);
    bottom = Math.max(bottom, p[1]);
  }
  return { path, parts, bounds: { x, y, right, bottom } };
}
export type Decoded = ReturnType<typeof decode>;
export function disjoint(a: Decoded["bounds"], b: Decoded["bounds"]) {
  return a.right < b.x || a.bottom < b.y || a.x > b.right || a.y > b.bottom;
}
export function inView(page: VectorPage, s: Shape, d: Decoded) {
  const b = d.bounds;
  if (
    s.masked ||
    b.x < 0 ||
    b.y < 0 ||
    b.right > page.width ||
    b.bottom > page.height
  )
    return false;
  // Only unambiguous rectangular clips can certify the entire geometry for measurement.
  return s.clips.every((i) => {
    const clip = decode(page.clips[i]!),
      r = clip.bounds,
      p = clip.parts[0]?.points;
    return (
      clip.parts.length === 1 &&
      p &&
      p.length === 5 &&
      new Set(p.slice(0, 4).map((v) => v.join())).size === 4 &&
      p.every(
        ([x, y], j) =>
          (x === r.x || x === r.right) &&
          (y === r.y || y === r.bottom) &&
          (!j || x === p[j - 1]![0] || y === p[j - 1]![1]),
      ) &&
      b.x >= r.x &&
      b.right <= r.right &&
      b.y >= r.y &&
      b.bottom <= r.bottom
    );
  });
}
