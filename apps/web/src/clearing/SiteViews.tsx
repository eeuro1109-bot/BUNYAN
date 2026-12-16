import { useId, useState } from "react";
import type { SiteSurvey, siteBalance } from "@bunyan/clearing";
import { DepthMap } from "./DepthMap.tsx";
import { RaftViews } from "./Raft.tsx";
import { Table } from "./controls.tsx";
import { show as f, type T } from "./state.ts";

type Terrain = NonNullable<SiteSurvey["results"][number]["map"]>;
function Contours({ map, t }: { map: Terrain; t: T }) {
  const id = useId(),
    [index, choose] = useState(0),
    [existing, toggle] = useState(true),
    [steps, set] = useState(10);
  const field = existing ? "existing" : "design";
  const pts = map.plan.flat(2),
    xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.max(...ys),
    scale = Math.max((Math.max(...xs) - x) / 560, (y - Math.min(...ys)) / 320);
  const screen = (u: number, v: number) => [
    (u - x) / scale + 20,
    (y - v) / scale + 20,
  ];
  const levels = map.points.map((p) => +p[field]),
    lo = Math.min(...levels),
    hi = Math.max(...levels);
  const target = map.points[index] ?? map.points[0]!;
  const paths: string[] = [];
  if (hi > lo)
    for (let i = 1; i < steps; i++) {
      const level = lo + ((hi - lo) * i) / steps;
      const parts: string[] = [];
      for (const tri of map.triangles) {
        const hits = tri.flatMap((a, j) => {
          const b = tri[(j + 1) % 3]!,
            u = +a[field],
            v = +b[field];
          if (u > level === v > level) return [];
          const k = (level - u) / (v - u);
          return [screen(+a.x + k * (+b.x - +a.x), +a.y + k * (+b.y - +a.y))];
        });
        if (hits.length === 2) parts.push("M" + hits.join("L"));
      }
      paths.push(parts.join(""));
    }
  return (
    <>
      <h3>{t("خطوط الكنتور والنقاط", "Contours and points")}</h3>
      <div className="scFlex">
        <button aria-pressed={existing} onClick={() => toggle(!existing)}>
          {existing
            ? t("السطح الطبيعي", "Existing surface")
            : t("السطح التصميمي", "Design surface")}
        </button>
        <label>
          {t("الفاصل الرأسي", "Interval")} {((hi - lo) / steps).toFixed(4)} m
          <input
            type="range"
            min="2"
            max="32"
            value={steps}
            onChange={(e) => set(+e.target.value)}
          />
        </label>
      </div>
      <svg
        viewBox="0 0 600 360"
        width="100%"
        role="img"
        aria-label={t("خريطة المناسيب", "Elevation map")}
      >
        <defs>
          <clipPath id={id}>
            {map.plan.map((poly, i) => (
              <path
                key={i}
                clipRule="evenodd"
                d={poly
                  .map((r) => "M" + r.map((p) => screen(...p)).join("L") + "Z")
                  .join("")}
              />
            ))}
          </clipPath>
        </defs>
        <g clipPath={"url(#" + id + ")"}>
          {paths.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={i % 5 === 4 ? 2 : 1}
            >
              <title>{(lo + ((hi - lo) * (i + 1)) / steps).toFixed(4)} m</title>
            </path>
          ))}
          {map.breaks.map((r, i) => (
            <polyline
              key={i}
              points={r.map((p) => screen(...p)).join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeDasharray="5 3"
            />
          ))}
        </g>
        {map.plan.flat().map((r, i) => (
          <polygon
            key={i}
            points={r.map((p) => screen(...p)).join(" ")}
            stroke="currentColor"
            fill="none"
          />
        ))}
        {map.points.map((p, i) => {
          const [a, b] = screen(+p.x, +p.y);
          return (
            <g key={p.id} onClick={() => choose(i)}>
              <circle
                cx={a}
                cy={b}
                r={p === target ? 6 : 3}
                fill="currentColor"
              >
                <title>
                  {p.id} · {f(p[field])} m
                </title>
              </circle>
              {map.points.length <= 18 && (
                <text
                  x={a}
                  y={b! - 8}
                  fontSize={11}
                  textAnchor="middle"
                  fill="currentColor"
                >
                  {f(p[field])}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <label>
        {t("النقطة", "Point")} {target.id}
        <input
          type="range"
          min={0}
          max={map.points.length - 1}
          value={Math.min(index, map.points.length - 1)}
          onChange={(e) => choose(+e.target.value)}
        />
      </label>
      <p className="scMath">
        X {f(target.x)} · Y {f(target.y)} · ΔH = {f(target.existing)} −{" "}
        {f(target.design)} = {f(target.existing.minus(target.design))} m
      </p>
      <details>
        <summary>
          {t(
            "المناسيب والميول من النقطة الأولى",
            "Levels and slopes from first point",
          )}
        </summary>
        <Table
          heads={["ID", "X", "Y", "Existing", "Design", "ΔH"]}
          rows={map.points.map((p) => [
            p.id,
            f(p.x),
            f(p.y),
            f(p.existing),
            f(p.design),
            f(p.existing.minus(p.design)),
          ])}
        />
        {map.slopes.map((r) => (
          <p key={r.id} className="scMath">
            {r.id} · i = {f(r.rise)} / {f(r.distance)} × 100 = {f(r.slope)}%
          </p>
        ))}
      </details>
      <DepthMap data={map.data} t={t} />
      <RaftViews data={map.data} t={t} />
    </>
  );
}
export function SiteViews({ g, t }: { g: SiteSurvey; t: T }) {
  const [index, set] = useState(0);
  const r = g.results[index] ?? g.results[0]!;
  return (
    <>
      <label>
        {t("عرض المنطقة", "View zone")}
        <select value={r.id} onChange={(e) => set(e.target.selectedIndex)}>
          {g.results.map((v) => (
            <option key={v.id}>{v.id}</option>
          ))}
        </select>
      </label>
      {r.map && <Contours key={r.id} map={r.map} t={t} />}
      {r.sections && (
        <Table
          heads={[
            "Station m",
            t("الردم م²", "Fill m²"),
            ...r.sections[0]!.cut.map((_, i) => "A" + (i + 1) + " m²"),
          ]}
          rows={r.sections.map((s) => [s.x, s.fill, ...s.cut].map(f))}
        />
      )}
      <details>
        <summary>{t("التعويض الرقمي", "Numerical substitutions")}</summary>
        {r.trace.map((s, i) => (
          <p key={i} className="scMath">
            {s}
          </p>
        ))}
      </details>
    </>
  );
}
export function MassDiagram({
  group,
  t,
}: {
  group: ReturnType<typeof siteBalance>[number];
  t: T;
}) {
  const [index, set] = useState(0),
    flow = group.flow;
  const xs = flow.map((r) => +r.station),
    vs = flow.map((r) => +r.balance);
  const x0 = xs[0]!,
    span = xs.at(-1)! - x0,
    hi = Math.max(...vs, 0),
    lo = Math.min(...vs, 0);
  const y = (v: number) => 15 + (160 * (hi - v)) / (hi - lo || 1);
  const x = (i: number) => (span ? 30 + ((xs[i]! - x0) / span) * 540 : 300);
  const i = Math.min(index, flow.length - 1),
    r = flow[i]!;
  return (
    <fieldset>
      <legend>
        {group.m.code} ·{" "}
        {t("منحنى الكتل الجافة التراكمي", "Dry mass haul diagram")}
      </legend>
      <svg
        viewBox="0 0 600 205"
        role="img"
        width="100%"
        aria-label={t("الرصيد حسب المحطة", "Balance by station")}
      >
        <line
          x1={15}
          x2={585}
          y1={y(0)}
          y2={y(0)}
          stroke="currentColor"
          strokeDasharray="5 4"
        />
        <polyline
          points={vs.map((v, j) => [x(j), y(v)]).join(" ")}
          stroke="var(--accent)"
          strokeWidth={3}
          fill="none"
        />
        {vs.map((v, j) => (
          <circle
            key={j}
            cx={x(j)}
            cy={y(v)}
            r={i === j ? 6 : 3}
            fill="currentColor"
            onClick={() => set(j)}
          >
            <title>
              {xs[j]} m · {f(flow[j]!.balance)} kg
            </title>
          </circle>
        ))}
        <text x={30} y={199} fontSize={12} fill="currentColor">
          {x0} m
        </text>
        <text
          x={570}
          textAnchor="end"
          y={199}
          fontSize={12}
          fill="currentColor"
        >
          {xs.at(-1)} m
        </text>
      </svg>
      <label>
        {r.id} · {f(r.station)} m
        <input
          type="range"
          min={0}
          max={flow.length - 1}
          value={i}
          onChange={(e) => set(+e.target.value)}
        />
      </label>
      <p className="scMath">
        B = {i ? f(flow[i - 1]!.balance) : "0"} + {f(r.available)} −{" "}
        {f(r.required)} = {f(r.balance)} kg
      </p>
      <Table
        heads={[
          "ID",
          "m",
          t("متاح كغ", "Available kg"),
          t("مطلوب كغ", "Required kg"),
          t("رصيد كغ", "Balance kg"),
        ]}
        rows={flow.map((v) => [
          v.id,
          f(v.station),
          f(v.available),
          f(v.required),
          f(v.balance),
        ])}
      />
      {group.trace.map((s) => (
        <p key={s} className="scMath">
          {s}
        </p>
      ))}
    </fieldset>
  );
}
