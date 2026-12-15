import { area, expressions, type Row } from "@bunyan/clearing";
import { type T, attempt, set, show, useSheet } from "./state.ts";
import { fields, Field, Rows, Table, tick, type Patch } from "./controls.tsx";
function Drawing({ r }: { r: Row }) {
  const a = Number(r.a) || 1,
    b = Number(r.b) || 1,
    c = Number(r.c) || 1;
  const w = Math.max(0.25, Math.min(1, a / b)) * 140,
    h = Math.max(0.25, Math.min(1, b / a)) * 90;
  const pts = r.points
    .trim()
    .split(/;|\n/)
    .map((l) =>
      l
        .trim()
        .split(/[,،\s]+/)
        .map(Number),
    )
    .filter((p) => p.length === 2 && p.every(Number.isFinite))
    .slice(0, 500);
  const axes = [0, 1].map((i) => pts.map((p) => p[i]!));
  function scale(n: number, i: number) {
    const v = axes[i]!;
    return (n - Math.min(...v)) / (Math.max(...v) - Math.min(...v) || 1);
  }
  const vertices = pts.map((p) => [
    25 + 145 * scale(p[0]!, 0),
    r.shape === "stations"
      ? 65 - (42 * p[1]!) / Math.max(1, ...axes[1]!)
      : 110 - 90 * scale(p[1]!, 1),
  ]);
  if (r.shape === "stations")
    vertices.push(...[...vertices].reverse().map(([x, y]) => [x!, 130 - y!]));
  const top = Math.max(10, Math.min(130, (140 * b) / a));
  const shapes: Record<string, React.ReactNode> = {
    polygon: <polygon points={vertices.join(" ")} />,
    stations: <polygon points={vertices.join(" ")} />,
    triangle: <path d="M30 110V20L170 110Z" />,
    heron: <path d="M25 110L90 20L175 110Z" />,
    trapezoid: <path d={`M30 110 L${100 - top / 2} 20 h${top} L170 110Z`} />,
    circle: <circle cx="100" cy="65" r="45" />,
    ellipse: <ellipse cx="100" cy="65" rx={w / 2} ry={h / 2} />,
    square: <rect x="55" y="20" width="90" height="90" />,
  };
  return (
    <svg className="scDrawing" viewBox="0 0 200 155" aria-hidden="true">
      <g fill="var(--soft)" stroke="currentColor" strokeWidth="2">
        {shapes[r.shape] ?? (
          <rect x={100 - w / 2} y={65 - h / 2} width={w} height={h} />
        )}
        {["circle", "ellipse"].includes(r.shape) && (
          <path d={`M100 65h${r.shape === "circle" ? 45 : w / 2}`} />
        )}
      </g>
      <text
        x="100"
        y="146"
        fill="currentColor"
        textAnchor="middle"
        fontSize="11"
        direction="ltr"
      >
        {[r.a, r.b, r.c].filter(Boolean).join(" · ")}
      </text>
    </svg>
  );
}
export function Zone({ r, t, update }: { r: Row; t: T; update: Patch }) {
  const field = fields(r, update);
  const shapes = {
    direct: t("مساحة مباشرة", "Direct area"),
    field: t("قياس ميداني", "Field area"),
    rectangle: t("مستطيل", "Rectangle"),
    square: t("مربع", "Square"),
    triangle: t("مثلث · قاعدة وارتفاع", "Triangle · base and height"),
    heron: t("مثلث · الأضلاع", "Triangle · sides"),
    trapezoid: t("شبه منحرف", "Trapezoid"),
    circle: t("دائرة", "Circle"),
    ellipse: t("قطع ناقص", "Ellipse"),
    polygon: t("مضلع بالإحداثيات", "Survey polygon"),
    road: t("مسار ثابت العرض", "Fixed width"),
    stations: t("محطات متغيرة العرض", "Variable widths"),
  };
  const labels: Record<string, string[]> = {
    direct: ["A (m²)"],
    field: ["A (m²)"],
    rectangle: ["L (m)", "W (m)"],
    road: ["L (m)", "W (m)"],
    square: ["a (m)"],
    triangle: ["b (m)", "h (m)"],
    heron: ["a (m)", "b (m)", "c (m)"],
    trapezoid: ["a (m)", "b (m)", "h (m)"],
    circle: ["r (m)"],
    ellipse: [
      t("نصف المحور a", "Semi-axis a") + " (m)",
      t("نصف المحور b", "Semi-axis b") + " (m)",
    ],
  };
  const result = attempt(() => area(r), t).value;
  return (
    <>
      {r.reason &&
        field("reason", t("الاستقطاع", "Exclusion"), {
          building: t("مبنى محفوظ", "Retained building"),
          road: t("طرق وأرصفة", "Roads & paving"),
          green: t("خضرة محمية", "Protected planting"),
          utility: t("خدمات", "Utilities"),
          contract: t("خارج العقد", "Outside scope"),
          other: t("مخصص", "Other"),
        })}
      <Field
        label={t("طريقة القياس", "Method")}
        options={shapes}
        value={r.shape}
        change={(shape) =>
          update({ shape, a: "", b: "", c: "", points: "", confirmed: false })
        }
      />
      {field("note", t("اسم المنطقة / مصدر القياس", "Zone / survey source"))}
      {labels[r.shape]?.map((s, i) => field((["a", "b", "c"] as const)[i]!, s))}
      {["polygon", "stations"].includes(r.shape) && (
        <Field
          area
          label={
            r.shape === "polygon"
              ? t("شرق، شمال بالمتر لكل سطر", "E, N in metres per line")
              : t(
                  "المحطة، العرض بالمتر لكل سطر",
                  "Chainage, width in metres per line",
                )
          }
          hint={r.shape === "polygon" ? "0,0\n20,0\n20,10\n0,10" : "0,5\n100,6"}
          value={r.points}
          change={(points) => update({ points, confirmed: false })}
        />
      )}
      {r.shape === "polygon" &&
        tick(
          t(
            "إحداثيات مستوية مترية بنفس النظام ومرتبة حول المحيط، وليست درجات جغرافية",
            "Ordered boundary in one projected metric CRS, not latitude/longitude",
          ),
          r.confirmed,
          (v) => update({ confirmed: v }),
        )}
      {["road", "stations"].includes(r.shape) && (
        <p>
          {t(
            "للمسارات البسيطة فقط. استخدم مضلع الحدود عند تعقّد المسار.",
            "Use a boundary polygon for complex routes.",
          )}
        </p>
      )}
      {!["direct", "field"].includes(r.shape) && <Drawing r={r} />}
      <p className="scMath">
        {expressions[r.shape as keyof typeof expressions]}
        {result && " → " + result.formula + " = " + show(result.value) + " m²"}
      </p>
    </>
  );
}
export function Zones({ t }: { t: T }) {
  const s = useSheet();
  return (
    <>
      <Rows t={t} group="zones">
        {(r, update) => <Zone {...{ r, t, update }} />}
      </Rows>
      {s.zones.some((r) => r.shape !== "polygon") &&
        tick(
          t(
            "أؤكد عدم تداخل المناطق اليدوية مع بعضها أو مع المضلعات، وأن الاستقطاعات اليدوية داخل الموقع ولا تتكرر مع أي استقطاع.",
            "Manual site zones are disjoint from each other and mapped zones. Manual exclusions are inside the site and do not duplicate any deduction.",
          ),
          s.confirmed,
          (v) => set({ confirmed: v }),
        )}
      <Table
        heads={["Zone ID", t("المنطقة", "Zone"), t("النوع", "Type"), "m²"]}
        rows={s.zones.map((r) => [
          r.id,
          r.note,
          r.reason ? t("استقطاع", "Excluded") : t("موقع", "Site"),
          show(attempt(() => area(r), t).value?.value),
        ])}
      />
    </>
  );
}
