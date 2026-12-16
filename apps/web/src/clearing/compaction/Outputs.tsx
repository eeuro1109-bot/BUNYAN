import { useState } from "react";
import { Button } from "@bunyan/ui";
import {
  soilStates,
  type proctorCurve,
  type compactionBalance,
  type compactionPlan,
  type Num,
  type CompactionPlan,
  type RollerAssignment,
} from "@bunyan/clearing";
import { Table } from "../controls.tsx";
import { show as f, type T } from "../state.ts";
import { inputs, replace, status } from "./Inputs.tsx";

export const names = (t: T) => ({
  bank: t("طبيعي", "Bank"),
  loose: t("مفكك", "Loose"),
  compacted: t("محدول", "Compacted"),
});
export function Equations({ rows, t }: { rows: string[]; t: T }) {
  if (!rows.length) return null;
  return (
    <details>
      <summary>
        {t("المعادلات والتعويض الرقمي", "Equations and substitution")}
      </summary>
      {rows.map((r, i) => (
        <p key={i} className="scMath">
          {r}
        </p>
      ))}
    </details>
  );
}
export function Volumes({
  b,
  t,
}: {
  b: ReturnType<typeof compactionBalance>;
  t: T;
}) {
  const labels = names(t);
  const max = Math.max(
    ...soilStates.map((k) => b.states[k].volume?.toNumber() ?? 0),
  );
  return (
    <>
      <h3>
        {t(
          "تحويل الأحجام لنفس الكتلة الجافة",
          "Volume conversion at equal dry mass",
        )}
      </h3>
      <figure style={{ margin: 0 }}>
        {soilStates.map((k) => {
          const v = b.states[k].volume;
          return (
            <div
              key={k}
              style={{
                display: "grid",
                gridTemplateColumns: "6em minmax(0,1fr) 9em",
                gap: "var(--s2)",
                alignItems: "center",
              }}
            >
              <span>{labels[k]}</span>
              <svg width="100%" height="24" aria-hidden="true">
                <rect
                  x="0"
                  width="100%"
                  height="24"
                  rx="4"
                  fill="var(--soft)"
                />
                <rect
                  width={(v && max ? (100 * v.toNumber()) / max : 0) + "%"}
                  height="24"
                  rx="4"
                  fill="var(--accent)"
                />
              </svg>
              <bdi>{f(v)} m³</bdi>
            </div>
          );
        })}
      </figure>
      <Table
        heads={[
          t("الحالة", "State"),
          "m³",
          "ρ wet kg/m³",
          "ρ dry kg/m³",
          "w %",
        ]}
        rows={soilStates.map((k) => {
          const v = b.states[k];
          return [labels[k], f(v.volume), f(v.wet), f(v.dry), f(v.w)];
        })}
      />
      <Table
        heads={[
          "K swell",
          "K shrink",
          t("الانتفاخ %", "Swell %"),
          t("الانكماش %", "Shrinkage %"),
          t("النقص %", "Reduction %"),
          t("المفكك المطلوب م³", "Loose required m³"),
        ]}
        rows={[
          [
            b.factors.loose,
            b.factors.compacted,
            b.swell,
            b.shrink,
            b.reduction,
            b.requiredLoose,
          ].map(f),
        ]}
      />
      {b.water?.drying && (
        <p role="status">
          {t(
            "الرطوبة أعلى من الهدف، يلزم التجفيف.",
            "Above target moisture. Drying required.",
          )}
        </p>
      )}
      <Equations rows={b.trace} t={t} />
    </>
  );
}
export function ProctorChart({
  lab,
  t,
}: {
  lab: ReturnType<typeof proctorCurve>;
  t: T;
}) {
  const [i, select] = useState(0);
  const point = lab.points[Math.min(i, lab.points.length - 1)];
  const peak =
    lab.rawMaximum && lab.rawOptimum
      ? { dry: lab.rawMaximum, w: lab.rawOptimum }
      : null;
  const all = peak ? [...lab.points, peak] : lab.points;
  const ws = all.map((p) => +p.w),
    ds = all.map((p) => +p.dry);
  const xmin = Math.min(...ws),
    xmax = Math.max(...ws),
    ymin = Math.min(...ds),
    ymax = Math.max(...ds);
  const x = (v: Num) =>
    xmax === xmin ? 320 : 90 + (460 * (+v - xmin)) / (xmax - xmin);
  const y = (v: Num) =>
    ymax === ymin ? 128 : 223 - (183 * (+v - ymin)) / (ymax - ymin);
  const path = (rows: typeof all) =>
    rows.map((p) => x(p.w) + "," + y(p.dry)).join(" ");
  return (
    <>
      <h3>
        {t("منحنى الرطوبة والكثافة الجافة", "Moisture–dry density curve")}
      </h3>
      {all.length > 0 && (
        <svg
          viewBox="0 0 610 282"
          width="100%"
          role="img"
          aria-label={t("منحنى بروكتور", "Proctor curve")}
          direction="ltr"
        >
          <text x="20" y="17" fontSize="13" fill="currentColor">
            ρ dry (kg/m³)
          </text>
          {Array.from({ length: 5 }, (_, j) => {
            const a = xmin + ((xmax - xmin) * j) / 4,
              b = ymin + ((ymax - ymin) * j) / 4;
            return (
              <g key={j} fill="currentColor" fontSize="12">
                {(ymin !== ymax || j === 2) && (
                  <>
                    <line
                      x1={85}
                      x2={560}
                      y1={223 - j * 45.75}
                      y2={223 - j * 45.75}
                      stroke="currentColor"
                      opacity=".18"
                    />
                    <text x={78} y={227 - j * 45.75} textAnchor="end">
                      {+b.toPrecision(6)}
                    </text>
                  </>
                )}
                {(xmin !== xmax || j === 2) && (
                  <text x={90 + 115 * j} y={251} textAnchor="middle">
                    {+a.toPrecision(5)}
                  </text>
                )}
              </g>
            );
          })}
          <text x="320" y="274" textAnchor="middle" fill="currentColor">
            w (%)
          </text>
          <polyline
            points={path(lab.points)}
            fill="none"
            stroke="currentColor"
            strokeDasharray="5 4"
          />
          {lab.fit && (
            <polyline
              points={path(lab.fit.curve)}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={3}
            />
          )}
          {lab.points.map((p, j) => (
            <circle
              key={j}
              cx={x(p.w)}
              cy={y(p.dry)}
              r={p === point ? 6 : 4}
              fill="currentColor"
              onClick={() => select(j)}
            >
              <title>
                {f(p.w)}% · {f(p.dry)} kg/m³
              </title>
            </circle>
          ))}
          {peak && (
            <g
              transform={"translate(" + x(peak.w) + " " + y(peak.dry) + ")"}
              stroke="var(--accent)"
              fill="none"
              strokeWidth="2"
            >
              <path d="M0 -10L10 0L0 10L-10 0Z" />
              <title>
                OMC {f(peak.w)}% · MDD {f(peak.dry)} kg/m³
              </title>
            </g>
          )}
        </svg>
      )}
      {point && (
        <label>
          {t("نقطة القياس", "Measurement")} · {f(point.w)}% · {f(point.dry)}{" "}
          kg/m³
          <input
            type="range"
            min="0"
            max={lab.points.length - 1}
            value={Math.min(i, lab.points.length - 1)}
            onChange={(e) => select(+e.target.value)}
          />
        </label>
      )}
      {!peak && (
        <p>
          {t(
            "لا تتوفر قمة محددة. أدخل النتيجة المختبرية أو نقاطاً تحيط بالقمة.",
            "No peak identified. Supply laboratory results or points bracketing a peak.",
          )}
        </p>
      )}
      <p>
        {t(
          "الدوائر للقياسات، والمعيّن للقمة قبل التصحيح. الخط المتصل ملاءمة ضمن مجال النقاط المجاورة فقط.",
          "Circles mark readings and the diamond marks the uncorrected peak. The solid fit spans only the neighbouring points.",
        )}
      </p>
      <Table
        heads={[
          "MDD kg/m³",
          "OMC %",
          t("المعتمدة للحساب كغ/م³", "Calculation density kg/m³"),
          t("المثلى للحساب %", "Calculation OMC %"),
        ]}
        rows={[
          [lab.rawMaximum, lab.rawOptimum, lab.maximum, lab.optimum].map(f),
        ]}
      />
      <Equations rows={lab.trace} t={t} />
    </>
  );
}
export function Equipment({
  p,
  patch,
  t,
}: {
  p: CompactionPlan;
  patch: (v: Partial<CompactionPlan>) => void;
  t: T;
}) {
  const rollers = Object.fromEntries([
    ["", "—"],
    ...p.rollers.map((r) => [r.id, r.id]),
  ]);
  const assignment = (): RollerAssignment => ({ rollerId: "", area: "" });
  return (
    <>
      <p>
        {t(
          "الحادلة الواحدة تغطي كامل الطبقة تلقائياً. عند تعدد المعدات وزّع مساحة كل طبقة دون تداخل. المدة تفترض التشغيل المتوازي داخل الطبقة والتتابع بين الطبقات. عدد المرور ليس ضماناً للقبول.",
          "One roller covers each lift by default. For multiple machines allocate disjoint areas per lift. Time assumes parallel work within sequential lifts. Pass count does not establish acceptance.",
        )}
      </p>
      {p.rollers.map((m, i) => {
        const field = inputs(m, (v) =>
          patch({ rollers: replace(p.rollers, i, v) }),
        );
        return (
          <fieldset key={i}>
            <legend>{m.id}</legend>
            <div className="scFields">
              {field("id", t("معرف الحادلة", "Roller ID"))}
              {field("type", t("نوع الحادلة", "Roller type"))}
              {field("width", t("العرض م", "Width m"))}
              {field("overlap", t("التداخل م", "Overlap m"))}
              {field("speedKmh", t("السرعة كم/ساعة", "Speed km/h"))}
              {field("passes", t("عدد المرور", "Passes"))}
              {field("efficiency", "η (0, 1]")}
              {field(
                "basis",
                t("سند الإعدادات والمرور", "Settings and pass basis"),
              )}
            </div>
            <Button
              variant="quiet"
              onClick={() =>
                patch({ rollers: p.rollers.filter((v) => v !== m) })
              }
            >
              {t("حذف الحادلة", "Remove roller")}
            </Button>
          </fieldset>
        );
      })}
      <Button
        variant="outline"
        onClick={() =>
          patch({
            rollers: [
              ...p.rollers,
              {
                id: "",
                type: "",
                width: "",
                overlap: "",
                speedKmh: "",
                efficiency: "",
                passes: "",
                basis: "",
              },
            ],
          })
        }
      >
        {t("إضافة حادلة", "Add roller")}
      </Button>
      {p.work.map((w, i) => {
        const update = (assignments: RollerAssignment[]) =>
          patch({ work: replace(p.work, i, { ...w, assignments }) });
        return (
          <fieldset key={i}>
            <legend>{t("توزيع العمل", "Allocation")}</legend>
            {inputs(w, (v) => patch({ work: replace(p.work, i, v) }))(
              "layer",
              t("رقم الطبقة", "Lift number"),
            )}
            {w.assignments.map((a, j) => {
              const field = inputs(a, (v) =>
                update(replace(w.assignments, j, v)),
              );
              return (
                <div key={j} className="scFields">
                  {field("rollerId", t("الحادلة", "Roller"), rollers)}
                  {field("area", t("المساحة م²", "Area m²"))}
                  {field(
                    "passes",
                    t("مرور بديل اختياري", "Optional pass override"),
                  )}
                  <Button
                    variant="quiet"
                    onClick={() => update(w.assignments.filter((v) => v !== a))}
                  >
                    {t("حذف التخصيص", "Remove allocation")}
                  </Button>
                </div>
              );
            })}
            <Button
              variant="outline"
              onClick={() => update([...w.assignments, assignment()])}
            >
              {t("إضافة تخصيص", "Add allocation")}
            </Button>
            <Button
              variant="quiet"
              onClick={() => patch({ work: p.work.filter((v) => v !== w) })}
            >
              {t("حذف التوزيع", "Remove distribution")}
            </Button>
          </fieldset>
        );
      })}
      {p.rollers.length > 0 && (
        <Button
          variant="outline"
          onClick={() =>
            patch({
              work: [...p.work, { layer: "", assignments: [assignment()] }],
            })
          }
        >
          {t("توزيع معدات طبقة", "Allocate lift machines")}
        </Button>
      )}
    </>
  );
}
export function LayerTable({
  result: r,
  t,
}: {
  result: ReturnType<typeof compactionPlan>;
  t: T;
}) {
  const [page, setPage] = useState(0);
  const last = Math.max(0, Math.ceil(r.layers.length / 30) - 1),
    n = Math.min(last, page),
    rows = r.layers.slice(n * 30, n * 30 + 30);
  return (
    <>
      <h3>{t("جدول الطبقات والإنتاجية", "Lifts and productivity")}</h3>
      {last > 0 && (
        <div className="scFlex">
          <Button disabled={!n} onClick={() => setPage(n - 1)}>
            {t("السابق", "Previous")}
          </Button>
          {n + 1} / {last + 1}
          <Button disabled={n === last} onClick={() => setPage(n + 1)}>
            {t("التالي", "Next")}
          </Button>
        </div>
      )}
      <Table
        heads={[
          "#",
          t("من م", "From m"),
          t("إلى م", "To m"),
          t("محدولة م", "Compacted m"),
          t("فرش م", "Spread m"),
          t("محدول م³", "Compacted m³"),
          t("مفكك م³", "Loose m³"),
          "kg",
          t("ماء م³", "Water m³"),
          "h",
          t("الحالة", "Status"),
        ]}
        rows={rows.map((l) => [
          l.id,
          ...[
            l.lower,
            l.upper,
            l.thickness,
            l.spread,
            l.volume,
            l.looseVolume,
            l.mass,
            l.waterVolume,
            l.parallelHours,
          ].map(f),
          status(l.status, t),
        ])}
      />
      <Table
        heads={[
          "#",
          t("الحادلة", "Roller"),
          t("المرور", "Passes"),
          t("عرض فعلي م", "Effective m"),
          "m²",
          "m³",
          "m²/h",
          "m³/h",
          "h",
        ]}
        rows={rows.flatMap((l) =>
          l.production.map((m) => [
            l.id,
            m.rollerId,
            ...[
              m.passes,
              m.effectiveWidth,
              m.area,
              m.volume,
              m.areaRate,
              m.volumeRate,
              m.hours,
            ].map(f),
          ]),
        )}
      />
      <Table
        heads={[t("المعدة", "Machine"), "Σ m²", "Σ m³", "Σ h"]}
        rows={r.machinesTotal.map((m) => [
          m.id,
          f(m.area),
          f(m.volume),
          f(m.hours),
        ])}
      />
      <Equations
        t={t}
        rows={[
          ...r.trace,
          ...rows.flatMap((l) =>
            [...l.trace, ...l.production.flatMap((v) => v.trace)].map(
              (s) => "#" + l.id + " · " + s,
            ),
          ),
        ]}
      />
    </>
  );
}
