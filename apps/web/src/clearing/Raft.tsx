import { useState } from "react";
import { Button } from "@bunyan/ui";
import {
  D,
  footing,
  type Footing,
  type raftExcavation,
} from "@bunyan/clearing";
import { Field, Table, tick } from "./controls.tsx";
import { show as f, type T } from "./state.ts";
type Result = ReturnType<typeof raftExcavation>;
const labels = (t: T) => ({
  bulk: t("منطقة", "Zone"),
  main: t("الحصيرة", "Raft"),
  lift: t("بئر مصعد", "Lift pit"),
  pit: t("حفرة موضعية", "Local pit"),
  thick: t("تغليظ الحصيرة", "Thickening"),
});
let serial = 1;
export function RaftFields({
  forms,
  t,
  edit,
  confirmed,
  confirm,
  unmapped,
  prior,
  bulk = false,
}: {
  forms: Footing[];
  t: T;
  edit: (forms: Footing[]) => void;
  confirmed: boolean;
  confirm: (v: boolean) => void;
  unmapped: boolean;
  prior: boolean;
  bulk?: boolean;
}) {
  const sides = [
    t("يسار", "Left"),
    t("يمين", "Right"),
    t("أمام", "Front"),
    t("خلف", "Back"),
  ];
  return (
    <>
      <p>
        {bulk
          ? t(
              "حدود الحفر بالمتر. حدّد مركز كل مستطيل عند تعدد المناطق أو استخدام الاستقطاعات. استخدم النظام المساحي نفسه لجميع البنود. المنطقة الأولى تملك الحجم المشترك.",
              "Enter excavation limits in metres. Locate rectangles by centre for multiple zones or exclusions. Use one survey datum. Earlier zones own overlaps.",
            )
          : t(
              "الأبعاد بالمتر ضمن نظام مستوٍ ومنسوب مشترك. حدّد مركز كل مستطيل عند وجود حفر إضافي أو سابق. يبدأ الحفر الإضافي من منسوبه الفعلي، وتُحسب الأجزاء المشتركة مرة واحدة حسب ترتيب الصفوف.",
              "Use metres in one projected datum. Locate rectangles by centre for multiple or previously billed pits. Enter actual elevations for extra pits. Earlier rows own overlaps.",
            )}
      </p>
      {forms.map((v, i) => {
        const patch = (p: Partial<Footing>) =>
          edit(forms.map((a, j) => (i === j ? { ...a, ...p } : a)));
        const text = (
          key: keyof Pick<
            Footing,
            | "length"
            | "width"
            | "leanL"
            | "leanW"
            | "id"
            | "ground"
            | "bottom"
            | "depth"
            | "water"
            | "strip"
            | "cx"
            | "cy"
            | "offsets"
          >,
          label: string,
        ) => (
          <Field
            label={label}
            value={v[key]}
            change={(x) => patch({ [key]: x })}
          />
        );
        const four = (key: "work" | "slopes") =>
          sides.map((side, k) => (
            <Field
              key={key + k}
              label={side + (key === "work" ? " · m" : " · H:V")}
              value={v[key][k]!}
              change={(val) =>
                patch({ [key]: v[key].map((x, j) => (j === k ? val : x)) })
              }
            />
          ));
        const rect = v.outline === "rectangle",
          grid = v.surface !== "constant";
        return (
          <fieldset key={i}>
            <legend>
              {labels(t)[v.raftType as keyof ReturnType<typeof labels>]} ·{" "}
              {v.id}
            </legend>
            <div className="scFields">
              {text("id", "Zone ID")}
              {!bulk && i > 0 && (
                <Field
                  label={t("نوع الإضافة", "Additional work")}
                  options={{
                    lift: labels(t).lift,
                    pit: labels(t).pit,
                    thick: labels(t).thick,
                  }}
                  value={v.raftType}
                  change={(raftType) => patch({ raftType })}
                />
              )}
              <Field
                label={t("حدود العنصر", "Boundary")}
                options={{
                  rectangle: t("مستطيل", "Rectangle"),
                  polygon: t("مضلع بالإحداثيات", "Survey polygon"),
                }}
                value={v.outline}
                change={(outline) =>
                  patch({ outline, shape: "vertical", projected: false })
                }
              />
              {!bulk &&
                tick(
                  t("اعتماد حدود النظافة", "Use blinding limits"),
                  v.blinding,
                  (blinding) => patch({ blinding }),
                )}
              {rect ? (
                <>
                  {text("length", t("الطول", "Length"))}
                  {text("width", t("العرض", "Width"))}
                  {v.blinding && (
                    <>
                      {text("leanL", t("طول النظافة", "Blinding length"))}
                      {text("leanW", t("عرض النظافة", "Blinding width"))}
                    </>
                  )}
                  {text("cx", t("مركز X", "Centre X"))}
                  {text("cy", t("مركز Y", "Centre Y"))}
                </>
              ) : (
                <>
                  <Field
                    area
                    label={
                      v.blinding
                        ? t(
                            "حدود النظافة X Y لكل سطر",
                            "Blinding boundary X Y per line",
                          )
                        : t(
                            "حدود العنصر X Y لكل سطر",
                            "Element boundary X Y per line",
                          )
                    }
                    value={v.boundary}
                    change={(boundary) => patch({ boundary, projected: false })}
                  />
                  {!bulk &&
                    text(
                      "offsets",
                      t(
                        "مسافات العمل حسب ترتيب الأضلاع بمسافات فاصلة",
                        "Clearance per edge in order, space-separated",
                      ),
                    )}
                </>
              )}
            </div>
            {!bulk && rect && (
              <>
                <h3>{t("مسافات العمل", "Working clearances")}</h3>
                <div className="scFields">{four("work")}</div>
              </>
            )}
            <h3>{t("المناسيب والمقطع", "Levels and profile")}</h3>
            <div className="scFields">
              <Field
                label={t("السطح", "Surface")}
                options={{
                  constant: t("منسوب ثابت", "Constant level"),
                  grid: t("شبكة مستطيلة", "Rectangular grid"),
                  tin: t("شبكة مثلثية TIN", "TIN"),
                }}
                value={v.surface}
                change={(surface) =>
                  patch({
                    surface,
                    shape: "vertical",
                    mesh: "",
                    projected: false,
                  })
                }
              />
              {!grid && (
                <>
                  {tick(
                    t("حساب العمق بالمناسيب", "Depth from levels"),
                    v.byLevel,
                    (byLevel) => patch({ byLevel }),
                  )}
                  {text(
                    "ground",
                    t(
                      "منسوب البدء قبل الإزالة السطحية",
                      "Start elevation before stripping",
                    ),
                  )}
                  {v.byLevel
                    ? text("bottom", t("منسوب القاع", "Bottom level"))
                    : text(
                        "depth",
                        t("العمق قبل خصم السطحية", "Depth before stripping"),
                      )}
                </>
              )}
              {text(
                "water",
                t("منسوب المياه · اختياري", "Water elevation · optional"),
              )}
              {text(
                "strip",
                t(
                  "سماكة سطحية محسوبة سابقاً · اختياري",
                  "Previously counted topsoil · optional",
                ),
              )}
            </div>
            {grid && (
              <>
                <p>
                  {t(
                    "لكل رأس اكتب X Y منسوب الأرض منسوب القاع. افصل الرؤوس بعلامة ; واكتب خلية مرتبة في كل سطر. غطِّ كامل حدود العمل دون تداخل.",
                    "Enter X Y ground bottom per vertex. Separate ordered vertices with ; and use one cell per line. Cover working limits without overlaps.",
                  )}
                </p>
                <Field
                  area
                  label={
                    v.surface === "grid"
                      ? t("أربعة رؤوس لكل خلية", "Four corners per cell")
                      : t("ثلاثة رؤوس لكل مثلث", "Three vertices per triangle")
                  }
                  value={v.mesh}
                  change={(mesh) => patch({ mesh, projected: false })}
                />
              </>
            )}
            {(!rect || grid) && (
              <>
                {tick(
                  t(
                    "أؤكد أن الإحداثيات بالمتر وفي نظام مستوٍ واحد",
                    "Projected metres in one coordinate system",
                  ),
                  v.projected,
                  (projected) => patch({ projected }),
                )}
                <p>
                  {t(
                    "الحدود المساحية والشبكات بجوانب عمودية. للمقاطع المائلة والمتدرجة استخدم الحدود المستطيلة بمنسوب ثابت.",
                    "Survey polygons and meshes use vertical boundaries. Use level rectangles for sloped or stepped profiles.",
                  )}
                </p>
              </>
            )}
            {rect && !grid && (
              <>
                <Field
                  label={t("شكل الحفر", "Excavation profile")}
                  value={v.shape}
                  options={{
                    vertical: t("عمودي", "Vertical"),
                    slope: t("مائل", "Sloped"),
                    steps: t("مصاطب", "Benched"),
                    survey: t(
                      "مقاطع أفقية غير منتظمة",
                      "Variable level sections",
                    ),
                  }}
                  change={(shape) => patch({ shape, steps: "" })}
                />
                {v.shape === "slope" && (
                  <div className="scFields">{four("slopes")}</div>
                )}
                {["steps", "survey"].includes(v.shape) && (
                  <Field
                    area
                    label={
                      v.shape === "steps"
                        ? t(
                            "من القاع لأعلى، ارتفاع ثم عروض المصطبة يسار يمين أمام خلف. ابدأ بأربعة أصفار بعد الارتفاع.",
                            "Bottom up, rise then left right front back bench widths. First four widths zero.",
                          )
                        : t(
                            "منسوب ثم مسافات الحواف عن المركز يسار يمين أمام خلف، من فوق القاع إلى سطح الحفر",
                            "Elevation then left right front back distances from centre, above bottom to surface",
                          )
                    }
                    value={v.steps}
                    change={(steps) => patch({ steps })}
                  />
                )}
              </>
            )}
            {i > 0 && (
              <Button
                variant="quiet"
                onClick={() => edit(forms.filter((_, j) => j !== i))}
              >
                {bulk
                  ? t("حذف المنطقة", "Remove zone")
                  : t("حذف الإضافة", "Remove extra")}
              </Button>
            )}
          </fieldset>
        );
      })}
      <Button
        variant="outline"
        onClick={() =>
          edit([
            ...forms,
            bulk
              ? {
                  ...footing("B" + ++serial),
                  raftType: "bulk",
                  work: ["0", "0", "0", "0"],
                  byLevel: true,
                }
              : { ...footing("RX" + serial++), raftType: "pit" },
          ])
        }
      >
        {bulk
          ? t("إضافة منطقة", "Add zone")
          : t(
              "إضافة بئر أو حفرة أو تغليظ",
              "Add lift pit, local pit or thickening",
            )}
      </Button>
      {prior && (
        <p>
          {t(
            "تُخصم المجسمات المحددة بالإحداثيات والمنقولة إلى BOQ في الجلسة الحالية.",
            "Located excavations billed in this session are deducted.",
          )}
        </p>
      )}
      {unmapped &&
        tick(
          t(
            "تأكدت من انفصال الحفر السابق غير الموقّع",
            "I confirmed separation from unmapped previous excavations",
          ),
          confirmed,
          confirm,
        )}
    </>
  );
}
export function RaftViews({ data, t }: { data: Result; t: T }) {
  const [axis, setAxis] = useState(0),
    [ratio, move] = useState(50);
  const { zones } = data;
  const bulk = zones[0]?.f.raftType === "bulk";
  const faces = bulk
    ? [...data.netCells, ...data.fillCells].flat()
    : zones.flatMap((z) => z.blocks.flatMap((b) => b.cell));
  const pts = faces.flatMap((face) => face.points);
  if (!pts.length)
    return (
      <p>{t("لا يوجد حجم صافٍ لعرض المقطع", "No net volume for a section")}</p>
    );
  const range = (i: number) => {
    const vs = pts.map((p) => p[i]!);
    const lo = Math.min(...vs),
      hi = Math.max(...vs);
    return { lo, hi, d: hi - lo };
  };
  const x = range(0),
    y = range(1),
    z = range(2),
    a = axis ? y : x,
    b = axis ? x : y;
  const k = Math.min(300 / x.d, 190 / y.d),
    px = (v: number) => 10 + k * (v - x.lo),
    py = (v: number) => 205 - k * (v - y.lo);
  const station = b.lo + (b.d * ratio) / 100;
  const points = (r: number[][]) =>
    r.map((p) => [px(p[0]!), py(p[1]!)]).join(" ");
  const sx = (v: number) => 10 + (300 * (v - a.lo)) / a.d,
    sy = (v: number) => 205 - (185 * (v - z.lo)) / z.d;
  return (
    <>
      <div className="scFields">
        <Field
          label={t("اتجاه المقطع", "Section axis")}
          options={{ 0: "X", 1: "Y" }}
          value={String(axis)}
          change={(v) => setAxis(Number(v))}
        />
        <label>
          {t("موضع المقطع", "Section location")} · {station.toFixed(3)} m
          <input
            type="range"
            min="0"
            max="100"
            step="0.1"
            value={ratio}
            onChange={(e) => move(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="scFields" dir="ltr">
        <svg viewBox="0 0 320 220" role="img" aria-label={t("المسقط", "Plan")}>
          {zones.map((q, i) => (
            <g key={i} stroke="currentColor">
              <polygon
                points={points(q.top)}
                fill={i ? "var(--accent)" : "var(--soft)"}
                fillOpacity=".4"
              />
              <polygon
                points={points(q.base)}
                fill="none"
                strokeDasharray="4 3"
              />
            </g>
          ))}
          <path
            d={
              axis
                ? "M" + px(station) + " 5 V210"
                : "M5 " + py(station) + " H315"
            }
            stroke="var(--accent)"
            strokeWidth="2"
          />
        </svg>
        <svg
          viewBox="0 0 320 220"
          role="img"
          aria-label={t("المقطع الرأسي", "Section")}
        >
          {faces.map((face, i) => {
            const hits = face.points.flatMap((p, j) => {
              const q = face.points[(j + 1) % face.points.length]!;
              const d = p[1 - axis]! - station,
                e = q[1 - axis]! - station;
              if (d === 0) return [[sx(p[axis]!), sy(p[2])]];
              if (d * e >= 0) return [];
              const at = (n: number) => p[n]! + ((q[n]! - p[n]!) * d) / (d - e);
              return [[sx(at(axis)), sy(at(2))]];
            });
            return hits.length > 1 ? (
              <polyline
                key={i}
                points={hits.join(" ")}
                fill="none"
                stroke="currentColor"
              />
            ) : null;
          })}
          <text x="10" y="13" fill="currentColor" fontSize="11">
            Z {z.lo.toFixed(3)} … {z.hi.toFixed(3)} m
          </text>
        </svg>
      </div>
      <p>
        {bulk
          ? t(
              "مقطع الحفر والردم بعد الاستقطاعات بمقياس رأسي مستقل.",
              "Net section with independent vertical scale.",
            )
          : t(
              "المقطع يوضح حدود المجسمات قبل خصم التداخل بمقياس رأسي مستقل.",
              "Section shows solids before deductions with independent vertical scale.",
            )}
      </p>
      <Table
        heads={["ID", t("النوع", "Type"), "Ab m²", "At m²", "V m³", "Net m³"]}
        rows={zones.map((q) => [
          q.f.id,
          labels(t)[q.f.raftType as keyof ReturnType<typeof labels>],
          f(q.baseArea),
          f(q.topArea),
          f(new D(q.raw)),
          f(q.net),
        ])}
      />
      <Table
        heads={[
          "ID",
          "Z₁",
          "Z₂",
          "Lb × Wb",
          "Lm × Wm",
          "Lt × Wt",
          t("عروض المصاطب م", "Bench widths m"),
          "V m³",
        ]}
        rows={zones.flatMap((q) => q.benches)}
      />
      <Table
        heads={[
          "ID",
          t("الطبقة", "Layer"),
          "Z min",
          "Z max",
          t("المياه", "Water"),
        ]}
        rows={zones.flatMap((q) =>
          q.layerLevels.flatMap((l, i) =>
            Number.isFinite(l.low)
              ? [
                  [
                    q.f.id,
                    String(i + 1),
                    f(new D(l.low)),
                    f(new D(l.high)),
                    q.f.water || "—",
                  ],
                ]
              : [],
          ),
        )}
      />
      <Table
        heads={[
          "ID",
          "#",
          t("إحداثيات ومناسيب الرؤوس", "Vertex coordinates and elevations"),
        ]}
        rows={zones.flatMap((q) =>
          q.f.surface === "constant"
            ? []
            : q.f.mesh
                .trim()
                .split(/\n+/)
                .map((line, i) => [q.f.id, String(i + 1), line]),
        )}
      />
      {zones.map((q) => (
        <div key={q.f.id}>
          <strong>{q.f.id}</strong>
          {q.trace.map((s, i) => (
            <p key={i} className="scMath">
              {s}
            </p>
          ))}
        </div>
      ))}
      <p className="scMath">
        V net = {f(data.raw)} − {f(data.deducted)} − {f(data.overlap)} ={" "}
        {f(data.bank)} m³
      </p>
    </>
  );
}
