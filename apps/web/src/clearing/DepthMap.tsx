import { useMemo, useState } from "react";
import type { raftExcavation } from "@bunyan/clearing";
import type { T } from "./state.ts";
type Data = ReturnType<typeof raftExcavation>;
// A display-only raster. The takeoff uses the clipped polyhedra directly.
function raster(data: Data) {
  const rings = data.zones.map((z) => z.top);
  const xs = rings.flat().map((p) => p[0]),
    ys = rings.flat().map((p) => p[1]);
  const x0 = Math.min(...xs),
    y1 = Math.max(...ys);
  const step = Math.max(
    (Math.max(...xs) - x0) / 100,
    (y1 - Math.min(...ys)) / 58,
  );
  const pixels = new Float64Array(5800);
  for (const [index, cells] of [data.netCells, data.fillCells].entries())
    for (const cell of cells) {
      const points = cell.flatMap((face) => face.points);
      const xx = points.map((p) => (p[0] - x0) / step),
        yy = points.map((p) => (y1 - p[1]) / step);
      const i0 = Math.max(0, Math.floor(Math.min(...xx))),
        j0 = Math.max(0, Math.floor(Math.min(...yy)));
      const i1 = Math.min(100, Math.ceil(Math.max(...xx))),
        j1 = Math.min(58, Math.ceil(Math.max(...yy)));
      for (let j = j0; j < j1; j++)
        for (let i = i0; i < i1; i++) {
          const x = x0 + (i + 0.5) * step,
            y = y1 - (j + 0.5) * step;
          let lo = -Infinity,
            hi = Infinity;
          for (const {
            points,
            normal: [a, b, c],
          } of cell) {
            const [u, v, w] = points[0]!,
              d = a * (x - u) + b * (y - v);
            if (Math.abs(c) < 1e-12) {
              if (
                d > 1e-9 ||
                (Math.abs(d) < 1e-9 && (a > 0 || (a === 0 && b > 0)))
              ) {
                hi = -Infinity;
                break;
              }
            } else if (c > 0) hi = Math.min(hi, w - d / c);
            else lo = Math.max(lo, w - d / c);
          }
          if (hi > lo && Number.isFinite(hi - lo))
            pixels[j * 100 + i]! += (index ? -1 : 1) * (hi - lo);
        }
    }
  const max = Math.max(...pixels.map(Math.abs), 1e-10);
  return { x0, y1, step, pixels, max, rings };
}
export function DepthMap({ data, t }: { data: Data; t: T }) {
  const m = useMemo(() => raster(data), [data]);
  const [point, set] = useState(0);
  const name = (v: number) =>
    v > 0
      ? t("حفر", "Cut")
      : v < 0
        ? t("ردم", "Fill")
        : t("خارج الكمية", "No volume");
  const shapes = useMemo(() => {
    const paths = new Map<number, string>();
    m.pixels.forEach((d, i) => {
      if (!d) return;
      const band = Math.sign(d) * Math.ceil((8 * Math.abs(d)) / m.max);
      paths.set(
        band,
        (paths.get(band) ?? "") +
          "M" +
          (i % 100) +
          " " +
          Math.floor(i / 100) +
          "h1v1h-1Z",
      );
    });
    return [...paths].map(([band, path]) => (
      <path
        key={band}
        d={path}
        fill={band > 0 ? "var(--accent)" : "var(--warning)"}
        opacity={0.22 + 0.09 * Math.abs(band)}
      />
    ));
  }, [m]);
  const d = m.pixels[point]!;
  return (
    <>
      <h3>{t("خريطة الأعماق الصافية", "Net depth map")}</h3>
      <p>
        {t(
          "الفيروزي للحفر والبرتقالي للردم. تزداد شدة اللون مع العمق. حرّك المؤشر أو استخدم الأسهم لقراءة عينة تقريبية بالمتر.",
          "Teal indicates cut and orange fill. Darker values indicate greater depth. Hover or use arrow keys for approximate samples in metres.",
        )}
      </p>
      <svg
        viewBox="0 0 100 58"
        tabIndex={0}
        role="img"
        aria-label={t("خريطة الحفر والردم", "Cut and fill map")}
        onPointerMove={(e) => {
          const pt = e.currentTarget.createSVGPoint();
          pt.x = e.clientX;
          pt.y = e.clientY;
          const p = pt.matrixTransform(
            e.currentTarget.getScreenCTM()!.inverse(),
          );
          if (p.x >= 0 && p.x < 100 && p.y >= 0 && p.y < 58)
            set(Math.floor(p.y) * 100 + Math.floor(p.x));
        }}
        onKeyDown={(e) => {
          const delta = (
            {
              ArrowRight: 1,
              ArrowLeft: -1,
              ArrowDown: 100,
              ArrowUp: -100,
            } as Record<string, number>
          )[e.key];
          if (delta) {
            e.preventDefault();
            set(Math.min(5799, Math.max(0, point + delta)));
          }
        }}
      >
        {shapes}
        {m.rings.map((ring, i) => (
          <polygon
            key={i}
            fill="none"
            stroke="currentColor"
            strokeWidth=".2"
            points={ring
              .map(([x, y]) => [(x - m.x0) / m.step, (m.y1 - y) / m.step])
              .join(" ")}
          />
        ))}
        <circle
          cx={(point % 100) + 0.5}
          cy={Math.floor(point / 100) + 0.5}
          r=".8"
          fill="none"
          stroke="currentColor"
          strokeWidth=".3"
        />
      </svg>
      <output>
        {name(d)} ·{" "}
        <bdi>
          {Math.abs(d).toFixed(3)} m · X{" "}
          {(m.x0 + ((point % 100) + 0.5) * m.step).toFixed(3)} · Y{" "}
          {(m.y1 - (Math.floor(point / 100) + 0.5) * m.step).toFixed(3)}
        </bdi>
      </output>
    </>
  );
}
