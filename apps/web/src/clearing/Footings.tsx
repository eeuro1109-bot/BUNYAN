import { Estimate } from "./Estimate.tsx";
import { useMemo, useState } from "react";
import { Button, Card } from "@bunyan/ui";
import {
  footing,
  stripFootings,
  raftExcavation,
  checkBulkOverlap,
  trenchExcavation,
  type Prior,
  stratum,
  excavate,
  excavationHaul,
  soilTruck,
  approve,
  num,
  requireValue,
  D,
  type Footing,
  type Num,
} from "@bunyan/clearing";
import { Field, Table, tick } from "./controls.tsx";
import { useSheet, set, blank, attempt, show as f, type T } from "./state.ts";
import "./style.css";
import { TrenchFields, PipelineViews } from "./Trench.tsx";
import { RaftFields, RaftViews } from "./Raft.tsx";
import { Stations, StripViews } from "./StripViews.tsx";

type Model = ReturnType<typeof excavate>["models"][number];
const dim = (b: Num[], i = 0) => b[i]!.add(b[i + 1]!);
const size = (b: Num[]) => f(dim(b)) + " × " + f(dim(b, 2));
const plot = (x: Num) => x.toNumber();
function Views({ m, t }: { m: Model; t: T }) {
  const [axis, select] = useState(0);
  const scale = 200 / Math.max(plot(dim(m.top)), plot(dim(m.top, 2)));
  const sx = 20 + plot(m.top[0]!) * scale,
    sy = 18 + plot(m.top[3]!) * scale;
  const k = Math.min(200 / plot(dim(m.top, axis)), 178 / plot(m.h));
  const cx = 20 + plot(m.top[axis]!) * k;
  const x = (b: Num[], right = false) =>
    cx + (right ? 1 : -1) * plot(b[axis + (right ? 1 : 0)]!) * k;
  const y = (z: Num) => 200 - plot(z) * k;
  const edge = (right: boolean) =>
    m.segments.flatMap((s) => [
      [x(s.base, right), y(s.low)],
      [x(s.top, right), y(s.high)],
    ]);
  return (
    <>
      <div className="scFlex">
        <strong>
          {m.f.id} · {t("المسقط والمقطع", "Plan & section")}
        </strong>
        <Button variant="quiet" onClick={() => select(axis ? 0 : 2)}>
          {axis
            ? t("عرض الطولي", "Longitudinal")
            : t("عرض العرضي", "Transverse")}
        </Button>
      </div>
      <div className="scFields" dir="ltr">
        <svg
          viewBox="0 0 240 250"
          role="img"
          aria-label={t("مسقط الحفر", "Excavation plan")}
        >
          {[m.top, m.base, m.core].map((b, i) => (
            <rect
              key={i}
              x={sx - plot(b[0]!) * scale}
              y={sy - plot(b[3]!) * scale}
              width={plot(dim(b)) * scale}
              height={plot(dim(b, 2)) * scale}
              stroke="currentColor"
              fill={i === 2 ? "var(--soft)" : "none"}
              strokeDasharray={i === 1 ? "4 3" : undefined}
            />
          ))}
          <path
            d={axis ? "M" + sx + " 8V228" : "M8 " + sy + "H232"}
            stroke="var(--accent)"
            strokeDasharray="5 3"
          />
          <text
            x="120"
            y="244"
            textAnchor="middle"
            fill="currentColor"
            fontSize="11"
          >
            {size(m.top)} m
          </text>
        </svg>
        <svg
          viewBox="0 0 240 250"
          role="img"
          aria-label={t("مقطع رأسي", "Vertical section")}
        >
          <polygon
            points={[...edge(false), ...edge(true).reverse()].join(" ")}
            stroke="currentColor"
            fill="var(--soft)"
          />
          {m.slices.map((s, i) => (
            <line
              key={i}
              x1={x(s.base)}
              x2={x(s.base, true)}
              y1={y(s.low)}
              y2={y(s.low)}
              stroke="currentColor"
              opacity=".55"
            />
          ))}
          {m.wet?.gt(0) && (
            <line
              x1="10"
              x2="230"
              y1={y(m.wet)}
              y2={y(m.wet)}
              stroke="var(--accent)"
              strokeWidth="2"
              strokeDasharray="5 3"
            />
          )}
          <text
            x="120"
            y="222"
            textAnchor="middle"
            fill="currentColor"
            fontSize="11"
          >
            {axis ? "W" : "L"} = {f(dim(m.base, axis))} m · H = {f(m.h)} m
          </text>
        </svg>
      </div>
    </>
  );
}

