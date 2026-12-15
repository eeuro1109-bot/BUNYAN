import type { RockResult } from "@bunyan/clearing";
type Cells = RockResult["cells"];
export function slice(cell: Cells[number], y: number) {
  const points = new Map<string, [number, number]>();
  for (const { points: p } of cell)
    p.forEach(([x, a, z], i) => {
      const [u, b, w] = p[(i + 1) % p.length]!;
      if (a === b || y < Math.min(a, b) || y > Math.max(a, b)) return;
      const k = (y - a) / (b - a),
        v: [number, number] = [x + (u - x) * k, -z - (w - z) * k];
      points.set(v.join(), v);
    });
  const list = [...points.values()];
  const [cx, cy] = list.reduce(
    ([x, y], [a, b]) => [x + a / list.length, y + b / list.length],
    [0, 0],
  );
  return list
    .sort(
      ([x, y], [u, v]) =>
        Math.atan2(y - cy!, x - cx!) - Math.atan2(v - cy!, u - cx!),
    )
    .map((p) => p.join())
    .join(" ");
}
