import { Estimate } from "./Estimate.tsx";
import { useMemo, useState } from "react";
import { Button, Card } from "@bunyan/ui";
import {
  compactionBalance,
  compactionPlan,
  compactionQuality,
  compactionEntry,
  compactionReferences as refs,
  proctorCurve,
  soilStates,
  sum,
  type CompactionPayment,
  type CompactionPlan,
  type FieldReading,
  type SoilBalanceInput,
  type Num,
} from "@bunyan/clearing";
import { Field, Table, tick } from "./controls.tsx";
import { attempt, show as f, set, useSheet, type T } from "./state.ts";
import {
  evidence,
  inputs,
  replace,
  status,
  Reading,
  RecordFields,
  Laboratory,
  TestFields,
} from "./compaction/Inputs.tsx";
import {
  Volumes,
  ProctorChart,
  LayerTable,
  Equipment,
  Equations,
  names,
} from "./compaction/Outputs.tsx";

const payment = (): CompactionPayment => ({
  line: {
    id: "",
    unit: "m3",
    planned: "",
    actual: "",
    accepted: "",
    approval: "",
    contract: "",
    exception: "",
  },
  layers: [],
  related: [],
  scope: "included",
  scopeEvidence: evidence(),
});
const initial = (): CompactionPlan => ({
  zone: "",
  lot: "",
  soil: "",
  classification: "",
  source: "",
  project: "civil",
  references: [evidence(refs.civil)],
  balance: { states: {} },
  lift: "",
  lab: {
    id: "",
    lot: "",
    method: "standard",
    fraction: "whole",
    mode: "laboratory",
    points: [],
    reference: evidence(),
  },
  limits: { required: "", reference: evidence() },
  tests: [],
  rollers: [],
  work: [],
});
let draft = initial(),
  bill = payment();
