import { useState } from "react";
import type { Footing, RockResult, equipment } from "@bunyan/clearing";
import { Field, Table } from "./controls.tsx";
import { show as f, type T } from "./state.ts";

type Layer = Footing["layers"][number];
export function RockFields({
  r,
  patch,
  t,
  spatial,
  index,
}: {
  r: Layer;
  patch: (p: Partial<Layer>) => void;
  t: T;
  spatial: boolean;
  index: number;
}) {
  const g = r.geology!;
  const field = (
    k: keyof typeof g,
    label: string,
    options?: Record<string, string>,
  ) => (
    <Field
      key={k}
      label={label}
      options={options}
      area={k === "mesh"}
      value={g[k]}
      change={(value) => patch({ geology: { ...g, [k]: value } })}
    />
  );
  return (
    <>
      <strong>R{index + 1}</strong>
      {spatial && (
        <>
          {field("surface", t("حدود الطبقة", "Layer limits"), {
            levels: t("منسوبان", "Two elevations"),
            depth: t("سماكة ثابتة", "Uniform thickness"),
            grid: t("شبكة مستطيلة", "Rectangular grid"),
            tin: "TIN",
          })}
          {g.surface === "grid" || g.surface === "tin" ? (
            field(
              "mesh",
              t(
                "خلية لكل سطر، رؤوس X Y سطح الصخر قاع الصخر بالمتر، الفاصل ;",
                "One cell per line, X Y rockTop rockBase (m) separated by ;",
              ),
            )
          ) : (
            <>
              {field("top", t("سطح الصخر م", "Rock top m"))}
              {g.surface === "depth" ? (
                <Field
                  label={t("السماكة م", "Thickness m")}
                  value={r.thickness}
                  change={(thickness) => patch({ thickness })}
                />
              ) : (
                field("bottom", t("قاع الصخر م", "Rock base m"))
              )}
            </>
          )}
        </>
      )}
      {field("weather", t("درجة التجوية", "Weathering"))}
      {field("fractures", t("التشقق", "Fracturing"))}
      {field("classification", t("التصنيف الجيوتقني", "Geotechnical class"))}
      {field("rqd", "RQD %")}
      {field("ucs", "UCS (MPa)")}
      {field("rmr", "RMR")}
      {field("method", t("طريقة الحفر", "Excavation method"), {
        "": "—",
        mechanical: t("ميكانيكي", "Mechanical"),
        hydraulic: t("تكسير هيدروليكي", "Hydraulic breaking"),
        special: t("متخصصة معتمدة", "Approved specialist"),
      })}
      {g.method === "special" &&
        field("approval", t("سند اعتماد الطريقة", "Method approval"))}
    </>
  );
}
type Machine = ReturnType<typeof equipment>;
export function MachineFields({
  e,
  t,
  edit,
}: {
  e: Machine;
  t: T;
  edit: (e: Machine) => void;
}) {
  const labels = {
    rate: t("الإنتاجية الاسمية م³/ساعة", "Rated m³/h"),
    efficiency: "η (0 < η ≤ 1)",
    shift: t("ساعات العمل يومياً", "Hours/day"),
    source: t("مصدر الإنتاجية", "Productivity source"),
  };
  return (
    <div className="scFields">
      <Field
        label={t("الحالة الحجمية للإنتاجية", "Production volume basis")}
        value={e.basis}
        options={{ bank: t("طبيعي", "Bank"), loose: t("مفكك", "Loose") }}
        change={(basis) => edit({ ...e, basis })}
      />
      {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
        <Field
          key={k}
          label={labels[k]}
          value={e[k]}
          change={(value) => edit({ ...e, [k]: value })}
        />
      ))}
    </div>
  );
}
type Cells = RockResult["cells"];
function slice(cell: Cells[number], y: number) {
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
export function RockView({
  geo,
  design,
  t,
}: {
  geo: RockResult;
  design: Cells;
  t: T;
}) {
  const [at, set] = useState(50);
  let x = Infinity,
    y = Infinity,
    z = Infinity,
    u = -Infinity,
    v = -Infinity,
    w = -Infinity;
  for (const c of [...design, ...geo.bands.flatMap((b) => b.actual)])
    for (const face of c)
      for (const [a, b, d] of face.points) {
        x = Math.min(x, a);
        y = Math.min(y, b);
        z = Math.min(z, d);
        u = Math.max(u, a);
        v = Math.max(v, b);
        w = Math.max(w, d);
      }
  const plane = y + ((v - y) * at) / 100;
  const color = (i: number) => "hsl(" + ((28 + i * 137) % 360) + " 53% 52%)";
  return (
    <>
      <h3>
        {t(
          "مقطع جيولوجي · التصميم بخط متصل والصخر المنفذ بمتقطع",
          "Geologic section · solid design, dashed as-built rock",
        )}
      </h3>
      {Number.isFinite(plane) && (
        <>
          <label dir="ltr">
            Y = {plane.toFixed(3)} m · Z [{z.toFixed(3)}, {w.toFixed(3)}] m
            <input
              type="range"
              min={0}
              max={100}
              step={0.1}
              value={at}
              onChange={(e) => set(+e.target.value)}
            />
          </label>
          <svg
            width="100%"
            height="220"
            viewBox={[x, -w, u - x, w - z].join(" ")}
            role="img"
            aria-label={t("مقطع الطبقات", "Rock section")}
          >
            {design.map((c, i) => (
              <polygon
                key={i}
                points={slice(c, plane)}
                fill="currentColor"
                fillOpacity=".1"
                stroke="currentColor"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {geo.bands.map((b, i) => (
              <g key={b.key} fill={color(i)}>
                {b.cells.map((c, k) => (
                  <polygon key={k} points={slice(c, plane)}>
                    <title>
                      {b.key} {b.r.name}
                    </title>
                  </polygon>
                ))}
              </g>
            ))}
            {geo.bands
              .flatMap((b) => b.actual)
              .map((c, i) => (
                <polygon
                  key={i}
                  points={slice(c, plane)}
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray="5 3"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
          </svg>
        </>
      )}
      <p>
        {geo.bands.map((b, i) => (
          <span key={i}>
            <span style={{ color: color(i) }}>■</span> {b.key} {b.r.name}{" "}
          </span>
        ))}
      </p>
      <Table
        heads={[
          "ID",
          t("الصخر", "Rock"),
          t("سطح م", "Top m"),
          t("قاع / سماكة م", "Base / depth m"),
          t("التصميم م³", "Design m³"),
          t("المنفذ م³", "Measured m³"),
        ]}
        rows={geo.bands.map((b) => {
          const g = b.r.geology!,
            mesh = ["grid", "tin"].includes(g.surface);
          return [
            b.key,
            b.r.name,
            mesh ? g.surface : g.top,
            mesh
              ? "—"
              : g.surface === "depth"
                ? "t = " + b.r.thickness
                : g.bottom,
            f(b.bank),
            f(b.measured),
          ];
        })}
      />
      {geo.trace.map((line, i) => (
        <p key={i} className="scMath">
          {line}
        </p>
      ))}
    </>
  );
}
