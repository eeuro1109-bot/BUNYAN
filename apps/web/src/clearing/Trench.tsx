import { useState } from "react";
import { Button } from "@bunyan/ui";
import {
  footing,
  pipe,
  type Footing,
  type trenchExcavation,
} from "@bunyan/clearing";
import { Field, Table, tick } from "./controls.tsx";
import { show as f, type T } from "./state.ts";
type Input = Footing["pipeline"];
type Result = ReturnType<typeof trenchExcavation>;
let sequence = 1;
const networks = (t: T) => ({
  water: t("الماء", "Water"),
  sewer: t("المجاري", "Sewer"),
  rain: t("تصريف الأمطار", "Storm drainage"),
  power: t("الكهرباء", "Power"),
  telecom: t("الاتصالات", "Telecommunications"),
  other: t("خدمات أخرى", "Other utilities"),
});
export function TrenchFields({
  forms,
  t,
  edit,
}: {
  forms: Footing[];
  t: T;
  edit: (rows: Footing[]) => void;
}) {
  const types = {
    route: t("مسار أنابيب", "Pipe route"),
    manhole: t("منهل", "Manhole"),
    chamber: t("غرفة تفتيش", "Inspection chamber"),
    pit: t("حفرة موضعية", "Local pit"),
  };
  function add(route: boolean) {
    const next = footing(
      (route ? "P" : "MH") + String(++sequence).padStart(2, "0"),
    );
    next.pipeline.kind = route ? "route" : "manhole";
    next.pipeline.network = forms[0]!.pipeline.network;
    edit([...forms, next]);
  }
  return (
    <>
      <p>
        {t(
          "استخدم إحداثيات مترية مستوية ومنسوباً مشتركاً. أطوال المسارات أفقية. أدخل الصفر صراحةً عند انعدام المسافات.",
          "Use projected metric coordinates and one elevation datum. Lengths are horizontal. Enter zero explicitly for no clearance.",
        )}
      </p>
      {forms.map((v, i) => {
        const p = v.pipeline,
          isRoute = p.kind === "route",
          survey = p.mode === "survey";
        function change(patch: Partial<Footing>) {
          edit(forms.map((r, j) => (j === i ? { ...r, ...patch } : r)));
        }
        const set = (patch: Partial<Input>) =>
          change({ pipeline: { ...p, ...patch } });
        const field = (
          key:
            | "id"
            | "length"
            | "cx"
            | "cy"
            | "width"
            | "ground"
            | "bottom"
            | "water"
            | "depth",
          label: string,
        ) => (
          <Field
            label={label}
            value={v[key]}
            change={(val) => change({ [key]: val })}
          />
        );
        const input = (
          k: "bearing" | "bedding" | "endGround" | "endInvert" | "grade",
          label: string,
        ) => (
          <Field
            label={label}
            value={p[k]}
            change={(val) => set({ [k]: val })}
          />
        );
        const pair = (k: "work" | "slopes") =>
          [t("يسار", "Left"), t("يمين", "Right")].map((label, j) => (
            <Field
              key={k + j}
              label={
                label +
                (k === "work" ? t(" · مسافة عمل م", " · clearance m") : " H:V")
              }
              value={v[k][j]!}
              change={(val) =>
                change({ [k]: v[k].map((a, b) => (b === j ? val : a)) })
              }
            />
          ));
        return (
          <fieldset key={i}>
            <legend>
              {v.id} · {types[p.kind as keyof typeof types]}
            </legend>
            <div className="scFields">
              {field("id", "Zone ID")}
              {isRoute ? (
                <Field
                  label={t("الشبكة", "Network")}
                  options={networks(t)}
                  value={p.network}
                  change={(network) => set({ network })}
                />
              ) : (
                <Field
                  label={t("النوع", "Type")}
                  value={p.kind}
                  options={{
                    manhole: types.manhole,
                    chamber: types.chamber,
                    pit: types.pit,
                  }}
                  change={(kind) => set({ kind })}
                />
              )}
              <Field
                label={t("طريقة الحفر", "Excavation method")}
                options={{
                  manual: t("يدوي", "Manual"),
                  machine: t("ميكانيكي", "Mechanical"),
                }}
                value={v.method}
                change={(method) => change({ method })}
              />
              {field(
                "water",
                t(
                  "منسوب المياه الجوفية م · اختياري",
                  "Groundwater elevation m · optional",
                ),
              )}
            </div>
            {isRoute ? (
              <>
                <h3>
                  {t("الأنابيب", "Pipes")} · {p.pipes.length}
                </h3>
                <p>
                  {t(
                    "صف أفقي على فرشة مشتركة. أدخل منسوب القاع الداخلي للأنبوب الأول. تُحاذى القيعان الخارجية، وتُقاس الفجوات بين الأسطح الخارجية.",
                    "Horizontal row with aligned outside bottoms. Enter the first pipe invert. Gaps are clear distances.",
                  )}
                </p>
                <div className="scFields">
                  <Field
                    label={t(
                      "وحدة الأقطار والجدران والفجوات والفرشة",
                      "Pipe, gap and bedding unit",
                    )}
                    options={{ mm: "mm", cm: "cm", m: "m" }}
                    value={p.unit}
                    change={(unit) => set({ unit })}
                  />
                  {input(
                    "bedding",
                    t("سماكة الفرشة", "Bedding thickness") + " " + p.unit,
                  )}
                </div>
                {p.pipes.map((r, j) => {
                  function update(key: keyof typeof r, val: string) {
                    set({
                      pipes: p.pipes.map((x, k) =>
                        k === j ? { ...x, [key]: val } : x,
                      ),
                    });
                  }
                  return (
                    <div key={j} className="scFields">
                      <Field
                        label={
                          "D" +
                          (j + 1) +
                          " · " +
                          t("القطر الخارجي", "External diameter") +
                          " " +
                          p.unit
                        }
                        value={r.diameter}
                        change={(x) => update("diameter", x)}
                      />
                      <Field
                        label={
                          t("سماكة الجدار", "Wall thickness") + " " + p.unit
                        }
                        value={r.wall}
                        change={(x) => update("wall", x)}
                      />
                      {j > 0 && (
                        <Field
                          label={
                            t("الفجوة مع السابق", "Gap to previous") +
                            " " +
                            p.unit
                          }
                          value={r.gap}
                          change={(x) => update("gap", x)}
                        />
                      )}
                      {j > 0 && (
                        <Button
                          variant="quiet"
                          onClick={() =>
                            set({ pipes: p.pipes.filter((_, k) => k !== j) })
                          }
                        >
                          {t("حذف الأنبوب", "Remove pipe")}
                        </Button>
                      )}
                    </div>
                  );
                })}
                <Button
                  variant="outline"
                  onClick={() => set({ pipes: [...p.pipes, pipe()] })}
                >
                  {t("إضافة أنبوب", "Add pipe")}
                </Button>
                <h3>{t("عرض الخندق والمقطع", "Trench width and profile")}</h3>
                {tick(
                  t(
                    "إدخال العرض الكلي للقاع مباشرة شاملاً مسافات العمل",
                    "Enter total bottom width including clearances",
                  ),
                  p.manualWidth,
                  (manualWidth) => set({ manualWidth }),
                )}
                <div className="scFields">
                  {p.manualWidth
                    ? field("width", t("عرض القاع م", "Bottom width m"))
                    : pair("work")}
                  <Field
                    label={t("شكل المقطع", "Profile")}
                    options={{
                      vertical: t("عمودي", "Vertical"),
                      slope: t("مائل", "Sloped"),
                      steps: t("متدرج", "Stepped"),
                    }}
                    value={v.shape}
                    change={(shape) => change({ shape })}
                  />
                  {v.shape === "slope" && pair("slopes")}
                </div>
                {v.shape === "steps" && (
                  <Field
                    area
                    label={t(
                      "من القاع لأعلى، سطر لكل درجة. ارتفاع ثم توسع يسار ويمين بالمتر. ابدأ بتوسعتين صفريتين. صفر لآخر ارتفاع يملأ المتبقي.",
                      "Bottom up, one step per line. Rise, left and right increments in metres. First offsets zero. Last rise zero fills remaining depth.",
                    )}
                    value={v.steps}
                    change={(steps) => change({ steps })}
                  />
                )}
                <h3>{t("المسار والمناسيب", "Alignment and elevations")}</h3>
                <Field
                  label={t("إدخال المسار", "Alignment input")}
                  value={p.mode}
                  change={(mode) => set({ mode })}
                  options={{
                    straight: t("طول واتجاه", "Length and direction"),
                    survey: t(
                      "محطات لمسار مستقيم أو منحني",
                      "Straight or curved survey alignment",
                    ),
                  }}
                />
                {survey ? (
                  <>
                    <p>
                      {t(
                        "تُمثّل المنحنيات بأوتار بين المحطات. قرّب المحطات عند الانحناءات. العرض المتغير يشمل مسافات العمل ولا يقل عن العرض المحدد.",
                        "Curves use chords. Increase station density around bends. Variable widths include clearances and must meet the entered minimum.",
                      )}
                    </p>
                    {tick(
                      t("عرض قاع متغير بالمحطات", "Variable bottom width"),
                      v.varyingWidth,
                      (varyingWidth) => change({ varyingWidth }),
                    )}
                    <Field
                      area
                      label={
                        t(
                          "لكل سطر X Y منسوب الأرض القاع الداخلي",
                          "Each row X Y ground invert",
                        ) +
                        (v.varyingWidth ? t(" عرض القاع", " width") : "") +
                        " (m)"
                      }
                      value={v.locations}
                      change={(locations) => change({ locations })}
                    />
                  </>
                ) : (
                  <>
                    <div className="scFields">
                      {field("cx", "X₀ (m)")}
                      {field("cy", "Y₀ (m)")}
                      {field(
                        "length",
                        t("الطول الأفقي م", "Horizontal length m"),
                      )}
                      {input(
                        "bearing",
                        t("زاوية من +X عكس الساعة °", "Angle CCW from +X °"),
                      )}
                      {field(
                        "ground",
                        t("الأرض عند البداية م", "Start ground m"),
                      )}
                      {input(
                        "endGround",
                        t("الأرض عند النهاية م", "End ground m"),
                      )}
                      {field(
                        "bottom",
                        t("القاع الداخلي عند البداية م", "Start invert m"),
                      )}
                      {tick(
                        t(
                          "حساب النهاية بالانحدار",
                          "Use grade to derive end invert",
                        ),
                        p.useGrade,
                        (useGrade) => set({ useGrade }),
                      )}
                      {p.useGrade
                        ? input(
                            "grade",
                            t(
                              "الانحدار % موجب للهبوط",
                              "Grade %, positive downhill",
                            ),
                          )
                        : input(
                            "endInvert",
                            t("القاع الداخلي عند النهاية م", "End invert m"),
                          )}
                    </div>
                  </>
                )}
                {tick(
                  t("مقاطع وسطية لطريقة المنشور", "Use prismoidal midsections"),
                  v.midpoint,
                  (midpoint) => change({ midpoint }),
                )}
                {v.midpoint && (
                  <Field
                    area
                    label={
                      t(
                        "لكل منتصف وصلة سطر، منسوب الأرض والقاع الداخلي",
                        "Each midpoint, ground and invert",
                      ) +
                      (survey && v.varyingWidth
                        ? t(" وعرض القاع", " and width")
                        : "") +
                      " (m)"
                    }
                    value={v.midpoints}
                    change={(midpoints) => change({ midpoints })}
                  />
                )}
              </>
            ) : (
              <>
                <p>
                  {t(
                    "أدخل حدود الحفر المستطيل العمودي الفعلية، شاملة مسافات العمل. الطول باتجاه X والعرض باتجاه Y.",
                    "Enter the actual rectangular vertical pit including working space. Length along X, width along Y.",
                  )}
                </p>
                <div className="scFields">
                  {field("cx", t("مركز X م", "Centre X m"))}
                  {field("cy", t("مركز Y م", "Centre Y m"))}
                  {field("length", t("الطول م", "Length m"))}
                  {field("width", t("العرض م", "Width m"))}
                  {field("ground", t("منسوب الأرض م", "Ground m"))}
                  {tick(
                    t("إدخال منسوب القاع", "Enter bottom elevation"),
                    v.byLevel,
                    (byLevel) => change({ byLevel }),
                  )}
                  {v.byLevel
                    ? field("bottom", t("منسوب الحفر م", "Bottom elevation m"))
                    : field("depth", t("العمق م", "Depth m"))}
                </div>
              </>
            )}
            {i > 0 && (
              <Button
                variant="quiet"
                onClick={() => edit(forms.filter((_, j) => j !== i))}
              >
                {t("حذف الصف", "Remove row")}
              </Button>
            )}
          </fieldset>
        );
      })}
      <div className="scFlex">
        <Button variant="outline" onClick={() => add(true)}>
          {t("إضافة مسار", "Add route")}
        </Button>
        <Button variant="outline" onClick={() => add(false)}>
          {t("إضافة منهل أو غرفة أو حفرة", "Add manhole, chamber or pit")}
        </Button>
      </div>
    </>
  );
}