function sample(p: CompactionPlan): FieldReading {
  return {
    id: "",
    date: "",
    location: "",
    layer: "",
    lot: p.lot,
    labId: p.lab.id,
    method: "sandCone",
    reference: evidence(),
    fraction: "whole",
    measurement: {},
  };
}
function list(v: string[], key: string, on: boolean) {
  return on ? [...new Set([...v, key])] : v.filter((id) => id !== key);
}
function FieldResults({
  p,
  patch,
  t,
}: {
  p: CompactionPlan;
  patch: (v: Partial<CompactionPlan>) => void;
  t: T;
}) {
  const rows = p.tests.map((r) =>
    attempt(() => compactionQuality(p.lab, p.limits, [r]).tests[0]!, t),
  );
  return (
    <>
      <p>
        {t(
          "اربط كل فحص بطبقة ودفعة وتقرير مختبر مطابق. يلزم توثيق طريقة المختبر والفحص وحدود القبول.",
          "Match the lift, lot and laboratory report. Document the laboratory method, field method and limits.",
        )}
      </p>
      {p.tests.map((r, i) => {
        const a = rows[i]!,
          v = a.value;
        return (
          <fieldset key={i}>
            <legend>
              {r.id || "#" + (i + 1)} · {status(v?.status, t)}
            </legend>
            <TestFields
              r={r}
              edit={(value) => patch({ tests: replace(p.tests, i, value) })}
              t={t}
            />
            {a.error && (
              <p role="status" className="scError">
                {a.error}
              </p>
            )}
            {v && !v.same && (
              <p>
                {t(
                  "وحّد أساس الحبيبات في المختبر والموقع قبل المقارنة.",
                  "Match laboratory and field fractions before comparison.",
                )}
              </p>
            )}
            {v && !v.evidence && (
              <p>
                {t(
                  "بيانات التوثيق أو الموقع أو التاريخ غير مكتملة.",
                  "Evidence, location or date incomplete.",
                )}
              </p>
            )}
            {v && <Equations rows={v.trace} t={t} />}
            <Button
              variant="quiet"
              onClick={() => patch({ tests: p.tests.filter((q) => q !== r) })}
            >
              {t("حذف الفحص", "Remove test")}
            </Button>
          </fieldset>
        );
      })}
      <Button onClick={() => patch({ tests: [...p.tests, sample(p)] })}>
        {t("إضافة فحص ميداني", "Add field test")}
      </Button>
      <Table
        heads={[
          "ID",
          t("الموقع", "Location"),
          t("الطبقة", "Lift"),
          t("الدفعة", "Lot"),
          t("التاريخ", "Date"),
          "w %",
          "ρ dry",
          "RC %",
          t("الحالة", "Status"),
        ]}
        rows={p.tests.map((r, i) => {
          const v = rows[i]?.value;
          return [
            r.id,
            r.location,
            r.layer,
            r.lot,
            r.date,
            f(v?.adjusted?.w),
            f(v?.adjusted?.dry),
            f(v?.rc),
            status(v?.status, t),
          ];
        })}
      />
    </>
  );
}
export default function Compaction({ t }: { t: T }) {
  const [p, render] = useState(draft),
    [b, invoice] = useState(bill),
    [tab, select] = useState(0),
    [message, msg] = useState("");
  const sheet = useSheet();
  function pay(v: Partial<CompactionPayment>) {
    bill = { ...b, ...v };
    invoice(bill);
    msg("");
  }
  function patch(v: Partial<CompactionPlan>) {
    draft = { ...p, ...v };
    if (v.lot !== undefined) draft.lab = { ...draft.lab, lot: v.lot };
    if (
      v.zone !== undefined ||
      v.lot !== undefined ||
      v.project !== undefined
    ) {
      bill = payment();
      invoice(bill);
    } else if (b.layers.length)
      pay({
        layers: [],
        line: { ...b.line, planned: "", accepted: "", actual: "" },
      });
    render(draft);
    msg("");
  }
  const basic = inputs(p, patch);
  const balance = (v: Partial<SoilBalanceInput>) =>
    patch({ balance: { ...p.balance, ...v } });
  const field = inputs(p.balance, balance),
    limits = inputs(p.limits, (v) => patch({ limits: v }));
  const lab = useMemo(() => attempt(() => proctorCurve(p.lab), t), [p.lab, t]);
  const labTarget = useMemo(
    () => attempt(() => compactionQuality(p.lab, p.limits, []), t),
    [p.lab, p.limits, t],
  );
  const soil = useMemo(
    () =>
      attempt(() => compactionBalance(p.balance, labTarget.value?.target), t),
    [p.balance, labTarget.value, t],
  );
  const calculation = useMemo(
    () => attempt(() => compactionPlan(p), t),
    [p, t],
  );
  const r = calculation.value,
    g = soil.value;
  const selected = r?.layers.filter((l) => b.layers.includes(l.id)) ?? [];
  const volume = sum(selected.map((l) => l.volume));
  const line = inputs(b.line, (v) => pay({ line: v }));
  function submit() {
    const saved = attempt(
      () =>
        compactionEntry(
          p,
          b,
          [...sheet.fillLines, ...sheet.compactionLines],
          [
            ...sheet.lines,
            ...sheet.soilLines,
            ...sheet.bulkLines,
            ...sheet.raftLines,
            ...sheet.trenchLines,
            ...sheet.footingLines,
            ...sheet.stripLines,
          ].map((l) => l.id),
        ),
      t,
    );
    if (!saved.value) return msg(saved.error);
    set({
      compactionLines: [
        ...sheet.compactionLines,
        {
          ...saved.value,
          engineering:
            saved.value.unit === "m3"
              ? saved.value.engineeringVolume.toFixed()
              : saved.value.unit === "m2"
                ? saved.value.areaPerLift?.toFixed()
                : undefined,
        },
      ],
    });
    bill = payment();
    invoice(bill);
    msg(t("نُقلت الطبقات المقبولة", "Accepted lifts transferred"));
  }
  const stats: [string, Num | null | undefined, string][] = [
    [t("الحجم الطبيعي", "Bank volume"), g?.states.bank.volume, "m³"],
    [t("الحجم المفكك", "Loose volume"), g?.states.loose.volume, "m³"],
    [t("الحجم المحدول", "Compacted volume"), g?.states.compacted.volume, "m³"],
    [t("الكتلة الجافة", "Dry mass"), g?.mass, "kg"],
    [t("الانتفاخ", "Swell"), g?.swell, "%"],
    [t("الانكماش", "Shrinkage"), g?.shrink, "%"],
    [t("النقص من المفكك", "Loose reduction"), g?.reduction, "%"],
    [t("الجافة العظمى", "Maximum dry"), lab.value?.maximum, "kg/m³"],
    [t("الرطوبة المثلى", "Optimum moisture"), lab.value?.optimum, "%"],
    [t("الجافة المستهدفة", "Target dry"), labTarget.value?.target, "kg/m³"],
    [t("الطبقات", "Lifts"), r?.count, ""],
    [t("سماكة الأخيرة", "Last thickness"), r?.last, "m"],
    [t("كتلة الماء", "Water mass"), g?.water?.water, "kg"],
    [t("حجم الماء", "Water volume"), g?.water?.waterVolume, "m³"],
    [t("ساعات المعدات", "Machine hours"), r?.machineHours, "h"],
    [t("مدة الحدل", "Elapsed rolling"), r?.sequentialLiftHours, "h"],
  ];
  const error =
    tab === 0
      ? soil.error
      : tab === 1
        ? labTarget.error
        : tab >= 3
          ? calculation.error
          : "";
  const tabs = [
    t("التربة والحجوم", "Soil & volumes"),
    t("مختبر بروكتور", "Proctor lab"),
    t("الفحوصات الميدانية", "Field tests"),
    t("الطبقات والحادلات", "Lifts & rollers"),
    t("المراجع والكيل", "References & BOQ"),
  ];
  return (
    <div className="sc">
      <div className="scTitle">
        <span>02 · {t("الأعمال الترابية", "Earthworks")}</span>
        <h2>
          {t(
            "حدل التربة والانتفاخ والانكماش",
            "Soil compaction, swell & shrinkage",
          )}
        </h2>
        <p>
          {t(
            "دفعة واحدة متجانسة بكتلة جافة ومساحة ثابتتين. لا يشمل الحصر الهبوط أو الانضغاط طويل الأمد. تُمسح الجلسة عند إعادة التحميل.",
            "One uniform lot at fixed dry mass and area. Settlement and long-term consolidation are outside scope. Reload clears the session.",
          )}
        </p>
      </div>
      <div className="scLayout">
        <Card className="card scBody">
          <div className="scTabs">
            {tabs.map((label, i) => (
              <button
                key={i}
                aria-pressed={i === tab}
                onClick={() => {
                  select(i);
                  msg("");
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 0 && (
            <>
              {sheet.fillLines.length > 0 && (
                <Field
                  label={t(
                    "ربط منطقة من بنود الردم أو السبيس",
                    "Link a fill or subbase zone",
                  )}
                  value=""
                  options={{
                    "": "—",
                    ...Object.fromEntries(
                      sheet.fillLines.flatMap((l) =>
                        l.zones.map((id) => [id, l.id + " · " + id]),
                      ),
                    ),
                  }}
                  change={(zone) => {
                    if (!zone) return;
                    patch({ zone });
                    bill = {
                      ...payment(),
                      related: sheet.fillLines
                        .filter((l) => l.zones.includes(zone))
                        .map((l) => l.id),
                    };
                    invoice(bill);
                  }}
                />
              )}
              <div className="scFields">
                {basic("zone", "Zone ID")}
                {basic("lot", t("رقم الدفعة", "Lot ID"))}
                {basic("project", t("نوع المشروع", "Project"), {
                  civil: t("أعمال مدنية", "Civil"),
                  roads: t("طرق وجسور", "Roads and bridges"),
                  other: t("أخرى", "Other"),
                })}
                {basic("soil", t("نوع التربة", "Soil type"))}
                {basic("classification", t("التصنيف", "Classification"))}
                {basic("source", t("مصدر التربة", "Soil source"))}
                {field("area", t("مساحة الردم م²", "Fill area m²"))}
                {field("height", t("ارتفاع الردم م", "Fill height m"))}
                {basic(
                  "lift",
                  t("سماكة الطبقة المحدولة م", "Compacted lift m"),
                )}
              </div>
              <p>
                {t(
                  "أدخل القيم المعلومة فقط. تُستنتج القيم الأخرى باتزان الكتلة. لتحديد حجم الردم استخدم المساحة والارتفاع أو أدخل الحجم المحدول مباشرة.",
                  "Enter known quantities only. The engine derives remaining values by mass balance. Use area and height or enter compacted volume directly.",
                )}
              </p>
              <div className="scFields">
                {field(
                  "dryKg",
                  t("الكتلة الجافة الكلية كغ", "Total dry mass kg"),
                )}
                {field("swellFactor", "K swell")}
                {field("shrinkFactor", "K shrink")}
              </div>
              {tick(
                t(
                  "استخدام الكثافة المستهدفة من بروكتور للحالة المحدولة",
                  "Use Proctor target as compacted density",
                ),
                !!p.balance.useTargetDensity,
                (useTargetDensity) => balance({ useTargetDensity }),
              )}
              <p>
                {t(
                  "أدخل الرطوبة الطبيعية في الحالة الطبيعية، ورطوبة الفرش الفعلية في قسم تعديل الرطوبة.",
                  "Record natural moisture under Bank and actual placement moisture under Moisture conditioning.",
                )}
              </p>
              {soilStates.map((k) => {
                const row = p.balance.states[k] ?? {};
                const edit = (v: typeof row) =>
                  balance({ states: { ...p.balance.states, [k]: v } });
                return (
                  <fieldset key={k}>
                    <legend>{names(t)[k]}</legend>
                    {inputs(row, edit)("volume", t("الحجم م³", "Volume m³"))}
                    <Reading r={row} edit={edit} t={t} />
                  </fieldset>
                );
              })}
              <h3>{t("تعديل الرطوبة قبل الحدل", "Moisture conditioning")}</h3>
              <div className="scFields">
                {field(
                  "actualMoisture",
                  t("الرطوبة الفعلية قبل الرش %", "Actual before watering %"),
                )}
                {field(
                  "targetMoisture",
                  t("الرطوبة المستهدفة %", "Target moisture %"),
                )}
                {field(
                  "waterDensity",
                  t("كثافة الماء كغ/م³", "Water density kg/m³"),
                )}
              </div>
              {g && <Volumes b={g} t={t} />}
            </>
          )}
          {tab === 1 && (
            <>
              <Laboratory lab={p.lab} edit={(v) => patch({ lab: v })} t={t} />
              {lab.value && <ProctorChart lab={lab.value} t={t} />}
              <h3>
                {t("حدود القبول التعاقدية", "Contract acceptance limits")}
              </h3>
              <div className="scFields">
                {limits("required", t("الحدل المطلوب %", "Required RC %"))}
                {limits("minMoisture", t("أدنى رطوبة %", "Minimum moisture %"))}
                {limits("maxMoisture", t("أعلى رطوبة %", "Maximum moisture %"))}
              </div>
              <RecordFields
                title={t("سند حدود القبول", "Limits evidence")}
                r={p.limits.reference}
                edit={(reference) =>
                  patch({ limits: { ...p.limits, reference } })
                }
                t={t}
              />
            </>
          )}
          {tab === 2 && <FieldResults p={p} patch={patch} t={t} />}
          {tab === 3 && (
            <>
              <Equipment p={p} patch={patch} t={t} />
              {r && <LayerTable result={r} t={t} />}
            </>
          )}
          {tab === 4 && (
            <>
              <p>
                {t(
                  "يُسجّل التحقق وفق وثائقك. لا يُلزم أي مرجع دولي ما لم يعتمده المشروع. افصل الحدل عن سعر الردم أو السبيس بسند صريح.",
                  "Record verification from project documents. International methods require project adoption. Separate payment for compaction requires evidence.",
                )}
              </p>
              {p.references.map((ref, i) => (
                <div key={i}>
                  <RecordFields
                    title={t("مرجع المشروع", "Project reference")}
                    r={ref}
                    edit={(v) =>
                      patch({ references: replace(p.references, i, v) })
                    }
                    t={t}
                    options={
                      p.project === "roads"
                        ? [refs.civil, refs.roads]
                        : [refs.civil]
                    }
                  />
                  {p.references.length > 1 && (
                    <Button
                      variant="quiet"
                      onClick={() =>
                        patch({
                          references: p.references.filter((a) => a !== ref),
                        })
                      }
                    >
                      {t("حذف المرجع", "Remove reference")}
                    </Button>
                  )}
                </div>
              ))}
              <Button
                variant="outline"
                onClick={() =>
                  patch({ references: [...p.references, evidence()] })
                }
              >
                {t("إضافة مرجع", "Add reference")}
              </Button>
              <h3>
                {t("بنود الردم والسبيس المرتبطة", "Related fill and subbase")}
              </h3>
              {sheet.fillLines.length ? (
                sheet.fillLines.map((a) => (
                  <div key={a.id}>
                    {tick(
                      a.id + " · " + a.zones.join(", "),
                      b.related.includes(a.id),
                      (on) => pay({ related: list(b.related, a.id, on) }),
                    )}
                  </div>
                ))
              ) : (
                <p>
                  {t(
                    "لا توجد بنود ردم منقولة في هذه الجلسة.",
                    "No fill entries in this session.",
                  )}
                </p>
              )}
              <Field
                label={t("نطاق الحدل", "Compaction scope")}
                value={b.scope}
                options={{
                  included: t("مشمول في بند آخر", "Included elsewhere"),
                  independent: t("بند مستقل", "Independent"),
                }}
                change={(scope) =>
                  pay({
                    scope: scope as CompactionPayment["scope"],
                    scopeEvidence: evidence(),
                  })
                }
              />
              <RecordFields
                title={t("سند نطاق الدفع", "Payment scope evidence")}
                r={b.scopeEvidence}
                edit={(scopeEvidence) => pay({ scopeEvidence })}
                t={t}
              />
              <h3>{t("الطبقات المطابقة المتاحة", "Eligible passing lifts")}</h3>
              {r && (
                <div className="scFlex">
                  {r.layers
                    .filter(
                      (l) =>
                        l.status === "pass" &&
                        !sheet.compactionLines.some(
                          (a) =>
                            a.zones.includes(p.zone) &&
                            JSON.parse(a.audit).layers.includes(l.id),
                        ),
                    )
                    .map((l) => (
                      <div key={l.id}>
                        {tick(
                          "#" + l.id + " · " + f(l.volume) + " m³",
                          b.layers.includes(l.id),
                          (on) =>
                            pay({
                              layers: list(b.layers, l.id, on),
                              line: {
                                ...b.line,
                                planned: "",
                                actual: "",
                                accepted: "",
                              },
                            }),
                        )}
                      </div>
                    ))}
                </div>
              )}
              {!b.layers.length && (
                <p>
                  {t(
                    "اختر طبقات مطابقة غير منقولة. يتطلب قبولها فحوصات موثقة.",
                    "Select unbilled passing lifts. Documented tests are required.",
                  )}
                </p>
              )}
              <div className="scFields">
                {line("id", "Item ID")}
                <Field
                  label={t("وحدة العقد", "Contract unit")}
                  options={{ m3: "m³", m2: "m²", ls: t("مقطوعية", "Lump sum") }}
                  value={b.line.unit}
                  change={(unit) => pay({ line: { ...payment().line, unit } })}
                />
                {line("planned", t("المخطط", "Planned"))}
                {line("actual", t("المنفذ", "Executed"))}
                {line("accepted", t("المقبول", "Accepted"))}
                {line("contract", t("فقرة العقد", "Contract clause"))}
                {line("approval", t("اعتماد المشرف", "Engineer approval"))}
                {line(
                  "exception",
                  t("سند الاستثناء عند الشمول", "Exception if included"),
                )}
              </div>
              {b.line.unit === "m3" && selected.length > 0 && (
                <Button
                  variant="outline"
                  onClick={() =>
                    pay({ line: { ...b.line, planned: volume.toFixed() } })
                  }
                >
                  {t("نسخ المخطط", "Copy planned")} · {f(volume)} m³
                </Button>
              )}
              <Button onClick={submit}>
                {t("نقل المقبول إلى BOQ", "Transfer accepted to BOQ")}
              </Button>
              <p role="status">{message}</p>
              <a href="#/boq">{t("فتح جدول الكميات", "View BOQ")}</a>
              <Button
                variant="quiet"
                onClick={() => {
                  if (
                    !window.confirm(
                      t(
                        "مسح مدخلات الدفعة الحالية؟ تبقى البنود المنقولة في الجدول.",
                        "Clear the current lot inputs? Transferred items remain in BOQ.",
                      ),
                    )
                  )
                    return;
                  draft = initial();
                  bill = payment();
                  invoice(bill);
                  render(draft);
                  select(0);
                  msg("");
                }}
              >
                {t(
                  "بدء دفعة جديدة ومسح المدخلات",
                  "Start new lot and clear inputs",
                )}
              </Button>
            </>
          )}
          {error && (
            <p role="status" className="scError">
              {error}
            </p>
          )}
        </Card>
        <Card className="card scStats">
          <h2>{t("نتائج الدفعة", "Lot results")}</h2>
          <Estimate
            t={t}
            path="compaction"
            net={selected.length ? volume : g?.states.compacted.volume}
            inputs={{ p, layers: b.layers }}
            id={b.line.id}
            assign={(id) => pay({ line: { ...b.line, id } })}
          />
          <strong>{status(r?.status, t)}</strong>
          <dl aria-live="polite">
            {stats.map(([label, v, u]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd dir="ltr">
                  {f(v)} {u}
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}
