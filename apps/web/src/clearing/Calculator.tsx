import { Estimate } from "./Estimate.tsx";
import { useMemo, useState } from "react";
import { Card, Layers, Calculator } from "@bunyan/ui";
import {
  site,
  materials,
  trees,
  haul,
  requireValue,
  type Row,
} from "@bunyan/clearing";
import { type T, attempt, set, useSheet, show } from "./state.ts";
import { Zones } from "./Zones.tsx";
import { Planting, Transport, Waste } from "./Waste.tsx";
import { Payment, Project } from "./Contract.tsx";
import "./style.css";

export default function CalculatorPage({ t }: { t: T }) {
  const [tab, select] = useState(0);
  const s = useSheet();
  const check = (rows: Row[]) =>
    requireValue(
      rows.every((r) => s.zones.some((z) => z.id === r.zone && !z.reason)),
      "اختر منطقة موقع صالحة لكل صف",
      "Select a valid site zone for every row",
    );
  const a = useMemo(
    () => attempt(() => site(s.zones, s.confirmed), t),
    [s.zones, s.confirmed, t],
  );
  const preview = useMemo(
    () =>
      a.value ??
      (!s.confirmed ? attempt(() => site(s.zones, true), t).value : undefined),
    [a.value, s.confirmed, s.zones, t],
  );
  const w = attempt(() => {
    check(s.debris.filter((r) => r.kind !== "hazard"));
    return materials(s.debris);
  }, t);
  const p = attempt(() => {
    check(s.plants);
    return trees(s.plants, s.road);
  }, t);
  const h = attempt(
    () => (s.haul && w.value ? haul(w.value, s.truck) : undefined),
    t,
  );
  const summary = {
    gross: a.value?.gross,
    net: a.value?.net,
    loose: w.value?.loose,
    volume: w.value?.parts.length ? w.value.volume : undefined,
    kg: w.value?.kg,
    trips: h.value?.trips,
    count: s.plants.length ? p.value?.total : undefined,
  };
  const tabs = [
    t("المساحات", "Areas"),
    t("المخلفات", "Waste"),
    t("الأشجار", "Vegetation"),
    t("النقل", "Haulage"),
    t("وثائق العقد", "Contract"),
    t("الكيل والدفع", "Payment"),
  ];
  const errors = [a.error, w.error, p.error, w.error || h.error];
  const stats = [
    [t("الإجمالي", "Gross"), show(preview?.gross), "m²"],
    [t("الاستقطاعات", "Deductions"), show(preview?.deduction), "m²"],
    [t("الصافي", "Net"), show(preview?.net), "m²"],
    [t("حجم القياس", "Measured volume"), show(summary.volume), "m³"],
    [t("الحجم المفكك", "Loose volume"), show(w.value?.loose), "m³"],
    [t("الكتلة", "Mass"), show(summary.kg), "kg"],
    [t("الوزن بالطن", "Tonnes"), show(summary.kg?.div(1000)), "t"],
    [t("إزالة الأشجار", "Trees removed"), show(summary.count), ""],
    [
      t("النقلات التقديرية", "Estimated trips"),
      h.value?.trips.toString() ?? "—",
      "",
    ],
    [t("المسافة المحملة", "Loaded"), show(h.value?.loaded), "km"],
    [t("ذهاب وإياب", "Round trip"), show(h.value?.round), "km"],
  ];
  return (
    <div className="sc">
      <div className="scTitle">
        <span>
          <Layers /> 02 ·{" "}
          {t(
            "الأعمال الترابية والحفريات والردم",
            "Earthworks, excavation and backfilling",
          )}
        </span>
        <h2>
          {t(
            "تنظيف الموقع وإزالة المخلفات والغطاء النباتي",
            "Site Clearing & Grubbing",
          )}
        </h2>
        <p>
          {t(
            "البيانات مؤقتة وتُفقد بإعادة تحميل الصفحة. حدّد نطاق العقد قبل الكيل.",
            "In-memory only. Reload clears entries. Set contract scope before billing.",
          )}
        </p>
      </div>
      <a href="#/takeoff/ancillary">
        {t("أعمال الأسس التكميلية والفحوصات", "Foundation works and tests")} ←
      </a>
      <a href="#/takeoff/piles">
        {t("الأسس العميقة والركائز", "Deep foundations and piles")} ←
      </a>
      <a href="#/takeoff/foundations">
        {t("الأسس السطحية", "Shallow foundations")} ←
      </a>
      <a href="#/takeoff/masonry">
        {t("أعمال البناء بالطابوق والبلوك", "Brick and block masonry")} ←
      </a>
      <a href="#/takeoff/concrete">
        {t("الأعمال الخرسانية", "Concrete works")} ←
      </a>
      <a href="#/takeoff/compaction">
        {t(
          "حدل التربة والانتفاخ والانكماش",
          "Soil compaction, swell & shrinkage",
        )}{" "}
        ←
      </a>
      <a href="#/takeoff/grading">
        {t("تسوية الموقع والقطع والردم", "Site grading & cut and fill")} ←
      </a>
      <a href="#/takeoff/subbase">
        {t("الردم بالسبيس والحصى", "Subbase & gravel filling")} ←
      </a>
      <a href="#/takeoff/imported">
        {t("الردم بالتربة المستوردة", "Imported fill")} ←
      </a>
      <a href="#/takeoff/underfloor">
        {t("الردم تحت الأرضيات", "Underfloor backfilling")} ←
      </a>
      <a href="#/takeoff/backfill">
        {t("الردم حول الأسس", "Foundation backfilling")} ←
      </a>
      <a href="#/takeoff/rock">{t("الحفريات الصخرية", "Rock excavation")} ←</a>
      <a href="#/takeoff/bulk">
        {t("الحفريات العامة والكتلية", "General & bulk excavation")} ←
      </a>
      <a href="#/takeoff/trench">
        {t("حفريات الخنادق والأنابيب", "Trench & pipeline excavation")} ←
      </a>
      <a href="#/takeoff/raft">
        {t("حفريات الأسس الحصيرية", "Raft foundation excavation")} ←
      </a>
      <a href="#/takeoff/strip">
        {t("حفريات الأسس الشريطية", "Strip footing excavation")} ←
      </a>
      <a href="#/takeoff/footings">
        {t("حفريات الأسس المنفصلة", "Isolated footing excavation")} ←
      </a>
      <a href="#/takeoff/topsoil">
        {t("إزالة التربة السطحية", "Topsoil stripping")} ←
      </a>
      <div className="scLayout">
        <Card className="card scBody">
          <div className="scTabs">
            {tabs.map((title, i) => (
              <button
                key={i}
                aria-pressed={tab === i}
                onClick={() => select(i)}
              >
                {title}
              </button>
            ))}
          </div>
          {tab === 0 && <Zones t={t} />}
          {tab === 1 && <Waste t={t} data={w.value} />}
          {tab === 2 && <Planting t={t} data={p.value} />}
          {tab === 3 && <Transport t={t} data={h.value} />}
          {tab === 4 && <Project t={t} />}
          {tab === 5 && <Payment t={t} summary={summary} />}
          {errors[tab] && (
            <p className="scError" role="status">
              {errors[tab]}
            </p>
          )}
          {tab === 0 && preview && <p className="scMath">{preview.trace}</p>}
        </Card>
        <Card className="card scStats">
          <h2>
            <Calculator />
            {t("نتائج الحصر", "Quantities")}
          </h2>
          <Estimate
            t={t}
            path="clearing"
            area
            net={preview?.net}
            gross={preview?.gross}
            pending={!!preview && !a.value}
            inputs={s.zones}
            id={s.line.id}
            assign={(id) => set({ line: { ...s.line, id } })}
          />
          <dl aria-live="polite">
            {stats.map(([name, value, unit], i) => (
              <div key={i}>
                <dt>{name}</dt>
                <dd dir="ltr">
                  {value} {unit}
                </dd>
              </div>
            ))}
          </dl>
          {s.debris.some((r) => r.kind === "hazard") && (
            <p className="scError">
              {t("مخلفات خطرة مستبعدة للمراجعة", "Hazardous loads excluded")}
            </p>
          )}
          <p>
            {t(
              "قيم هندسية وتقديرية قبل اعتماد الدفع. الشرطـة تعني أن البيانات غير مكتملة.",
              "Engineering estimates before acceptance. Dashes indicate missing data.",
            )}
          </p>
        </Card>
      </div>
    </div>
  );
}