export function PipelineViews({ data, t }: { data: Result; t: T }) {
  const [index, select] = useState(0),
    [cursor, move] = useState(0);
  const r = data.routes[index] ?? data.routes[0]!,
    profile = r.profile,
    s = profile[cursor] ?? profile[0]!;
  const low = Math.min(...profile.map((x) => x.bottom.toNumber())),
    high = Math.max(...profile.map((x) => x.ground.toNumber()));
  const x = (q: typeof s) => 18 + 564 * q.chainage.div(r.chainage).toNumber(),
    y = (z: number) => 182 - (154 * (z - low)) / (high - low);
  const graph = (value: (q: typeof s) => number) =>
    profile.map((q) => [x(q), y(value(q))]).join(" ");
  return (
    <>
      <h3>{t("المقطع الطولي", "Longitudinal section")}</h3>
      <div className="scFields">
        <Field
          label={t("المسار", "Alignment")}
          options={Object.fromEntries(
            data.routes.map((v, i) => [
              i,
              v.id +
                " · " +
                networks(t)[
                  v.form.pipeline.network as keyof ReturnType<typeof networks>
                ],
            ]),
          )}
          value={String(index)}
          change={(v) => {
            select(Number(v));
            move(0);
          }}
        />
        <label>
          {t("المحطة", "Chainage")} · {f(s.chainage)} m
          <input
            type="range"
            dir="ltr"
            min={0}
            max={profile.length - 1}
            value={cursor}
            onChange={(e) => move(Number(e.target.value))}
          />
        </label>
      </div>
      <svg
        viewBox="0 0 600 210"
        role="img"
        aria-label={t(
          "الأرض والأنابيب وقاع الحفر",
          "Ground, pipes and excavation bottom",
        )}
        direction="ltr"
      >
        <polyline
          points={graph((q) => q.ground.toNumber())}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        <polyline
          points={graph((q) => q.bottom.toNumber())}
          fill="none"
          stroke="currentColor"
          strokeDasharray="6 3"
        />
        {r.pipes.map((p, i) => (
          <polyline
            key={i}
            points={graph((q) => q.levels[i]!.crown.toNumber())}
            stroke="var(--accent)"
            fill="none"
            strokeWidth="2"
          />
        ))}
        <polyline
          points={graph((q) => q.invert.minus(r.wall).toNumber())}
          stroke="var(--accent)"
          fill="none"
        />
        <line
          x1={x(s)}
          x2={x(s)}
          y1={16}
          y2={185}
          stroke="currentColor"
          strokeDasharray="2 3"
        />
        <text x="18" y="13" fontSize="12" fill="currentColor">
          Z {f(s.ground)} · H {f(s.depth)} m
        </text>
        <text x="18" y="204" fontSize="12" fill="currentColor">
          0 m
        </text>
        <text
          x="582"
          y="204"
          textAnchor="end"
          fontSize="12"
          fill="currentColor"
        >
          {f(r.chainage)} m
        </text>
      </svg>
      <p>
        {t(
          "الخط المتصل للأرض، والمتقطع لقاع الحفر، والخطوط الوسطية لحدود الأنابيب. التكبير الرأسي مستقل.",
          "Solid ground line, dashed excavation bottom, pipe envelopes between. Vertical scale is independent.",
        )}
      </p>
      <Table
        heads={[
          "#",
          "D (m)",
          "G (m)",
          t("الجدار م", "Wall m"),
          "Z invert",
          "Z crown",
          t("الغطاء م", "Cover m"),
        ]}
        rows={r.pipes.map((p, i) => [
          String(i + 1),
          f(p.d),
          i ? f(p.gap) : "—",
          f(p.wall),
          f(s.levels[i]!.invert),
          f(s.levels[i]!.crown),
          f(s.levels[i]!.cover),
        ])}
      />
      <Table
        heads={[
          "L m",
          "Z ground",
          "Z invert",
          "Z bottom",
          "H m",
          "B m",
          t("أقل غطاء م", "Min cover m"),
          "i %",
        ]}
        rows={profile.map((q, i) => [
          f(q.chainage),
          f(q.ground),
          f(q.invert),
          f(q.bottom),
          f(q.depth),
          f(q.base),
          f(
            q.levels.reduce(
              (v, p) => (v.lt(p.cover) ? v : p.cover),
              q.levels[0]!.cover,
            ),
          ),
          f(r.grades[i]?.ratio.mul(100)),
        ])}
      />
      <p className="scMath">
        Z bottom = {f(s.invert)} − {f(r.wall)} − {f(r.bedding)} = {f(s.bottom)}{" "}
        m<br />
        {r.form.pipeline.manualWidth
          ? "B = " + f(s.base)
          : "B min = " +
            r.pipes.map((p) => f(p.d) + " + " + f(p.gap)).join(" + ") +
            " + " +
            f(r.left) +
            " + " +
            f(r.right) +
            " = " +
            f(r.width)}{" "}
        m<br />
        {s.levels.map((p, i) => (
          <span key={i}>
            C{i + 1} = {f(s.ground)} − ({f(p.crown)}) = {f(p.cover)} m<br />
          </span>
        ))}
        i total = {f(r.grade.mul(100))}%
      </p>
      {r.grades.map((g, i) => (
        <p key={i} className="scMath">
          {f(g.a.chainage)} → {f(g.b.chainage)} m · {g.trace}
        </p>
      ))}
      <Table
        heads={[
          "ID",
          t("فوق المياه م³", "Above m³"),
          t("تحت المياه م³", "Below m³"),
          t("غير محدد م³", "Unknown m³"),
        ]}
        rows={data.water.map((w) => [
          w.key,
          f(w.above),
          f(w.below),
          f(w.unknown),
        ])}
      />
      <p>
        {t(
          "لا يُطرح حجم الأنابيب من الحفر. عند استخدام تقديرات المقاطع تُوزع كمية كل طبقة حسب نسبة حجمها الهندسي المغمور.",
          "Pipe volume is not deducted. Section estimates use each layer’s geometric submerged fraction.",
        )}
      </p>
    </>
  );
}