let seq = 1;
const newLine = () => ({ ...blank, unit: "m3" });
const initial = {
  forms: [footing("F01")],
  mapped: false,
  confirmed: false,
  transport: false,
  truck: soilTruck(),
  line: newLine(),
  actual: "",
  scope: { fill: "", support: "", water: "", haul: "" },
  ref: "civil",
  number: "300",
  edition: "",
  source: "",
  clause: "",
  status: "review",
};
type Draft = typeof initial;
const drafts = {
  isolated: initial,
  trench: { ...initial, mapped: true, forms: [footing("P01")] },
  raft: { ...initial, mapped: true, forms: [footing("R01")] },
  strip: { ...initial, mapped: true, forms: [footing("S01")] },
};
export default function Footings({
  t,
  strip = false,
  raft = false,
  trench = false,
}: {
  t: T;
  strip?: boolean;
  raft?: boolean;
  trench?: boolean;
}) {
  const kind = trench ? "trench" : raft ? "raft" : strip ? "strip" : "isolated";
  const [s, render] = useState(drafts[kind]),
    [tab, select] = useState(0),
    [message, msg] = useState("");
  const {
    lines,
    soilLines,
    footingLines,
    stripLines,
    raftLines,
    trenchLines,
    bulkLines,
    fillLines,
    compactionLines,
  } = useSheet();
  const { forms, mapped, line } = s;
  const [separateBulk, confirmBulk] = useState(false);
  const located = raft
    ? forms.every((v) => v.outline === "polygon" || !!(v.cx && v.cy))
    : mapped;
  const verifyBulk =
    bulkLines.length > 0 &&
    (!located || bulkLines.some((l) => !JSON.parse(l.audit).mapped));
  function change(p: Partial<Draft>) {
    const draft = { ...s, ...p };
    if (p.forms || p.mapped !== undefined) {
      confirmBulk(false);
      draft.confirmed = false;
      draft.actual = "";
      draft.line = newLine();
    }
    if (
      trench &&
      p.forms &&
      p.forms.some((v, i) => v.pipeline.network !== forms[i]?.pipeline.network)
    ) {
      draft.ref = "civil";
      draft.number = "300";
      draft.clause = draft.edition = draft.source = "";
      draft.status = "review";
    }
    drafts[kind] = draft;
    render(draft);
    msg("");
  }
  const prior = (items: typeof footingLines) =>
    items.map((l) => JSON.parse(l.audit) as Prior);
  const unmapped = [...stripLines, ...footingLines, ...raftLines].some(
    (l) => !JSON.parse(l.audit).mapped,
  );
  const calc = useMemo(
    () =>
      attempt(() => {
        if (trench)
          return trenchExcavation(
            forms,
            prior(trenchLines).filter(
              (g) => !g.forms.some((v) => forms.some((x) => x.id === v.id)),
            ),
          );
        requireValue(
          forms.every(
            (v) =>
              !soilLines.some((l) => l.zones.includes(v.id.trim())) ||
              (v.strip && num(v.strip).gt(0)),
          ),
          "استبعد سماكة التربة السطحية المنقولة مسبقاً",
          "Exclude previously billed topsoil",
        );
        if (raft)
          return raftExcavation(
            forms,
            s.confirmed,
            prior(footingLines),
            prior(stripLines),
            prior(raftLines).filter(
              (g) => !g.forms.some((v) => forms.some((x) => x.id === v.id)),
            ),
          );
        if (strip) {
          const prior = footingLines.map((l) => JSON.parse(l.audit) as Prior);
          return stripFootings(forms, mapped, s.confirmed, prior);
        }
        return excavate(forms, mapped, s.confirmed);
      }, t),
    [
      forms,
      mapped,
      s.confirmed,
      t,
      soilLines,
      strip,
      footingLines,
      raft,
      stripLines,
      raftLines,
      trench,
      trenchLines,
    ],
  );
  const a = calc.value;
  const trenchResult = isTrench(a) ? a : null;
  function isTrench(
    value: unknown,
  ): value is ReturnType<typeof trenchExcavation> {
    return !!value && typeof value === "object" && "routes" in value;
  }
  const haul = attempt(
    () => (s.transport && a ? excavationHaul(a, s.truck) : undefined),
    t,
  );
  const actual = attempt(() => (s.actual ? num(s.actual, true) : null), t);
  const sides = [
    t("يسار", "Left"),
    t("يمين", "Right"),
    t("أمام", "Front"),
    t("خلف", "Back"),
  ];
  const methods = {
    machine: t("ميكانيكي", "Mechanical"),
    manual: t("يدوي", "Manual"),
  };
  const kinds = { soil: t("تربة", "Soil"), rock: t("صخر", "Rock") };
  const scopes: Record<string, string> = {
    ...(trench
      ? {
          bedding: t("الفرشة", "Bedding"),
          sand: t("الإحاطة الرملية", "Sand surround"),
          road: t("إعادة تأهيل الطرق", "Road reinstatement"),
        }
      : {}),
    fill: t("الردم", "Backfill"),
    support: t("التدعيم", "Shoring"),
    water: t("نزح المياه", "Dewatering"),
    haul: t("النقل", "Haulage"),
  };
  const unitNames = {
    m3: "m³",
    m2: "m²",
    lm: "m",
    ls: t("مقطوعية", "LS"),
    each: t("عدد", "Each"),
    t: "t",
  };
  const truckFields = {
    capacity: t("سعة الصندوق م³", "Truck volume m³"),
    payload: t("الحمولة الصافية طن", "Payload t"),
    eta: "η (0 < η ≤ 1)",
    distance: t("مسافة الذهاب كم", "One-way km"),
  };
  const refs = {
    number: t("رقم الوثيقة", "Document number"),
    edition: t("الإصدار", "Edition"),
    clause: t("الفقرة", "Clause"),
    source: t("المصدر", "Source"),
  };
  const pay = {
    id: "Item ID",
    planned: t("المخطط", "Planned"),
    actual: t("المنفذ بوحدة العقد", "Executed in contract units"),
    accepted: t("المقبول للدفع", "Accepted for payment"),
    contract: t("سند الكيل", "Measurement clause"),
    approval: t("سند قبول المشرف", "Approval ID"),
  };
  function transfer() {
    const result = attempt(() => {
      requireValue(
        a && a.bank.gt(0) && !actual.error,
        "أكمل بيانات الحفر",
        "Complete excavation inputs",
      );
      requireValue(
        Object.keys(scopes).every((k) =>
          Boolean((s.scope as Record<string, string>)[k]),
        ),
        "حدّد نطاق شمول البنود",
        "Define scope inclusions",
      );
      if (s.status === "verified")
        requireValue(
          Object.keys(refs).every((k) => s[k as keyof typeof refs].trim()),
          "أكمل سند التحقق",
          "Provide verification evidence",
        );
      const zones = forms.map((v) => v.id);
      requireValue(
        !(
          trench
            ? trenchLines
            : raft
              ? raftLines
              : strip
                ? stripLines
                : footingLines
        ).some((l) => l.zones.some((id) => zones.includes(id))),
        "منطقة منقولة مسبقاً",
        "Zone already billed",
      );
      if (!trench && !raft && raftLines.length) {
        for (const g of prior(raftLines)) {
          const current = [{ forms, mapped }];
          requireValue(
            mapped && g.mapped
              ? raftExcavation(
                  g.forms,
                  true,
                  strip ? [] : current,
                  strip ? current : [],
                  [],
                ).deducted.lte("1e-8")
              : s.confirmed,
            "تداخل مع حصيرة منقولة أو لم تؤكد الانفصال",
            "Overlap with billed raft or separation not confirmed",
          );
        }
      }
      if (!trench && !raft && !strip && stripLines.length) {
        for (const l of stripLines) {
          const prior = JSON.parse(l.audit) as Prior;
          requireValue(
            mapped && prior.mapped
              ? stripFootings(prior.forms, true, false, [
                  { forms, mapped },
                ]).isolatedCut.isZero()
              : s.confirmed,
            "يوجد تداخل مع حفر شريطي منقول أو لم تؤكد الانفصال",
            "Overlap with billed strip or separation not confirmed",
          );
        }
      }
      requireValue(
        !verifyBulk || separateBulk,
        "أكد انفصال الكمية عن الحفر العام",
        "Confirm separation from bulk excavation",
      );
      if (located && bulkLines.length)
        checkBulkOverlap(
          bulkLines.flatMap((l) => {
            const b = JSON.parse(l.audit);
            return b.mapped || b.grading ? b.cells : [];
          }),
          kind,
          trenchResult?.prepared ?? forms,
        );
      const item = approve(
        line,
        [],
        false,
        [
          ...lines,
          ...soilLines,
          ...footingLines,
          ...stripLines,
          ...raftLines,
          ...trenchLines,
          ...bulkLines,
          ...fillLines,
          ...compactionLines,
        ].map((x) => x.id),
      );
      if (s.actual && line.unit === "m3")
        requireValue(
          num(s.actual, true).eq(num(line.actual, true)),
          "وحّد الحجم المنفذ بالمتر المكعب",
          "Reconcile executed volumes",
        );
      return {
        ...item,
        engineering: line.unit === "m3" ? a.bank.toFixed() : undefined,
        before:
          line.unit === "m3" ? a.bank.plus(a.overlap).toFixed() : undefined,
        zones,
        basis: line.unit,
        audit: JSON.stringify(
          trenchResult
            ? { ...s, inputs: s.forms, forms: trenchResult.prepared }
            : raft
              ? {
                  ...s,
                  mapped: forms.every(
                    (v) => v.outline === "polygon" || !!(v.cx && v.cy),
                  ),
                }
              : s,
        ),
      };
    }, t);
    if (!result.value) return msg(result.error);
    set(
      trench
        ? { trenchLines: [...trenchLines, result.value] }
        : raft
          ? { raftLines: [...raftLines, result.value] }
          : strip
            ? { stripLines: [...stripLines, result.value] }
            : { footingLines: [...footingLines, result.value] },
    );
    msg(t("نُقلت الكمية المقبولة", "Accepted quantity transferred"));
  }
  const stats: [string, Num | null | undefined, string][] = [
    [
      t("النظري بلا عمل أو ميل", "Theoretical core"),
      a && "core" in a ? a.core : null,
      "m³",
    ],
    [
      t("مساحات العمل", "Working space"),
      a && "work" in a ? a.work : null,
      "m³",
    ],
    [t("الحجم الطبيعي الموحّد", "Net bank volume"), a?.bank, "m³"],
    [
      t("الميول والدرجات", "Slopes and steps"),
      a && "slopes" in a ? a.slopes : null,
      "m³",
    ],
    [t("التداخل المستبعد", "Overlap removed"), a?.overlap, "m³"],
    [kinds.soil, a?.soil, "m³"],
    [kinds.rock, a?.rock, "m³"],
    [t("الحجم المفكك", "Loose volume"), a?.loose, "m³"],
    [t("الكتلة", "Mass"), a?.tons, "t"],
    [t("المنفذ فعلياً", "As built"), actual.value, "m³"],
    [
      t("الحفر الزائد", "Overbreak"),
      a && actual.value ? D.max(0, actual.value.minus(a.bank)) : null,
      "m³",
    ],
    [t("النقلات", "Trips"), haul.value?.trips, ""],
    [t("المسافة المحملة", "Loaded distance"), haul.value?.km, "km"],
  ];
  if (trench) {
    const d = trenchResult;
    stats.splice(
      0,
      5,
      [t("الحجم الإجمالي", "Gross"), d?.raw, "m³"],
      [t("الاستقطاعات", "Deductions"), d?.overlap, "m³"],
      [t("الحفر النظري الصافي", "Net theoretical excavation"), d?.bank, "m³"],
      [t("طول المسارات", "Route length"), d?.length, "m"],
      [t("الجوانب المكشوفة", "Exposed sides"), d?.sides, "m²"],
      [t("النهايات", "Ends"), d?.ends, "m²"],
      [t("فوق المياه", "Above water"), d?.above, "m³"],
      [t("تحت المياه", "Below water"), d?.below, "m³"],
      [t("منسوب المياه مجهول", "Unknown water level"), d?.unknown, "m³"],
    );
  }
  if (raft) {
    const d = a && "zones" in a ? a : null;
    stats.splice(
      0,
      5,
      [t("إجمالي الحفر", "Gross"), d?.raw, "m³"],
      [t("خصم الحفر السابق", "Prior excavation"), d?.deducted, "m³"],
      [t("الطبيعي الصافي", "Net bank"), d?.bank, "m³"],
      [t("تداخل داخلي", "Internal overlap"), d?.overlap, "m³"],
      [t("منه حفر إضافي", "Of which extra"), d?.extra, "m³"],
      [t("الجوانب المكشوفة", "Exposed sides"), d?.sides, "m²"],
      [t("فوق المياه", "Above water"), d?.above, "m³"],
      [t("تحت المياه", "Below water"), d?.below, "m³"],
      [t("منسوب المياه مجهول", "Unknown water level"), d?.unknown, "m³"],
      [t("ردم السطح المستبعد", "Excluded surface fill"), d?.fill, "m³"],
    );
  }
  if (strip) {
    const d = a && "legs" in a ? a : null;
    stats.splice(
      0,
      5,
      [t("الإجمالي", "Gross"), d?.raw, "m³"],
      [t("تقاطع المسارات", "Route overlap"), d?.shared, "m³"],
      [t("الحجم الطبيعي الصافي", "Net bank volume"), d?.bank, "m³"],
      [t("خصم الأسس المنفصلة", "Isolated deductions"), d?.isolatedCut, "m³"],
      [t("الجوانب المكشوفة", "Exposed sides"), d?.sides, "m²"],
      [t("النهايات المكشوفة", "Exposed ends"), d?.ends, "m²"],
      [t("تربة يدوية", "Manual soil"), d?.manual, "m³"],
      [t("تربة ميكانيكية", "Mechanical soil"), d?.machine, "m³"],
    );
  }
  return (
    <div className="sc">
      <div className="scTitle">
        <span>02 · {t("الأعمال الترابية", "Earthworks")}</span>
        <h2>
          {trench
            ? t("حفريات الخنادق والأنابيب", "Trench & pipeline excavation")
            : raft
              ? t("حفريات الأسس الحصيرية", "Raft foundation excavation")
              : strip
                ? t("حفريات الأسس الشريطية", "Strip footing excavation")
                : t("حفريات الأسس المنفصلة", "Isolated footing excavation")}
        </h2>
        <p>
          {t(
            "الحصر لا يحدد سلامة الميول أو التدعيم. استخدم المخططات المعتمدة. تُفقد البيانات بإعادة التحميل.",
            "Use approved slopes and shoring designs. Quantities do not establish safety. Reload clears data.",
          )}
        </p>
      </div>
      <div className="scLayout">
        <Card className="card scBody">
          <div className="scTabs">
            {[
              trench
                ? t("الخنادق والأنابيب", "Trenches & pipes")
                : raft
                  ? t("الحصيرة والحفر الإضافي", "Raft & pits")
                  : strip
                    ? t("المسارات", "Routes")
                    : t("الأسس", "Footings"),
              t("الطبقات والنقل", "Layers & haulage"),
              t("الرسومات والحصر", "Drawings & quantities"),
              t("العقد والكيل", "Contract & BOQ"),
            ].map((label, i) => (
              <button
                key={i}
                aria-pressed={tab === i}
                onClick={() => select(i)}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 0 && !raft && !trench && (
            <>
              {tick(
                t(
                  "حساب الاتحاد الحجمي بالمواقع والمناسيب",
                  "Spatial union using positions and elevations",
                ),
                mapped,
                (mapped) => change({ mapped }),
              )}
              <p>
                {t(
                  "جميع الأبعاد بالمتر. أدخل صفاً لكل مجموعة متماثلة. استخدم الصفر صراحةً لأي مسافة عمل معدومة.",
                  "Metres throughout. One row per identical group. Enter zero explicitly for no clearance.",
                )}
              </p>
              {strip && (
                <p>
                  {t(
                    "للزوايا والتقاطعات استخدم الإحداثيات المترية بمرجع واحد. الحواف تنتهي عمودياً على محور كل وصلة. تُخصم الأسس المنفصلة ذات المواقع المنقولة إلى BOQ في الجلسة نفسها. الإدخال بالطول فقط للمسارات المستقلة.",
                    "Use projected coordinates in one datum for bends and intersections. Each leg ends perpendicular to its axis. Mapped isolated pits transferred to BOQ this session are deducted. Length only is for independent routes.",
                  )}
                </p>
              )}
              {mapped && !strip && (
                <p>
                  {t(
                    "مراكز العناصر بمحاور متوازية ونظام متري ومنسوب مرجعي مشترك. الاتجاه الموجب يميناً وخلفاً.",
                    "Aligned axes, projected metric centres and common datum. Positive directions are right and back.",
                  )}
                </p>
              )}
            </>
          )}
          {tab === 0 && trench && (
            <>
              <p>
                {t(
                  "الحصر لا يمثل تصميماً هيدروليكياً أو جيوتقنياً. أدرج المسارات والحفر المتقاطعة معاً. تُخصم الخنادق المنقولة سابقاً في الجلسة.",
                  "Quantities only. No hydraulic or geotechnical design. Include intersecting routes and pits together. Previously transferred trenches in this session are deducted.",
                )}
              </p>
              <TrenchFields
                forms={forms}
                t={t}
                edit={(forms) => change({ forms })}
              />
            </>
          )}
          {tab === 0 && raft && (
            <RaftFields
              forms={forms}
              t={t}
              edit={(forms) => change({ forms })}
              confirmed={s.confirmed}
              confirm={(confirmed) => change({ confirmed })}
              unmapped={unmapped}
              prior={
                !!(stripLines.length + footingLines.length + raftLines.length)
              }
            />
          )}
          {(tab === 1 || (!trench && !raft && tab === 0)) &&
            forms.map((v, i) => {
              const patch = (p: Partial<Footing>) =>
                change({
                  forms: forms.map((r, j) => (i === j ? { ...r, ...p } : r)),
                });
              const fields = {
                id: "Zone ID",
                count: t("عدد الأسس", "Count"),
                length: strip
                  ? t("طول المسار", "Route length")
                  : t("طول الأساس", "Footing length"),
                width: t("عرض الأساس", "Footing width"),
                leanL: t("طول النظافة", "Blinding length"),
                leanW: t("عرض النظافة", "Blinding width"),
                ground: t("منسوب الأرض الطبيعية", "Natural ground level"),
                bottom: t("منسوب القاع", "Bottom level"),
                depth: t(
                  "العمق من الأرض الطبيعية",
                  "Depth from natural ground",
                ),
                water: t(
                  "منسوب المياه · اختياري",
                  "Water elevation · optional",
                ),
                strip: t(
                  "سماكة سطحية سبق احتسابها · اختياري",
                  "Already stripped thickness · optional",
                ),
              };
              const field = (k: keyof typeof fields) => (
                <Field
                  key={k}
                  label={fields[k]}
                  value={v[k]}
                  change={(x) => patch({ [k]: x })}
                />
              );
              const directions = (k: "work" | "slopes") => (
                <div className="scFields">
                  {sides.slice(0, strip ? 2 : 4).map((label, j) => (
                    <Field
                      key={j}
                      label={label + (k === "work" ? " (m)" : " H:V")}
                      value={v[k][j]!}
                      change={(x) =>
                        patch({ [k]: v[k].map((r, q) => (q === j ? x : r)) })
                      }
                    />
                  ))}
                </div>
              );
              return (
                <fieldset key={i}>
                  <legend>{v.id}</legend>
                  {tab === 0 ? (
                    <>
                      <div className="scFields">
                        {field("id")}
                        {!strip && field("count")}
                        {(!strip || !mapped) && field("length")}
                        {!(strip && mapped && v.variable && v.varyingWidth) &&
                          field("width")}
                        <Field
                          label={t("طريقة التنفيذ", "Excavation method")}
                          value={v.method}
                          options={methods}
                          change={(method) => patch({ method })}
                        />
                        {tick(
                          t(
                            "اعتماد حدود خرسانة النظافة",
                            "Use blinding limits",
                          ),
                          v.blinding,
                          (blinding) => patch({ blinding }),
                        )}
                        {v.blinding && (
                          <>
                            {!strip && field("leanL")}
                            {field("leanW")}
                          </>
                        )}
                        {tick(
                          t("الحساب بالمناسيب", "Calculate by elevations"),
                          v.byLevel,
                          (byLevel) => patch({ byLevel }),
                        )}
                        {strip && mapped && (
                          <Stations v={v} patch={patch} t={t} />
                        )}
                        {!(strip && mapped && v.variable) && (
                          <>
                            {field("ground")}
                            {field(v.byLevel ? "bottom" : "depth")}
                          </>
                        )}
                        {strip &&
                          tick(
                            t(
                              "احتساب الأجزاء المكشوفة من النهايات",
                              "Include exposed end faces",
                            ),
                            v.ends,
                            (ends) => patch({ ends }),
                          )}
                        {field("water")}
                        {field("strip")}
                        {mapped && !strip && (
                          <Field
                            area
                            label={t(
                              "مركز X Y لكل أساس في سطر",
                              "One centre X Y per line",
                            )}
                            value={v.locations}
                            change={(locations) => patch({ locations })}
                          />
                        )}
                      </div>
                      <p>
                        {t(
                          "منسوب الأرض اختياري للعمق المباشر دون مواقع أو مياه أو مقاطع. أدخل طبقات الحفر بعد إزالة التربة السطحية.",
                          "Ground level optional for direct depth without mapping, water or survey. Layers start after stripping.",
                        )}
                      </p>
                      {soilLines.some((l) => l.zones.includes(v.id.trim())) && (
                        <strong>
                          {t(
                            "سبق كيل التربة السطحية لهذه المنطقة. أدخل السماكة المستبعدة.",
                            "Topsoil billed for this zone. Enter excluded thickness.",
                          )}
                        </strong>
                      )}
                      <h3>{t("مسافات العمل", "Working clearances")}</h3>
                      {directions("work")}
                      <Field
                        label={t("نمط الحفر", "Profile")}
                        options={{
                          vertical: t("عمودي", "Vertical"),
                          slope: t("مائل", "Sloped"),
                          steps: t("متدرج", "Stepped"),
                          ...(!strip
                            ? {
                                survey: t(
                                  "مقاطع مساحية أفقية",
                                  "Horizontal survey sections",
                                ),
                              }
                            : {}),
                        }}
                        value={v.shape}
                        change={(shape) => patch({ shape, steps: "" })}
                      />
                      {v.shape === "slope" && directions("slopes")}
                      {["steps", "survey"].includes(v.shape) && (
                        <Field
                          area
                          label={
                            strip
                              ? t(
                                  "سطر لكل درجة من القاع لأعلى، الارتفاع ثم توسع اليسار واليمين. ابدأ بتوسعتين صفريتين. مع الأعماق المتغيرة يمكن وضع صفر لارتفاع آخر درجة لملء المتبقي.",
                                  "Bottom up, one step per line. Rise then left and right increments. First offsets zero. With variable depths a final zero rise fills the remainder.",
                                )
                              : v.shape === "steps"
                                ? t(
                                    "من القاع لأعلى، سطر لكل درجة. الارتفاع ثم توسعات اليسار واليمين والأمام والخلف. التوسعات الأولى أصفار.",
                                    "Bottom up, one step per line. Height then left, right, front, back increments. First offsets zero.",
                                  )
                                : t(
                                    "من القاع لأعلى، منسوب كل مقطع ثم مسافات الحواف عن المركز يساراً ويميناً وأماماً وخلفاً. اختم بسطح بدء الحفر.",
                                    "Above bottom, one section per line. Elevation then left, right, front, back distances from centre. End at start surface.",
                                  )
                          }
                          value={v.steps}
                          change={(steps) => patch({ steps })}
                        />
                      )}
                      {forms.length > 1 && (
                        <Button
                          variant="quiet"
                          onClick={() =>
                            change({ forms: forms.filter((_, j) => j !== i) })
                          }
                        >
                          {t("حذف المجموعة", "Remove group")}
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      {v.layers.map((r, j) => {
                        const update = (p: Partial<typeof r>) =>
                          patch({
                            layers: v.layers.map((l, k) =>
                              k === j ? { ...l, ...p } : l,
                            ),
                          });
                        const labels = {
                          name: t("التصنيف", "Class"),
                          thickness: t("السماكة م", "Thickness m"),
                          density: t("الكثافة الطبيعية kg/m³", "Bank kg/m³"),
                          swell: t("الانتفاخ %", "Swell %"),
                          group: t("رمز تحميل مشترك", "Shared haul code"),
                        };
                        return (
                          <div key={j} className="scFields">
                            <Field
                              label={t("المادة", "Material") + " " + (j + 1)}
                              options={kinds}
                              value={r.kind}
                              change={(kind) => update({ kind })}
                            />
                            {(
                              Object.keys(labels) as (keyof typeof labels)[]
                            ).map((k) => (
                              <Field
                                key={k}
                                label={labels[k]}
                                value={r[k]}
                                change={(x) => update({ [k]: x })}
                              />
                            ))}
                            {v.layers.length > 1 && (
                              <Button
                                variant="quiet"
                                onClick={() =>
                                  patch({
                                    layers: v.layers.filter((_, k) => k !== j),
                                  })
                                }
                              >
                                {t("حذف الطبقة", "Remove layer")}
                              </Button>
                            )}
                          </div>
                        );
                      })}
                      <Button
                        variant="outline"
                        onClick={() =>
                          patch({ layers: [...v.layers, stratum()] })
                        }
                      >
                        {t("إضافة طبقة", "Add layer")}
                      </Button>
                    </>
                  )}
                </fieldset>
              );
            })}
          {tab === 0 && !raft && !trench && (
            <>
              <Button
                variant="outline"
                onClick={() =>
                  change({
                    forms: [
                      ...forms,
                      footing(
                        (strip ? "S" : "F") + String(++seq).padStart(2, "0"),
                      ),
                    ],
                  })
                }
              >
                {strip
                  ? t("إضافة مسار", "Add route")
                  : t("إضافة مجموعة أسس", "Add footing group")}
              </Button>
              {(!mapped ||
                raftLines.some((l) => !JSON.parse(l.audit).mapped) ||
                (strip
                  ? footingLines.some((l) => !JSON.parse(l.audit).mapped)
                  : stripLines.some((l) => !JSON.parse(l.audit).mapped))) &&
                tick(
                  t(
                    "أؤكد انفصال الحفريات بكامل ميولها ودرجاتها",
                    "Excavations including all slopes and steps are disjoint",
                  ),
                  s.confirmed,
                  (confirmed) => change({ confirmed }),
                )}
            </>
          )}
          {tab === 1 && (
            <>
              <p>
                {t(
                  "رتب الطبقات من الأعلى للأسفل. للخنادق والشريطي والحصيري اترك سماكة آخر طبقة فارغة لباقي العمق، وفي المنفصل لطبقة وحيدة. اترك رمز التحميل خالياً للفصل، ووحّده للمواد المتوافقة فقط.",
                  "Enter layers top down. Blank final trench, strip or raft layer fills remaining depth. For isolated pits only a single layer may be blank. Only compatible materials may share a haul code. Blank separates loads.",
                )}
              </p>
              {a && (
                <Table
                  heads={[
                    "ID",
                    t("المادة", "Material"),
                    "V m³",
                    "S %",
                    "V loose m³",
                    "kg/m³",
                    "t",
                  ]}
                  rows={a.layers.map((l) => [
                    l.key,
                    kinds[l.r.kind as keyof typeof kinds] + " " + l.r.name,
                    f(l.bank),
                    l.r.swell || "—",
                    f(l.loose),
                    l.r.density || "—",
                    f(l.tons),
                  ])}
                />
              )}
              {a?.layers.map((l) => (
                <p key={l.key} className="scMath">
                  {l.key} ·{" "}
                  {l.loose &&
                    "V = " +
                      f(l.bank) +
                      " × (1 + " +
                      l.r.swell +
                      "/100) = " +
                      f(l.loose) +
                      " m³ "}
                  {l.tons &&
                    "M = " +
                      f(l.bank) +
                      " × " +
                      l.r.density +
                      "/1000 = " +
                      f(l.tons) +
                      " t"}
                </p>
              ))}
              {tick(
                t("تخطيط نقل كامل ناتج الحفر", "Plan haulage for all spoil"),
                s.transport,
                (transport) => change({ transport }),
              )}
              {s.transport && (
                <div className="scFields">
                  {(
                    Object.keys(truckFields) as (keyof typeof truckFields)[]
                  ).map((k) => (
                    <Field
                      key={k}
                      label={truckFields[k]}
                      value={s.truck[k]}
                      change={(v) => change({ truck: { ...s.truck, [k]: v } })}
                    />
                  ))}
                </div>
              )}
              {haul.error && <p role="status">{haul.error}</p>}
              {haul.value?.loads.map((l) => (
                <p className="scMath" key={l.id}>
                  {l.id} · {l.trace} · D = {l.trips.toString()} ×{" "}
                  {s.truck.distance} = {f(l.km)} km
                </p>
              ))}
            </>
          )}
          {tab === 2 && a && "zones" in a && <RaftViews data={a} t={t} />}
          {tab === 2 && trenchResult && (
            <PipelineViews data={trenchResult} t={t} />
          )}
          {tab === 2 && a && "legs" in a && (
            <StripViews
              data={a}
              t={t}
              mapped={mapped}
              pipelines={trenchResult?.routes ?? []}
            />
          )}
          {tab === 2 && a && "models" in a && (
            <>
              <p>
                {t(
                  "الأبعاد ومساحات الأوجه لكل حفرة قبل الاتحاد، دون بسطات الدرجات. الصافي الحجمي في النتائج يستبعد التداخل.",
                  "Dimensions and faces per pit before union, excluding horizontal benches. Net volume removes overlaps.",
                )}
              </p>
              <Table
                heads={[
                  "ID",
                  t("التنفيذ", "Method"),
                  "n",
                  "H m",
                  "Lb × Wb",
                  "Lt × Wt",
                  "A sides m²",
                  "V m³",
                  "nV m³",
                ]}
                rows={a.models.map((m) => [
                  m.f.id,
                  methods[m.f.method as keyof typeof methods],
                  f(m.count),
                  f(m.h),
                  size(m.base),
                  size(m.top),
                  f(m.side),
                  f(m.volume),
                  f(m.volume.mul(m.count)),
                ])}
              />
              {a.models.map((m) => (
                <div key={m.f.id}>
                  <Views m={m} t={t} />
                  <p className="scMath">
                    H ={" "}
                    {m.f.byLevel
                      ? f(m.ground) + " − (" + f(m.bottom) + ")"
                      : m.f.depth}{" "}
                    − {f(m.stripped)} = {f(m.h)} m<br />
                    Lb = {f(dim(m.core))} + {m.f.work[0]} + {m.f.work[1]} ={" "}
                    {f(dim(m.base))} m<br />
                    Wb = {f(dim(m.core, 2))} + {m.f.work[2]} + {m.f.work[3]} ={" "}
                    {f(dim(m.base, 2))} m
                  </p>
                  {m.wet && (
                    <p>
                      {t(
                        "ارتفاع المياه ضمن الحفرة",
                        "Water column within excavation",
                      )}{" "}
                      · {f(m.wet)} m
                    </p>
                  )}
                  <Table
                    heads={[
                      "ID",
                      "H m",
                      "L × W ↓",
                      "L × W ½",
                      "L × W ↑",
                      "V m³",
                    ]}
                    rows={m.detail.map((d) => [
                      d.key,
                      f(d.high.minus(d.low)),
                      size(d.base),
                      size(d.mid),
                      size(d.top),
                      f(d.volume),
                    ])}
                  />
                  {m.detail.map((d, j) => (
                    <p key={j} className="scMath">
                      {d.key} · V = {d.formula} m³
                    </p>
                  ))}
                  <Table
                    heads={sides.map((s) => s + " m²")}
                    rows={[m.faces.map(f)]}
                  />
                  <p className="scMath">
                    A = Σ [(e₁ + e₂) / 2 × ΔH × √(1 + m²)] ={" "}
                    {m.faces.map(f).join(" + ")} = {f(m.side)} m²
                  </p>
                </div>
              ))}
              <p className="scMath">
                V ={" "}
                {a.models
                  .map((m) => f(m.count) + " × " + f(m.volume))
                  .join(" + ")}{" "}
                − {f(a.overlap)} = {f(a.bank)} m³
              </p>
            </>
          )}
          {tab === 3 && (
            <>
              {verifyBulk &&
                tick(
                  t(
                    "تأكدت من عدم تكرار الحفر العام غير المحدد مكانياً",
                    "I verified no duplicate billing with unlocated bulk work",
                  ),
                  separateBulk,
                  confirmBulk,
                )}
              <Field
                label={t(
                  "الحجم المنفذ فعلياً بالمسح م³",
                  "Surveyed as-built volume m³",
                )}
                value={s.actual}
                change={(actual) => change({ actual })}
              />
              {actual.error && <p>{actual.error}</p>}
              <p>
                {t(
                  "العمل والميول والحفر الزائد لا تُدفع تلقائياً. سجّل فقط ما تقبله وثائق العقد. المراجع العراقية تحتاج مراجعة النص الرسمي.",
                  "Working space, slopes and overbreak are not automatically payable. Record accepted contract quantities only. Iraqi sources require review.",
                )}
              </p>
              <div className="scFields">
                <Field
                  label={t("المرجع", "Reference")}
                  value={s.ref}
                  options={{
                    civil: t("م.ب.ع 300", "Civil 300"),
                    ...(trench
                      ? {
                          roads: t(
                            "الطرق والجسور عند انطباقها",
                            "Roads and bridges where applicable",
                          ),
                          ...(forms.some((v) => v.pipeline.network === "water")
                            ? { water: t("شبكات الماء", "Water networks") }
                            : {}),
                          ...(forms.some((v) =>
                            ["sewer", "rain"].includes(v.pipeline.network),
                          )
                            ? {
                                sewer: t(
                                  "المجاري والتصريف",
                                  "Sewer and drainage",
                                ),
                              }
                            : {}),
                        }
                      : {}),
                    iq: t("مواصفة عراقية", "Iraqi standard"),
                    contract: t("وثيقة عقد", "Contract"),
                  }}
                  change={(ref) =>
                    change({
                      ref,
                      number: ref === "civil" ? "300" : "",
                      edition: "",
                      clause: "",
                      source: "",
                      status: "review",
                    })
                  }
                />
                {(Object.keys(refs) as (keyof typeof refs)[]).map((k) => (
                  <Field
                    key={k}
                    label={refs[k]}
                    value={s[k]}
                    change={(v) => change({ [k]: v, status: "review" })}
                  />
                ))}
                <Field
                  label={t("حالة التحقق حسب المستخدم", "User-reported status")}
                  options={{
                    review: t("يحتاج إلى مراجعة", "Review"),
                    unavailable: t("غير متوفر", "Unavailable"),
                    verified: t(
                      "تم التحقق رسمياً حسب السند",
                      "Officially verified per evidence",
                    ),
                  }}
                  value={s.status}
                  change={(status) => change({ status })}
                />
              </div>
              <h3>{t("نطاق سعر الحفر", "Excavation price inclusions")}</h3>
              <div className="scFields">
                {(Object.keys(scopes) as (keyof typeof scopes)[]).map((k) => (
                  <Field
                    key={k}
                    label={scopes[k]!}
                    value={(s.scope as Record<string, string>)[k] ?? ""}
                    options={{
                      "": "—",
                      included: t("مشمول", "Included"),
                      separate: t("مستقل", "Separate"),
                      none: t("غير منطبق", "Not applicable"),
                    }}
                    change={(v) => change({ scope: { ...s.scope, [k]: v } })}
                  />
                ))}
              </div>
              <Field
                label={t("وحدة العقد", "Contract unit")}
                options={unitNames}
                value={line.unit}
                change={(unit) => change({ line: { ...newLine(), unit } })}
              />
              {line.unit === "m3" && a && (
                <div className="scFlex">
                  <Button
                    variant="outline"
                    onClick={() =>
                      change({ line: { ...line, planned: a.bank.toFixed() } })
                    }
                  >
                    {t("نسخ الحصر للمخطط", "Use takeoff as planned")}
                  </Button>
                  {actual.value && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        change({ line: { ...line, actual: s.actual } })
                      }
                    >
                      {t("نسخ المنفذ من المسح", "Copy surveyed volume")}
                    </Button>
                  )}
                </div>
              )}
              <div className="scFields">
                {(Object.keys(pay) as (keyof typeof pay)[]).map((k) => (
                  <Field
                    key={k}
                    label={pay[k]}
                    value={line[k]}
                    change={(v) => change({ line: { ...line, [k]: v } })}
                  />
                ))}
              </div>
              <Button onClick={transfer}>
                {t("نقل المقبول إلى BOQ", "Transfer accepted to BOQ")}
              </Button>
              <p role="status">{message}</p>
              <a href="#/boq">{t("جدول الكميات", "BOQ")}</a>
            </>
          )}
          {calc.error && (
            <p className="scError" role="status">
              {calc.error}
            </p>
          )}
        </Card>
        <Card className="card scStats">
          <h2>{t("نتائج الحصر", "Quantities")}</h2>
          <Estimate
            t={t}
            path={kind === "isolated" ? "footings" : kind}
            net={a?.bank}
            gross={a?.bank.plus(a.overlap)}
            inputs={s}
            id={s.line.id}
            assign={(id) => change({ line: { ...s.line, id } })}
          />
          <dl aria-live="polite">
            {stats.map(([label, n, unit]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd dir="ltr">
                  {f(n)} {unit}
                </dd>
              </div>
            ))}
          </dl>
          <p>
            {t(
              "الشرطة تعني أن البيانات غير مكتملة أو الخيار غير مفعّل.",
              "Dashes indicate incomplete or inactive inputs.",
            )}
          </p>
          <a href="#/takeoff">{t("حساب الكميات", "Quantity takeoff")}</a>
        </Card>
      </div>
    </div>
  );
}
