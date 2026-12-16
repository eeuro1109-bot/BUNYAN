import { useState } from "react";
import { Button } from "@bunyan/ui";
import {
  floorLifts,
  type fillBalance,
  floorZone,
  upperLayer,
  floorBand,
  floorTest,
  num,
  type FloorZone,
  type FloorTest,
  type FloorGeometry,
  type floorChecks,
} from "@bunyan/clearing";
import { Field, Table, tick } from "./controls.tsx";
import { attempt, show as f, type T } from "./state.ts";
import { slice } from "./slice.ts";

const covers = (t: T) => ({
  finish: t("تشطيبات", "Finish"),
  mortar: t("مونة", "Mortar"),
  concrete: t("خرسانة", "Concrete"),
  insulation: t("عزل", "Insulation"),
  subbase: t("سبيس مستقل", "Separate subbase"),
  other: t("أخرى", "Other"),
});
export function Floors({
  subbase = false,
  imported = false,
  zones,
  edit,
  t,
}: {
  subbase?: boolean;
  imported?: boolean;
  zones: FloorZone[];
  edit: (a: FloorZone[]) => void;
  t: T;
}) {
  return (
    <>
      <p>
        {imported
          ? t(
              "أدخل حدود الردم ومنسوب التصميم. للمقاطع فقط احذف المنطقة وأضف مساراً. لا تجمع بين منطقتين متداخلتين.",
              "Enter fill limits and design elevation. For sections only, remove the zone and add an alignment. Keep zones disjoint.",
            )
          : t(
              "أدخل الطبقات من الأعلى للأسفل. تُخصم الطبقات المستقلة من منسوب الأرضية. سجّل السبيس مرة واحدة حسب نطاق العقد. لا يثبت الحصر صلاحية التربة أو قدرة التحمل.",
              "Enter layers from top to bottom. Separate upper layers lower the fill level. Count subbase once per contract. Takeoff does not establish suitability or bearing capacity.",
            )}
      </p>
      {zones.map((z, i) => {
        const patch = (p: Partial<FloorZone>) =>
          edit(
            zones.map((v) => (v === z ? { ...z, confirmed: false, ...p } : v)),
          );
        const field = (
          k: keyof FloorZone,
          label: string,
          options?: Record<string, string>,
          area = false,
        ) => (
          <Field
            label={label}
            options={options}
            area={area}
            value={String(z[k])}
            change={(v) => patch({ [k]: v })}
          />
        );
        const direct = z.shape === "direct";
        return (
          <fieldset key={i}>
            <legend>{z.id}</legend>
            <div className="scFields">
              {field("id", "Zone ID")}
              {field(
                "shape",
                imported
                  ? t("حدود الردم", "Fill limits")
                  : t("حدود الأرضية", "Floor footprint"),
                {
                  box: t("أبعاد", "Dimensions"),
                  polygon: t("إحداثيات", "Coordinates"),
                  direct: t("مساحة مباشرة", "Direct area"),
                },
              )}
              {z.shape === "box" ? (
                <>
                  {field("x", t("أدنى X", "Minimum X"))}
                  {field("y", t("أدنى Y", "Minimum Y"))}
                  {field("length", t("الطول X", "Length X"))}
                  {field("width", t("العرض Y", "Width Y"))}
                </>
              ) : direct ? (
                field("area", t("المساحة م²", "Area m²"))
              ) : (
                field(
                  "boundary",
                  t(
                    "رؤوس X Y بالمتر، الفاصل ;",
                    "Projected X Y vertices separated by ;",
                  ),
                  undefined,
                  true,
                )
              )}
              {field(
                "excluded",
                direct
                  ? t("صافي المساحات المستقطعة م²", "Net area deductions m²")
                  : t(
                      "مضلع استقطاع لكل سطر، X Y والفاصل ;",
                      "One exclusion per line, X Y separated by ;",
                    ),
                undefined,
                !direct,
              )}
              {field(
                "finished",
                imported
                  ? t("منسوب التصميم", "Design level")
                  : t("منسوب الأرضية النهائية", "Finished floor level"),
              )}
              {subbase && !direct && (
                <>
                  <p>
                    {t(
                      "منسوب التصميم عند الركن الأدنى للمستطيل أو أول رأس. الميول موقّعة، والسماكات رأسية. عند تحديد السماكة مباشرة يتوازى السطحان.",
                      "Design level at the minimum corner or first vertex. Use signed grades and vertical thickness. Direct thickness gives parallel surfaces.",
                    )}
                  </p>
                  {field(
                    "longitudinal",
                    t("الميل الطولي X %", "Longitudinal X %"),
                  )}
                  {field("transverse", t("الميل العرضي Y %", "Crossfall Y %"))}
                </>
              )}
              {!direct &&
                field("surface", t("الأرض الحالية", "Existing ground"), {
                  constant: t("منسوب ثابت", "Constant level"),
                  grid: t("شبكة مستطيلة", "Rectangular grid"),
                  tin: "TIN",
                })}
              {imported &&
                (direct || z.surface === "constant") &&
                tick(
                  t(
                    "إدخال سماكة الردم مباشرة",
                    "Enter fill thickness directly",
                  ),
                  z.byHeight,
                  (byHeight) => patch({ byHeight }),
                )}
              {direct || z.surface === "constant"
                ? imported && z.byHeight
                  ? field(
                      "heightInput",
                      t("السماكة المحدولة م", "Compacted height m"),
                    )
                  : field(
                      "existing",
                      t("منسوب الأرض الحالية", "Existing level"),
                    )
                : field(
                    "mesh",
                    t(
                      "خلية لكل سطر. X Y منسوب الأرض لكل رأس بالتتابع، الفاصل ;",
                      "One cell per line. Ordered X Y existingLevel vertices separated by ;",
                    ),
                    undefined,
                    true,
                  )}
            </div>
            {!imported && (
              <>
                <h3>{t("الطبقات فوق الردم", "Above fill")}</h3>
                {z.upper.map((l, j) => {
                  const update = (p: Partial<typeof l>) =>
                    patch({
                      upper: z.upper.map((q) => (l === q ? { ...q, ...p } : q)),
                    });
                  return (
                    <div key={j} className="scFields">
                      <Field
                        label={t("الطبقة", "Layer")}
                        value={l.kind}
                        options={covers(t)}
                        change={(kind) => update({ kind })}
                      />
                      {l.kind === "other" && (
                        <Field
                          label={t("الاسم", "Name")}
                          value={l.name}
                          change={(name) => update({ name })}
                        />
                      )}
                      <Field
                        label={t("السماكة م", "Thickness m")}
                        value={l.thickness}
                        change={(thickness) => update({ thickness })}
                      />
                      <Button
                        variant="quiet"
                        onClick={() =>
                          patch({ upper: z.upper.filter((q) => l !== q) })
                        }
                      >
                        {t("حذف", "Remove")}
                      </Button>
                    </div>
                  );
                })}
                <Button
                  variant="outline"
                  onClick={() => patch({ upper: [...z.upper, upperLayer()] })}
                >
                  {t("إضافة طبقة علوية", "Add upper layer")}
                </Button>
              </>
            )}
            <h3>
              {t(
                "طبقات الردم، الأخيرة تغطي المتبقي",
                "Fill courses, last takes remaining depth",
              )}
            </h3>
            {z.bands.map((b, j) => {
              const update = (p: Partial<typeof b>) =>
                patch({
                  bands: z.bands.map((q) => (b === q ? { ...q, ...p } : q)),
                });
              return (
                <div key={j} className="scFields">
                  <Field
                    label={t("رمز دفعة المادة", "Material lot ID")}
                    value={b.material}
                    change={(material) => update({ material })}
                  />
                  {j < z.bands.length - 1 && (
                    <Field
                      label={t("السماكة المحدولة م", "Compacted thickness m")}
                      value={b.thickness}
                      change={(thickness) => update({ thickness })}
                    />
                  )}
                  {direct && (
                    <Field
                      label={t(
                        "المشغول م³ إجمالاً أو لكل رفعة من الأسفل بمسافات",
                        "Occupied m³ total or per lift from bottom, space separated",
                      )}
                      value={b.occupied}
                      change={(occupied) => update({ occupied })}
                    />
                  )}
                  {z.bands.length > 1 && (
                    <Button
                      variant="quiet"
                      onClick={() =>
                        patch({ bands: z.bands.filter((q) => b !== q) })
                      }
                    >
                      {t("حذف", "Remove")}
                    </Button>
                  )}
                </div>
              );
            })}
            <Button
              variant="outline"
              onClick={() => patch({ bands: [...z.bands, floorBand()] })}
            >
              {t("إضافة طبقة ردم", "Add fill course")}
            </Button>
            {direct &&
              tick(
                t(
                  "أكدت عدم التداخل وأن المشغول داخل المساحة الصافية فقط. لا تنطبق عناصر الرسم على هذه المنطقة.",
                  "I confirmed no overlap and occupied volumes inside net area only. Drawn elements do not apply here.",
                ),
                z.confirmed,
                (confirmed) => patch({ confirmed }),
              )}
            {(imported || zones.length > 1) && (
              <Button
                variant="quiet"
                onClick={() => edit(zones.filter((q) => q !== z))}
              >
                {t("حذف المنطقة", "Remove zone")}
              </Button>
            )}
          </fieldset>
        );
      })}
      <Button onClick={() => edit([...zones, floorZone()])}>
        {t("إضافة منطقة", "Add zone")}
      </Button>
    </>
  );
}
export function Tests({
  tests,
  edit,
  results,
  t,
}: {
  tests: FloorTest[];
  edit: (a: FloorTest[]) => void;
  results: ReturnType<typeof floorChecks> | undefined;
  t: T;
}) {
  const kinds = {
    la: t("التآكل لوس أنجلوس", "Los Angeles abrasion"),
    deleterious: t("المواد الضارة", "Deleterious matter"),
    grading: t("التدرج، المار", "Grading passing"),
    ll: t("حد السيولة", "Liquid limit"),
    pl: t("حد اللدونة", "Plastic limit"),
    pi: t("دليل اللدونة", "Plasticity index"),
    organic: t("المواد العضوية", "Organic"),
    salts: t("الأملاح", "Salts"),
    sulfate: t("الكبريتات", "Sulfates"),
    gypsum: t("الجبس", "Gypsum"),
    moisture: t("الرطوبة", "Moisture"),
    density: t("الكثافة الجافة", "Dry density"),
    cbr: "CBR",
  };
  return (
    <fieldset>
      <legend>
        {t("فحوصات القبول المشروطة", "Specified acceptance tests")}
      </legend>
      {tests.map((r, i) => {
        const field = (
          k: keyof FloorTest,
          label: string,
          options?: Record<string, string>,
        ) => (
          <Field
            label={label}
            value={r[k]}
            options={options}
            change={(v) =>
              edit(
                tests.map((a) =>
                  a !== r
                    ? a
                    : k === "kind"
                      ? { ...floorTest(), material: r.material, kind: v }
                      : { ...r, [k]: v },
                ),
              )
            }
          />
        );
        const unit = r.kind === "density" ? " kg/m³" : " %";
        return (
          <div className="scFields" key={i}>
            {field("material", t("رمز الدفعة", "Lot ID"))}
            {field("kind", t("الفحص", "Test"), kinds)}
            {field(
              "sample",
              t(
                "العينة والطبقة والمنخل عند اللزوم",
                "Sample, lift and sieve if applicable",
              ),
            )}
            {field("result", t("النتيجة", "Result") + unit)}
            {field("min", t("الأدنى", "Min") + unit)}
            {field("max", t("الأعلى", "Max") + unit)}
            {field(
              "reference",
              t("سند حدود القبول والفقرة", "Limits reference and clause"),
            )}
            <Button
              variant="quiet"
              onClick={() => edit(tests.filter((a) => a !== r))}
            >
              {t("حذف", "Remove")}
            </Button>
          </div>
        );
      })}
      <Button variant="outline" onClick={() => edit([...tests, floorTest()])}>
        {t("إضافة فحص", "Add test")}
      </Button>
      {results && (
        <Table
          heads={[
            "ID",
            t("الفحص", "Test"),
            t("العينة", "Sample"),
            t("النتيجة", "Result"),
            t("الحالة", "Status"),
          ]}
          rows={results.map((r) => [
            r.material,
            kinds[r.kind as keyof typeof kinds],
            r.sample,
            r.result + (r.kind === "density" ? " kg/m³" : " %"),
            r.passed === null
              ? t("حدود غير موثقة", "Undocumented limits")
              : r.passed
                ? t("مطابق", "Pass")
                : t("غير مطابق", "Fail"),
          ])}
        />
      )}
    </fieldset>
  );
}
type Floor = FloorGeometry["floors"][number];
function Profile({
  floor,
  t,
  lifts,
}: {
  floor: Floor;
  t: T;
  lifts: Record<string, string>;
}) {
  const [at, set] = useState(50);
  const { z, top, finished, bands, plan, cutCells } = floor;
  const direct = z.shape === "direct";
  const points = plan.flat(2);
  if (!direct && !points.length) return null;
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const x = direct ? 0 : Math.min(...xs),
    width = direct ? Math.sqrt(+floor.gross) : Math.max(...xs) - x;
  const y = direct
    ? 0
    : Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * at) / 100;
  const spans: number[][] = direct ? [[0, width]] : [];
  for (const polygon of plan) {
    const edges = polygon
      .flatMap((r) =>
        r.flatMap(([a, b], i) => {
          const [u, v] = r[(i + 1) % r.length]!;
          return b > y !== v > y ? [a + ((y - b) * (u - a)) / (v - b)] : [];
        }),
      )
      .sort((a, b) => a - b);
    for (let i = 0; i + 1 < edges.length; i += 2)
      spans.push([edges[i]!, edges[i + 1]!]);
  }
  let ceiling = +finished;
  for (const cell of cutCells)
    for (const face of cell)
      for (const p of face.points) ceiling = Math.max(ceiling, p[2]);
  let bottom = top.toNumber() - floor.height.toNumber();
  if (z.longitudinal || z.transverse)
    for (const b of bands)
      for (const c of b.original)
        for (const face of c)
          for (const p of face.points) {
            ceiling = Math.max(ceiling, p[2]);
            bottom = Math.min(bottom, p[2]);
          }
  const depth = Math.max(0.01, ceiling - bottom);
  let level = +finished;
  return (
    <fieldset>
      <legend>
        {z.id} ·{" "}
        {direct
          ? t("مقطع تخطيطي قبل خصم المشغول", "Schematic before occupancy")
          : t("مقطع الردم والحفر", "Fill and cut section")}
      </legend>
      {!direct && (
        <label dir="ltr">
          Y = {y.toFixed(3)} m
          <input
            type="range"
            min="0"
            max="99.99"
            step="0.01"
            value={at}
            onChange={(e) => set(+e.target.value)}
          />
        </label>
      )}
      <svg
        width="100%"
        height="240"
        viewBox={[x, -ceiling, width, depth].join(" ")}
        role="img"
        aria-label={t("طبقات الأرضية", "Floor layers")}
      >
        {z.upper.map((l, i) => {
          const h = +num(l.thickness),
            a = level;
          level -= h;
          return (
            <g key={i} fill={"hsl(" + ((195 + i * 38) % 360) + " 40% 55%)"}>
              <title>
                {covers(t)[l.kind as keyof ReturnType<typeof covers>]} {h} m
              </title>
              {spans.map(([a1, b], k) => (
                <rect key={k} x={a1} y={-a} width={b! - a1!} height={h} />
              ))}
            </g>
          );
        })}
        {bands.map((b, i) => {
          const step = attempt(
            () => num(lifts[b.z.material.trim()] ?? ""),
            t,
          ).value;
          return (
            <g key={i}>
              <title>{b.z.material}</title>
              {b.original.map((c, k) => (
                <polygon
                  key={k}
                  points={slice(c, y)}
                  fill="currentColor"
                  fillOpacity=".45"
                />
              ))}
              <g fill={"hsl(" + ((32 + i * 21) % 360) + " 60% 58%)"}>
                {direct ? (
                  <rect
                    x={x}
                    width={width}
                    y={-b.high.toNumber()}
                    height={+b.h}
                  />
                ) : (
                  b.cells.map((c, k) => (
                    <polygon key={k} points={slice(c, y)} />
                  ))
                )}
              </g>
              {(direct ||
                (z.surface === "constant" &&
                  !z.longitudinal &&
                  !z.transverse)) &&
                step &&
                Array.from(
                  {
                    length: Math.min(
                      250,
                      Math.max(0, Math.ceil(+b.h / +step) - 1),
                    ),
                  },
                  (_, j) =>
                    spans.map(([a, bx], k) => {
                      const h = -b.low.toNumber() - (j + 1) * step.toNumber();
                      return (
                        <line
                          key={j + "-" + k}
                          x1={a}
                          x2={bx}
                          y1={h}
                          y2={h}
                          stroke="#62410d"
                          vectorEffect="non-scaling-stroke"
                        />
                      );
                    }),
                )}
            </g>
          );
        })}
        {cutCells.map((c, i) => (
          <polygon
            key={i}
            points={slice(c, y)}
            fill="#d95340"
            fillOpacity=".45"
            stroke="currentColor"
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
          >
            <title>{t("حفر", "Cut")}</title>
          </polygon>
        ))}
      </svg>
      <p>
        {[
          ...z.upper.map((l) =>
            l.kind === "other"
              ? l.name
              : covers(t)[l.kind as keyof ReturnType<typeof covers>],
          ),
          ...bands.map((b) => b.z.material),
        ].join(" · ")}
      </p>
      {floor.trace.map((s, i) => (
        <p className="scMath" key={i}>
          {s}
        </p>
      ))}
    </fieldset>
  );
}
export function FloorResults({
  g,
  t,
  lifts,
}: {
  g: FloorGeometry;
  t: T;
  lifts: Record<string, string>;
}) {
  return (
    <>
      <Table
        heads={[
          "ID",
          t("النهائي م", "Final m"),
          t("أعلى الردم م", "Fill top m"),
          t("الصافي م²", "Net m²"),
          t("أقصى ارتفاع م", "Max height m"),
          t("الحفر م³", "Cut m³"),
        ]}
        rows={g.floors.map((r) => [
          r.z.id,
          f(r.finished),
          f(r.top),
          f(r.net),
          f(r.height),
          f(r.cut),
        ])}
      />
      <p>
        {t(
          "تظهر مناطق الحفر بخط متقطع. في الشبكات يُعرض عدد طبقات التنفيذ وسماكة الأخيرة عند أقصى ارتفاع لكل دفعة.",
          "Dashed outlines indicate cut. For meshes the lift count and last lift refer to maximum depth per lot.",
        )}
      </p>
      {g.floors.map((r) => (
        <Profile key={r.z.id} floor={r} lifts={lifts} t={t} />
      ))}
    </>
  );
}
export function LiftTable({
  g,
  r,
  t,
}: {
  g: FloorGeometry;
  r: ReturnType<typeof fillBalance>[number];
  t: T;
}) {
  const [open, expand] = useState(false);
  const detail = attempt(() => (open ? floorLifts(g, r) : null), t);
  return (
    <details onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>
        {r.m.id} · {t("تفاصيل طبقات التنفيذ", "Execution lift details")}
      </summary>
      <p>
        {t(
          "من الأسفل، يُستهلك المخزون المعتمد أولاً. نقلات الطبقات للشحن المنفصل، ونقلات الدفعة للشحن المشترك. الفائض يحسب على مستوى الدفعة.",
          "Bottom up, approved stock first. Lift trips assume separate dispatch. Lot trips assume pooled loads. Surplus applies to the whole lot.",
        )}
      </p>
      {detail.error && <p role="status">{detail.error}</p>}
      {detail.value && (
        <Table
          heads={[
            "#",
            t("محدول م³", "Compacted m³"),
            t("مفكك م³", "Loose m³"),
            t("طبيعي م³", "Bank m³"),
            "kg",
            t("المستورد كغ", "Imported kg"),
            t("ماء م³", "Water m³"),
            t("نقلات", "Trips"),
          ]}
          rows={detail.value.map((l, i) => [
            String(i + 1),
            ...[l.v, l.loose, l.bank, l.mass, l.imported, l.water, l.trips].map(
              f,
            ),
          ])}
        />
      )}
    </details>
  );
}
