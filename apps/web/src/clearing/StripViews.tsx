import { useState } from "react";
import {
  type stripFootings,
  type trenchExcavation,
  type Footing,
  type Num,
} from "@bunyan/clearing";
import { Field, Table, tick } from "./controls.tsx";
import { show as f, type T } from "./state.ts";
type Data = ReturnType<typeof stripFootings>;
const width = (b: Num[]) => b[0]!.plus(b[1]!);
export function Stations({
  v,
  t,
  patch,
}: {
  v: Footing;
  t: T;
  patch: (p: Partial<Footing>) => void;
}) {
  const columns =
    t("منسوب الأرض", "Ground") +
    " · " +
    (v.byLevel ? t("منسوب القاع", "Bottom") : t("العمق", "Depth")) +
    (v.varyingWidth ? t(" · عرض الأساس", " · Width") : "");
  return (
    <>
      {tick(
        t("مسار مغلق دون تكرار أول نقطة", "Closed route, omit repeated start"),
        v.closed,
        (closed) => patch({ closed }),
      )}
      {tick(
        t("مقاطع متغيرة بالمحطات", "Variable station sections"),
        v.variable,
        (variable) => patch({ variable }),
      )}
      {v.variable && (
        <>
          {tick(
            t("عرض الأساس لكل محطة", "Width per station"),
            v.varyingWidth,
            (varyingWidth) => patch({ varyingWidth }),
          )}
          {tick(
            t("مقاطع وسطية بطريقة المنشور", "Prismoidal midsections"),
            v.midpoint,
            (midpoint) => patch({ midpoint }),
          )}
        </>
      )}
      <Field
        area
        label={
          t(
            "محطة في كل سطر بالمتر، افصل بمسافات",
            "One station per line, space-separated metres",
          ) +
          " · X Y " +
          (v.variable ? columns : "")
        }
        value={v.locations}
        change={(locations) => patch({ locations })}
      />
      {v.variable && v.midpoint && (
        <Field
          area
          label={
            t("سطر لكل منتصف وصلة", "One line per midpoint") + " · " + columns
          }
          value={v.midpoints}
          change={(midpoints) => patch({ midpoints })}
        />
      )}
    </>
  );
}
export function StripViews({
  data,
  pipelines,
  t,
  mapped,
}: {
  data: Data;
  pipelines: ReturnType<typeof trenchExcavation>["routes"];
  t: T;
  mapped: boolean;
}) {
  const [index, select] = useState(0),
    [position, setPosition] = useState("a");
  const legs = data.legs,
    leg = legs[index] ?? legs[0]!;
  const station =
    position === "b" ? leg.b : position === "mid" && leg.mid ? leg.mid : leg.a;
  const { m } = station;
  const route = pipelines.find((r) => r.id === leg.f.id);
  const points = (mapped ? legs : [leg]).map((l) => {
    const sequence = l.mid ? [l.a, l.mid, l.b] : [l.a, l.b];
    const edge = (side: number) =>
      sequence.map((p) => {
        const offset = p.m.top[side]!.toNumber() * (side ? -1 : 1);
        return [
          p.x.toNumber() + offset * l.nx,
          p.y.toNumber() + offset * l.ny,
        ] as const;
      });
    return { id: l.id, ring: [...edge(0), ...edge(1).reverse()] };
  });
  const xs = points.flatMap((p) => p.ring.map((q) => q[0])),
    ys = points.flatMap((p) => p.ring.map((q) => q[1]));
  const minX = Math.min(...xs),
    minY = Math.min(...ys);
  const scale = Math.min(
    300 / (Math.max(...xs) - minX),
    180 / (Math.max(...ys) - minY),
  );
  const k = Math.min(300 / width(m.top).toNumber(), 160 / m.h.toNumber()),
    cx = 10 + k * m.top[0]!.toNumber();
  const edge = (i: number) =>
    m.segments.flatMap((s) => [
      [
        cx + (i ? 1 : -1) * k * s.base[i]!.toNumber(),
        185 - k * s.low.toNumber(),
      ],
      [
        cx + (i ? 1 : -1) * k * s.top[i]!.toNumber(),
        185 - k * s.high.toNumber(),
      ],
    ]);
  return (
    <>
      <div className="scFields">
        <Field
          label={t("الوصلة", "Segment")}
          options={Object.fromEntries(legs.map((l, i) => [i, l.id]))}
          value={String(index)}
          change={(v) => {
            select(Number(v));
            setPosition("a");
          }}
        />
        <Field
          label={t("المقطع العرضي", "Cross section")}
          options={{
            a: t("البداية", "Start"),
            ...(leg.mid ? { mid: t("الوسط", "Midpoint") } : {}),
            b: t("النهاية", "End"),
          }}
          value={position}
          change={setPosition}
        />
      </div>
      <div className="scFields" dir="ltr">
        <svg
          viewBox="0 0 320 225"
          role="img"
          aria-label={t("مسقط حدود الحفر العلوية", "Excavation top plan")}
        >
          {points.map((p) => (
            <polygon
              key={p.id}
              points={p.ring
                .map(([x, y]) => [
                  10 + (x - minX) * scale,
                  190 - (y - minY) * scale,
                ])
                .join(" ")}
              fill={p.id === leg.id ? "var(--accent)" : "var(--soft)"}
              fillOpacity=".55"
              stroke="currentColor"
            />
          ))}
          <text x="160" y="216" textAnchor="middle" fill="currentColor">
            L = {f(leg.length)} m
          </text>
        </svg>
        <svg
          viewBox="0 0 320 225"
          role="img"
          aria-label={t("المقطع العرضي", "Cross section")}
        >
          <polygon
            points={[...edge(0), ...edge(1).reverse()].join(" ")}
            stroke="currentColor"
            fill="var(--soft)"
          />
          {m.detail.map((d, i) => (
            <line
              key={i}
              x1={cx - k * d.base[0]!.toNumber()}
              x2={cx + k * d.base[1]!.toNumber()}
              y1={185 - k * d.low.toNumber()}
              y2={185 - k * d.low.toNumber()}
              stroke="currentColor"
            />
          ))}
          {route &&
            route.pipes.map((p, i) => {
              const prior = route.pipes
                .slice(0, i)
                .reduce((s, q) => s + q.d.toNumber() + q.gap.toNumber(), 0);
              const radius = (k * p.d.toNumber()) / 2;
              const center =
                cx +
                k * (prior + p.gap.toNumber() - route.span.toNumber() / 2) +
                radius;
              const elevation = 185 - radius - k * route.bedding.toNumber();
              return (
                <g key={i} stroke="var(--accent)" fill="var(--surface)">
                  <circle cx={center} cy={elevation} r={radius} />
                  <circle
                    cx={center}
                    cy={elevation}
                    r={Math.max(0, radius - k * p.wall.toNumber())}
                  />
                </g>
              );
            })}
          {m.wet?.gt(0) && (
            <path
              d={"M10 " + (185 - k * m.wet.toNumber()) + "h300"}
              stroke="var(--accent)"
              strokeDasharray="6 3"
            />
          )}
          <text x="160" y="16" textAnchor="middle" fill="currentColor">
            T = {f(width(m.top))} m
          </text>
          <text x="160" y="212" textAnchor="middle" fill="currentColor">
            B = {f(width(m.base))} m · H = {f(m.h)} m
          </text>
        </svg>
      </div>
      <p className="scMath">
        H = {m.f.byLevel ? f(m.ground) + " − (" + f(m.bottom) + ")" : m.f.depth}{" "}
        − {f(m.stripped)} = {f(m.h)} m<br />B = {f(width(m.core))} +{" "}
        {leg.f.work[0]} + {leg.f.work[1]} = {f(width(m.base))} m<br />A ={" "}
        {m.segments
          .map(
            (s) =>
              "(" +
              f(width(s.base)) +
              " + " +
              f(width(s.top)) +
              ") × " +
              f(s.high.minus(s.low)) +
              " / 2",
          )
          .join(" + ")}{" "}
        = {f(m.volume)} m²
      </p>
      <Table
        heads={[
          "ID",
          t("التنفيذ", "Method"),
          "L m",
          "A₁ m²",
          "Am m²",
          "A₂ m²",
          "V m³",
        ]}
        rows={legs.map((l) => [
          l.id,
          l.f.method === "machine"
            ? t("ميكانيكي", "Machine")
            : t("يدوي", "Manual"),
          f(l.length),
          f(l.a.area),
          f(l.mid?.area),
          f(l.b.area),
          f(l.estimate),
        ])}
      />
      <Table
        heads={[
          "ID",
          "X",
          "Y",
          "Z ground",
          "Z bottom",
          "H",
          "B",
          "T",
          t("ارتفاع الماء", "Wet depth"),
        ]}
        rows={legs.flatMap((l) =>
          (l.mid ? [l.a, l.mid, l.b] : [l.a, l.b]).map((p) => [
            l.id,
            mapped ? f(p.x) : "—",
            mapped ? f(p.y) : "—",
            p.m.f.ground ? f(p.m.ground) : "—",
            p.m.f.ground ? f(p.m.bottom) : "—",
            f(p.m.h),
            f(width(p.m.base)),
            f(width(p.m.top)),
            f(p.m.wet),
          ]),
        )}
      />
      {legs.map((l) => (
        <p className="scMath" key={l.id}>
          {l.id} · V = {l.formula} m³
        </p>
      ))}
      {data.union && (
        <p>
          {t(
            "عند التداخل يعتمد الصافي على المجسمات المستقيمة بين المقاطع المتاحة. قد يختلف إجمالي المجسمات عن تقدير متوسط المساحات أو المنشور.",
            "Overlaps use linear solids between supplied sections. Their gross volume can differ from end-area or prismoidal estimates.",
          )}
        </p>
      )}
      <p className="scMath">
        A sides · {leg.id} = {f(leg.length)} × {f(leg.side.div(leg.length))} ={" "}
        {f(leg.side)} m²
      </p>
      <p className="scMath">
        V net = {f(data.raw)} − {f(data.shared)} − {f(data.isolatedCut)} ={" "}
        {f(data.bank)} m³
        <br />A = {f(data.sides)} + {f(data.ends)} ={" "}
        {f(data.sides.plus(data.ends))} m²
      </p>
    </>
  );
}
