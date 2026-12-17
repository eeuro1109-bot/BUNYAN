import { Estimate } from "./Estimate.tsx";
import { RockView, RockFields, MachineFields } from "./Rock.tsx";
import { useMemo, useState } from "react";
import { Card, Button } from "@bunyan/ui";
import {
  quantity,
  rockExcavation,
  rockLayer,
  equipment,
  duration,
  type RockResult,
  bulkExcavation,
  bulkHaul,
  destination,
  footing,
  stratum,
  approve,
  num,
  D,
  requireValue,
  type Prior,
  type Footing,
  type Destination,
  type Num,
} from "@bunyan/clearing";
import { RaftFields, RaftViews } from "./Raft.tsx";
import { DepthMap } from "./DepthMap.tsx";
import { Field, Table, tick } from "./controls.tsx";
import {
  set,
  useSheet,
  attempt,
  show as f,
  blank,
  type T,
  type SoilLine,
} from "./state.ts";
const first = {
  ...footing("B01"),
  raftType: "bulk",
  work: ["0", "0", "0", "0"],
  byLevel: true,
};
const emptyLine = { ...blank, unit: "m3" };
const initial = {
  compare: false,
  surveyed: [{ ...first, id: "AS01" }],
  soilOnly: false,
  machine: equipment(),
  timing: false,
  definition: "",
  report: "",
  classified: false,
  forms: [first],
  project: "buildings",
  mode: "spatial",
  exclusions: "",
  confirmed: false,
  wet: false,
  stations: "",
  transport: false,
  targets: [destination()],
  asBuilt: "",
  line: emptyLine,
  ref: "civil",
  number: "300",
  clause: "",
  source: "",
  edition: "",
  status: "review",
  scope: {
    breaking: "",
    treatment: "",
    support: "",
    water: "",
    haul: "",
    backfill: "",
  },
};
type Draft = typeof initial;
let bulkDraft = initial,
  rockDraft: Draft = {
    ...initial,
    forms: [{ ...first, id: "RK01", layers: [rockLayer()] }],
  };
const prior = (rows: SoilLine[]) =>
  rows.map((l) => JSON.parse(l.audit) as Prior);
type Result = ReturnType<typeof bulkExcavation>;
function Sections({
  data,
  t,
}: {
  data: Extract<Result["data"], { stations: unknown }>;
  t: T;
}) {
  const [i, select] = useState(0);
  const rows = data.stations.map((r) => [
    f(r.x),
    f(r.fill),
    ...r.cut.map(f),
    ...r.below.map(f),
  ]);
  const heads = [
    "L (m)",
    t("ردم م²", "Fill m²"),
    ...data.layers.map((l) => l.key + " m²"),
    ...data.stations[0]!.below.map((_, j) => t("مغمور", "Wet") + " " + (j + 1)),
  ];
  return (
    <>
      <label>
        {t("المحطة", "Station")} · {rows[i]?.[0]} m
        <input
          type="range"
          min="0"
          max={rows.length - 1}
          value={i}
          onChange={(e) => select(Number(e.target.value))}
        />
      </label>
      <Table heads={heads} rows={[rows[i] ?? rows[0]!]} />
      <Table heads={heads} rows={rows} />
      {data.trace.map((s, i) => (
        <p key={i} className="scMath">
          {s}
        </p>
      ))}
    </>
  );
}
export default function Bulk({ t, rock = false }: { t: T; rock?: boolean }) {
  const [s, render] = useState(rock ? rockDraft : bulkDraft),
    [tab, select] = useState(0),
    [message, msg] = useState("");
  const {
    bulkLines,
    fillLines,
    compactionLines,
    soilLines,
    footingLines,
    stripLines,
    raftLines,
    trenchLines,
    lines,
  } = useSheet();
  const spatial = s.mode === "spatial",
    forms = spatial ? s.forms : s.forms.slice(0, 1),
    line = s.line;
  const sectionLayers =
    rock && s.soilOnly ? [...forms[0]!.layers, stratum()] : forms[0]!.layers;
  function change(p: Partial<Draft>) {
    const draft = { ...s, ...p };
    if (
      p.forms ||
      p.compare !== undefined ||
      p.surveyed ||
      p.soilOnly !== undefined ||
      p.mode ||
      p.exclusions !== undefined ||
      p.stations !== undefined ||
      p.wet !== undefined
    ) {
      draft.confirmed = false;
      draft.classified = false;
      draft.line = emptyLine;
      draft.asBuilt = "";
    }
    if (p.project || p.ref || p.status) draft.classified = false;
    if (rock) rockDraft = draft;
    else bulkDraft = draft;
    render(draft);
    msg("");
  }
  const existing = useMemo(() => {
    const saved = bulkLines
      .filter((l) => !l.zones.some((id) => s.forms.some((v) => v.id === id)))
      .map((l) => JSON.parse(l.audit));
    const pits = prior(footingLines),
      strips = prior([...stripLines, ...trenchLines]),
      rafts = prior(raftLines);
    return {
      pits,
      strips,
      rafts,
      cells: saved.flatMap((g) => (g.mapped || g.grading ? g.cells : [])),
      unmapped: [...saved, ...pits, ...strips, ...rafts].some((g) => !g.mapped),
    };
  }, [bulkLines, s.forms, footingLines, stripLines, trenchLines, raftLines]);
  const calc = useMemo(
    () =>
      attempt(() => {
        if (spatial)
          requireValue(
            s.forms.every(
              (v) =>
                !soilLines.some((l) => l.zones.includes(v.id.trim())) ||
                (v.strip && num(v.strip).gt(0)),
            ),
            "أدخل سماكة التربة السطحية المحتسبة مسبقاً للمنطقة",
            "Exclude topsoil already billed for this zone",
          );
        return rock ? rockExcavation(s, existing) : bulkExcavation(s, existing);
      }, t),
    [
      rock,
      s.compare,
      s.surveyed,
      s.soilOnly,
      s.forms,
      s.mode,
      s.exclusions,
      s.stations,
      s.wet,
      s.confirmed,
      existing,
      soilLines,
      t,
    ],
  );
  const a = calc.value,
    g = a?.data,
    geo = a && "geo" in a ? (a.geo as RockResult) : undefined,
    actual = attempt(
      () => geo?.measured ?? (s.asBuilt ? num(s.asBuilt, true) : null),
      t,
    );
  const time = attempt(
      () =>
        geo && a && s.timing ? duration(s.machine, geo.bank, a.loose) : null,
      t,
    ),
    q = time.value;
  const trips = attempt(
    () => (s.transport && a ? bulkHaul(a.layers, s.targets) : undefined),
    t,
  );
  const scopeNames = {
    ...(rock
      ? {
          breaking: t("التكسير", "Breaking"),
          treatment: t("المعالجة", "Processing"),
        }
      : {}),
    support: t("التدعيم", "Shoring"),
    water: t("نزح المياه", "Dewatering"),
    haul: t("النقل", "Transport"),
    backfill: t("الردم", "Backfill"),
  };
  const refs = {
    number: t("رقم المرجع", "Reference number"),
    edition: t("الإصدار", "Edition"),
    clause: t("الفقرة", "Clause"),
    source: t("المصدر", "Source"),
  };
  const pay = {
    id: "Item ID",
    planned: t("المخطط", "Planned"),
    actual: t("المنفذ بوحدة العقد", "Executed in contract units"),
    accepted: t("المقبول للدفع", "Accepted for payment"),
    contract: t("سند الكيل", "Contract clause"),
    approval: t("وثيقة قبول المشرف", "Approval document"),
  };
  function submit() {
    const saved = attempt(() => {
      requireValue(
        g && g.bank.gt(0) && !actual.error,
        "أكمل بيانات الحفر",
        "Complete excavation inputs",
      );
      requireValue(
        Object.keys(scopeNames).every(
          (k) => s.scope[k as keyof typeof s.scope],
        ),
        "حدد نطاق العقد",
        "Define the contractual scope",
      );
      if (rock) {
        requireValue(
          geo &&
            geo.bank.gt(0) &&
            s.report.trim() &&
            s.definition.trim() &&
            s.classified &&
            forms[0]!.layers.every(
              (r) =>
                r.name.trim() &&
                r.geology?.classification.trim() &&
                r.geology.method &&
                (r.geology.method !== "special" || r.geology.approval.trim()),
            ),
          "أكمل نوع الصخر والتصنيف والطريقة وسندها وأكد المطابقة مع التقرير والعقد",
          "Complete rock type, classification, method and approval. Confirm report and contract match",
        );
        if (line.unit === "m3")
          requireValue(
            quantity(line.accepted).lte(
              geo.measured ? geo.bank.minus(geo.under!) : geo.bank,
            ),
            "المقبول يتجاوز الحفر الصخري ضمن التصميم",
            "Accepted rock exceeds in-design quantity",
          );
      }
      if (s.status === "verified")
        requireValue(
          Object.keys(refs).every((k) => s[k as keyof typeof refs].trim()),
          "أكمل بيانات التوثيق",
          "Complete reference metadata",
        );
      const zones = forms.map((v) => v.id.trim());
      requireValue(
        !bulkLines.some((l) => l.zones.some((id) => zones.includes(id))),
        "منطقة منقولة مسبقاً",
        "Zone already billed",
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
        ].map((l) => l.id),
      );
      if (actual.value && line.unit === "m3")
        requireValue(
          actual.value.eq(quantity(item.actual)),
          "وحّد الحفر المنفذ مع المسح",
          "Reconcile as-built volume",
        );
      const mapped =
        spatial &&
        forms.every((v) => v.outline === "polygon" || !!(v.cx && v.cy));
      return {
        ...item,
        engineering:
          line.unit === "m3"
            ? (rock ? geo?.bank : g.bank)?.toFixed()
            : undefined,
        before: !rock && line.unit === "m3" ? g.raw.toFixed() : undefined,
        rock,
        zones,
        basis: line.unit,
        audit: JSON.stringify({
          ...s,
          forms,
          mapped,
          cells: geo?.cells ?? ("netCells" in g ? g.netCells : []),
        }),
      };
    }, t);
    if (!saved.value) return msg(saved.error);
    set({ bulkLines: [...bulkLines, saved.value] });
    msg(t("نُقلت الكمية المقبولة", "Accepted quantity transferred"));
  }
  const stats: [string, Num | null | undefined, string][] = [
    [t("إجمالي الحفر", "Gross cut"), g?.raw, "m³"],
    [t("التداخل الداخلي", "Internal overlap"), g?.overlap, "m³"],
    [t("الحفر الطبيعي الصافي", "Net bank cut"), g?.bank, "m³"],
    [
      t("الحفر السابق", "Previous excavation"),
      g?.deducted.minus(g.excludedVolume),
      "m³",
    ],
    [t("المستثنى", "Excluded"), g?.excludedVolume, "m³"],
    [t("الردم النظري", "Design fill"), g?.fill, "m³"],
    [t("التربة", "Soil"), rock ? geo?.soil : g?.soil, "m³"],
    [t("الصخر", "Rock"), rock ? geo?.bank : g?.rock, "m³"],
    [t("فوق المياه", "Above water"), g?.above, "m³"],
    [t("تحت المياه", "Below water"), g?.below, "m³"],
    [t("مياه غير محددة", "Unknown water level"), g?.unknown, "m³"],
    [t("المفكك", "Loose"), a?.loose, "m³"],
    [t("الكتلة", "Mass"), a?.tons, "t"],
    [t("إعادة الاستخدام", "Reuse"), a?.reuse, "m³"],
    [t("كتلة الاستخدام", "Reuse mass"), a?.reuseMass, "t"],
    [t("التخلص", "Disposal"), a?.disposal, "m³"],
    [t("كتلة التخلص", "Disposal mass"), a?.disposalMass, "t"],
    [t("المنفذ", "As built"), actual.value, "m³"],
    [
      t("الحفر الزائد", "Overbreak"),
      rock
        ? geo?.over
        : actual.value && g
          ? D.max(0, actual.value.minus(g.bank))
          : null,
      "m³",
    ],
    [t("النقلات", "Trips"), trips.value?.trips, ""],
    [t("المسافة المحملة", "Loaded distance"), trips.value?.km, "km"],
  ];
  if (rock) {
    stats.splice(13, 0, [t("الحفر الناقص", "Underbreak"), geo?.under, "m³"]);
    if (s.timing)
      stats.push(
        [t("الإنتاجية الفعلية", "Effective output"), q?.rate, "m³/h"],
        [t("زمن التشغيل", "Operating time"), q?.hours, "h"],
        [t("أيام العمل", "Working days"), q?.days, "d"],
      );
  }
  return (
    <div className="sc">
      <div className="scTitle">
        <span>02 · {t("الأعمال الترابية", "Earthworks")}</span>
        <h2>
          {rock
            ? t("الحفريات الصخرية", "Rock excavation")
            : t("الحفريات العامة والكتلية", "General & bulk excavation")}
        </h2>
        <p>
          {t(
            "جميع الأبعاد بالمتر. الحصر لا يثبت استقرار الميول. إعادة التحميل تمسح بيانات الجلسة.",
            "Metres throughout. Takeoff does not establish slope stability. Reload clears this session.",
          )}
        </p>
        {rock && (
          <p>
            {t(
              "حصر كميات فقط. لا يُستخدم للتصميم الجيوتقني أو التشغيلي. تتطلب إعادة الاستخدام للردم أو الركام فحوصات وموافقة هندسية.",
              "Quantity takeoff only. Geotechnical and operational design are outside scope. Fill and aggregate use require testing and engineering approval.",
            )}
          </p>
        )}
      </div>
      <div className="scLayout">
        <Card className="card scBody">
          <div className="scTabs">
            {[
              t("المناطق والمقاطع", "Zones & sections"),
              t("المواد والنقل", "Materials & haulage"),
              t("الخريطة والحصر", "Map & quantities"),
              t("العقد والكيل", "Contract & BOQ"),
            ].map((name, i) => (
              <button
                key={i}
                aria-pressed={tab === i}
                onClick={() => select(i)}
              >
                {name}
              </button>
            ))}
          </div>
          {tab === 0 && (
            <>
              <div className="scFields">
                <Field
                  label={t("نوع المشروع", "Project")}
                  value={s.project}
                  options={{
                    buildings: t("مبانٍ", "Buildings"),
                    roads: t("طرق وجسور", "Roads and bridges"),
                    industry: t("منشآت صناعية", "Industrial"),
                    large: t("مشروع كبير", "Major works"),
                  }}
                  change={(project) =>
                    change({
                      project,
                      ref: "civil",
                      number: "300",
                      edition: "",
                      source: "",
                      clause: "",
                      status: "review",
                    })
                  }
                />
                <Field
                  label={t("طريقة الحصر", "Takeoff method")}
                  value={s.mode}
                  options={{
                    spatial: t(
                      "حدود ومجسّمات وشبكات",
                      "Boundaries, solids & meshes",
                    ),
                    average: t("متوسط مساحات المقاطع", "Average end area"),
                    prism: t("المنشور بالمقطع الوسطي", "Prismoidal"),
                  }}
                  change={(mode) => change({ mode })}
                />
              </div>
              {rock && (
                <>
                  <p>
                    {t(
                      "أدخل حدود الحفر هنا، ثم حدّد الطبقات الصخرية في المواد. تستخدم جميع المناطق الطبقات نفسها ضمن مرجع مساحي موحّد.",
                      "Define the excavation here, then rock strata in Materials. All zones share the same geology and survey datum.",
                    )}
                  </p>
                  {tick(
                    t(
                      "كامل الحفر تربة وصخر فقط. في المقاطع أضف مساحة التربة بعد آخر طبقة صخرية.",
                      "Only soil and rock occur. In sections append soil area after the last rock layer.",
                    ),
                    s.soilOnly,
                    (soilOnly) => change({ soilOnly }),
                  )}
                  {!spatial && (
                    <p>
                      {t(
                        "أدخل مساحات الصخر المقصوصة عند حدود الطبقات والصفر. دون تصنيف كامل يُعرض حفر الصخر وحده.",
                        "Enter rock areas clipped at layer and zero boundaries. Without complete classification only rock cut is reported.",
                      )}
                    </p>
                  )}
                </>
              )}
              {spatial ? (
                <>
                  <RaftFields
                    bulk
                    t={t}
                    forms={forms}
                    edit={(forms) => change({ forms })}
                    confirmed={s.confirmed}
                    confirm={(confirmed) => change({ confirmed })}
                    prior={
                      !!(
                        bulkLines.length +
                        footingLines.length +
                        raftLines.length +
                        stripLines.length +
                        trenchLines.length
                      )
                    }
                    unmapped={existing.unmapped}
                  />
                  {rock && (
                    <>
                      {tick(
                        t(
                          "مقارنة مسح التنفيذ بالتصميم لحساب الزائد والناقص",
                          "Compare as-built survey for overbreak and underbreak",
                        ),
                        s.compare,
                        (compare) => change({ compare }),
                      )}
                      {s.compare && (
                        <fieldset>
                          <legend>
                            {t(
                              "حدود التنفيذ الفعلية",
                              "As-built excavation limits",
                            )}
                          </legend>
                          <RaftFields
                            bulk
                            t={t}
                            forms={s.surveyed}
                            edit={(surveyed) => change({ surveyed })}
                            confirmed={s.confirmed}
                            confirm={(confirmed) => change({ confirmed })}
                            prior={false}
                            unmapped={false}
                          />
                        </fieldset>
                      )}
                    </>
                  )}
                  <Field
                    area
                    label={t(
                      "الاستقطاعات المترية الاختيارية بكامل العمق. مضلع لكل سطر، X Y لكل رأس والفاصل ;",
                      "Optional full-depth exclusions. One polygon per line, X Y vertices separated by ;",
                    )}
                    value={s.exclusions}
                    change={(exclusions) => change({ exclusions })}
                  />
                </>
              ) : (
                <>
                  <Field
                    label="Zone ID"
                    value={forms[0]!.id}
                    change={(id) =>
                      change({
                        forms: s.forms.map((v, i) => (i ? v : { ...v, id })),
                      })
                    }
                  />
                  <p>
                    {t(
                      "أدخل مساحات المقاطع الصافية بعد الاستقطاعات. كل سطر يبدأ بالمسافة التراكمية ثم مساحة الردم ثم مساحة الحفر لكل طبقة على حدة. افصل القيم بمسافات. أضف الطبقات في تبويب المواد.",
                      "Use net sections after deductions. Each row starts with chainage, fill area, then cut area per layer. Separate values with spaces. Add layers in Materials.",
                    )}
                  </p>
                  {s.mode === "prism" && (
                    <p>
                      {t(
                        "رتّب المقاطع بداية، منتصف، نهاية، منتصف، نهاية.",
                        "Order rows as start, midpoint, end, midpoint, end.",
                      )}
                    </p>
                  )}
                  {tick(
                    t(
                      "إلحاق مساحات الحفر المغمورة لكل طبقة بالترتيب نفسه",
                      "Append submerged cut areas per layer in the same order",
                    ),
                    s.wet,
                    (wet) => change({ wet }),
                  )}
                  <Field
                    area
                    label={
                      "L (m) · Fill (m²) · " +
                      sectionLayers.map((_, i) => "A" + (i + 1)).join(" · ") +
                      (s.wet
                        ? " · " +
                          sectionLayers
                            .map((_, i) => "Wet" + (i + 1))
                            .join(" · ")
                        : "")
                    }
                    value={s.stations}
                    change={(stations) => change({ stations })}
                  />
                  {tick(
                    t(
                      "أؤكد أن المساحات صافية ولا تشمل أعمالاً سابقة أو متداخلة. لا تتوفر حدود مكانية لقصها.",
                      "I confirm net sections exclude prior and duplicate work. Area-only rows cannot be clipped spatially.",
                    ),
                    s.confirmed,
                    (confirmed) => change({ confirmed }),
                  )}
                </>
              )}
            </>
          )}
          {tab === 1 && (
            <>
              <p>
                {rock
                  ? t(
                      "أدخل فقط نطاقات الصخر حسب التقرير وتعريف العقد. لا تحدد RQD أو UCS أو RMR الدفع تلقائياً. استخدم شبكة محددة الامتداد للطبقات المحلية. الشبكة المستطيلة بأربعة رؤوس مرتبة والمثلث بثلاثة.",
                      "Enter rock limits from the report and contract. RQD, UCS and RMR do not determine payment. Use bounded meshes for local strata with four ordered rectangle vertices or three per triangle.",
                    )
                  : t(
                      "الطبقات من الأعلى للأسفل. اترك سماكة الطبقة الأخيرة فارغة لملء المتبقي. الحجم المفكك لا يمثل حجماً محدولاً. يتطلب الردم الإنشائي الفحوصات والموافقة الهندسية.",
                      "Layers run top down. Blank final thickness fills the remaining depth. Loose volumes differ from compacted volumes. Structural reuse requires testing and engineering approval.",
                    )}
              </p>
              {tick(
                t("تخطيط النقل حسب الوجهة", "Plan transport by destination"),
                s.transport,
                (transport) => change({ transport }),
              )}
              {s.transport && (
                <Targets
                  rows={s.targets}
                  t={t}
                  change={(targets) => change({ targets })}
                />
              )}
              {(rock ? forms.slice(0, 1) : forms).map((v, i) => {
                const edit = (layers: Footing["layers"]) =>
                  change({
                    forms: s.forms.map((x, k) =>
                      k === i ? { ...x, layers } : x,
                    ),
                  });
                return (
                  <fieldset key={i}>
                    <legend>{v.id}</legend>
                    {v.layers.map((r, j) => {
                      const patch = (p: Partial<typeof r>) =>
                        edit(
                          v.layers.map((l, k) =>
                            k === j ? { ...l, ...p } : l,
                          ),
                        );
                      const fields = {
                        name: rock
                          ? t("نوع الصخر", "Rock type")
                          : t("التصنيف", "Class"),
                        thickness: t("السماكة م", "Thickness m"),
                        density: t(
                          "الكثافة الطبيعية kg/m³",
                          "Bank density kg/m³",
                        ),
                        swell: t("الانتفاخ %", "Swell %"),
                        reuse: t("الصالح للاستخدام %", "Reusable %"),
                        group: t("رمز تحميل مشترك", "Shared load code"),
                      };
                      const destinations = {
                        "": "—",
                        ...Object.fromEntries(
                          s.targets
                            .filter((q) => q.id.trim())
                            .map((q) => [q.id.trim(), q.id.trim()]),
                        ),
                      };
                      return (
                        <div className="scFields" key={j}>
                          {rock ? (
                            <RockFields
                              t={t}
                              r={r}
                              patch={patch}
                              index={j}
                              spatial={spatial}
                            />
                          ) : (
                            <Field
                              label={t("الطبقة", "Layer") + " " + (j + 1)}
                              value={r.kind}
                              options={{
                                soil: t("تربة", "Soil"),
                                rock: t("صخر", "Rock"),
                              }}
                              change={(kind) => patch({ kind })}
                            />
                          )}
                          {(Object.keys(fields) as (keyof typeof fields)[]).map(
                            (k) =>
                              ((spatial && !rock) || k !== "thickness") && (
                                <Field
                                  key={k}
                                  label={fields[k]}
                                  value={r[k]}
                                  change={(v) => patch({ [k]: v })}
                                />
                              ),
                          )}
                          {s.transport && (
                            <>
                              <Field
                                label={t("وجهة الاستخدام", "Reuse destination")}
                                value={r.reuseTarget}
                                options={destinations}
                                change={(reuseTarget) => patch({ reuseTarget })}
                              />
                              <Field
                                label={t("وجهة التخلص", "Disposal destination")}
                                value={r.dumpTarget}
                                options={destinations}
                                change={(dumpTarget) => patch({ dumpTarget })}
                              />
                            </>
                          )}
                          {v.layers.length > 1 && (
                            <Button
                              variant="quiet"
                              onClick={() =>
                                edit(v.layers.filter((_, k) => k !== j))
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
                        edit([...v.layers, rock ? rockLayer() : stratum()])
                      }
                    >
                      {t("إضافة طبقة", "Add layer")}
                    </Button>
                  </fieldset>
                );
              })}
              {rock && (
                <>
                  {tick(
                    t(
                      "تقدير مدة الحفر الصخري",
                      "Estimate rock excavation duration",
                    ),
                    s.timing,
                    (timing) => change({ timing }),
                  )}
                  {s.timing && (
                    <>
                      <MachineFields
                        e={s.machine}
                        t={t}
                        edit={(machine) => change({ machine })}
                      />
                      {time.error && <p role="status">{time.error}</p>}
                      {q && (
                        <p className="scMath">
                          Q = {s.machine.rate} × {s.machine.efficiency} ={" "}
                          {f(q.rate)} m³/h · T = {f(q.v)} / {f(q.rate)} ={" "}
                          {f(q.hours)} h · {f(q.hours)} / {s.machine.shift} ={" "}
                          {f(q.days)} d
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
              {a && (
                <Table
                  heads={[
                    "ID",
                    t("المادة", "Material"),
                    "Bank m³",
                    "Loose m³",
                    "t",
                    "Reuse m³",
                    "Reuse t",
                    "Disposal m³",
                    "Disposal t",
                  ]}
                  rows={a.layers.map((l) => [
                    l.key,
                    (l.r.kind === "soil"
                      ? t("تربة", "Soil")
                      : t("صخر", "Rock")) +
                      " " +
                      l.r.name,
                    f(l.bank),
                    f(l.loose),
                    f(l.tons),
                    f(l.reuse),
                    f(l.reuseMass),
                    f(l.disposal),
                    f(l.disposalMass),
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
                      " t "}
                  {l.reuse &&
                    "Reuse = " +
                      f(l.loose) +
                      " × " +
                      l.r.reuse +
                      "/100 = " +
                      f(l.reuse) +
                      " m³ · Disposal = " +
                      f(l.loose) +
                      " − " +
                      f(l.reuse) +
                      " = " +
                      f(l.disposal) +
                      " m³"}
                </p>
              ))}
              {trips.error && (
                <p role="status" className="scError">
                  {trips.error}
                </p>
              )}
              {trips.value?.loads.map((l, i) => (
                <div key={i}>
                  <strong>
                    {l.id} · {l.group} ·{" "}
                    {l.use === "reuse"
                      ? t("استخدام", "Reuse")
                      : t("تخلص", "Disposal")}
                  </strong>
                  <p className="scMath">
                    {l.trace} · D = {f(l.trips)} ×{" "}
                    {s.targets.find((x) => x.id.trim() === l.id)?.distance} ={" "}
                    {f(l.km)} km
                  </p>
                </div>
              ))}
            </>
          )}
          {tab === 2 && g && (
            <>
              {"zones" in g ? (
                <>
                  {geo && <RockView geo={geo} design={g.netCells} t={t} />}
                  <DepthMap data={g} t={t} />
                  <RaftViews data={g} t={t} />
                </>
              ) : (
                <Sections data={g} t={t} />
              )}
              <p className="scMath">
                V net = {f(g.raw)} − {f(g.overlap)} − {f(g.deducted)} ={" "}
                {f(g.bank)} m³
              </p>
            </>
          )}
          {tab === 3 && (
            <>
              <p>
                {t(
                  "الفقرات العراقية تحتاج مراجعة النص الرسمي. الاعتماد هنا حسب الوثائق التي يذكرها المستخدم، ولا تُضاف الميول أو الزيادة تلقائياً إلى الدفع.",
                  "Iraqi clauses require review. Approval relies on user-supplied records. Slopes and overbreak do not automatically qualify for payment.",
                )}
              </p>
              <div className="scFields">
                <Field
                  label={t("المرجع", "Reference")}
                  options={{
                    civil: t("م.ب.ع 300", "Civil 300"),
                    ...(s.project === "roads"
                      ? {
                          roads: t(
                            "مواصفات الطرق والجسور",
                            "Roads and bridges",
                          ),
                        }
                      : {}),
                    iq: t("المواصفات المنطبقة", "Applicable standards"),
                    contract: t("وثائق العقد", "Contract documents"),
                  }}
                  value={s.ref}
                  change={(ref) =>
                    change({
                      ref,
                      number: ref === "civil" ? "300" : "",
                      edition: "",
                      source: "",
                      clause: "",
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
                  label={t(
                    "حالة التوثيق حسب المستخدم",
                    "User-reported verification",
                  )}
                  value={s.status}
                  options={{
                    review: t("يحتاج إلى مراجعة", "Needs review"),
                    verified: t(
                      "تم التحقق رسمياً وفق السند",
                      "Officially verified per evidence",
                    ),
                    unavailable: t("المرجع غير متوفر", "Unavailable"),
                  }}
                  change={(status) => change({ status })}
                />
              </div>
              {rock && (
                <>
                  <div className="scFields">
                    <Field
                      label={t(
                        "التقرير الجيوتقني ورقمه وإصداره والفقرة",
                        "Geotechnical report, number, edition and clause",
                      )}
                      value={s.report}
                      change={(report) => change({ report, classified: false })}
                    />
                    <Field
                      label={t(
                        "تعريف الصخر التعاقدي وسنده",
                        "Contractual rock definition and evidence",
                      )}
                      value={s.definition}
                      change={(definition) =>
                        change({ definition, classified: false })
                      }
                    />
                  </div>
                  {tick(
                    t(
                      "طابقت الطبقات مع التقرير وتعريف العقد واستبعدت الحفر الزائد من الدفع",
                      "I matched strata to the report and contract and excluded overbreak from payment",
                    ),
                    s.classified,
                    (classified) => change({ classified }),
                  )}
                </>
              )}
              <h3>{t("نطاق سعر الحفر", "Excavation rate scope")}</h3>
              <div className="scFields">
                {(Object.keys(scopeNames) as (keyof typeof scopeNames)[]).map(
                  (k) => (
                    <Field
                      key={k}
                      label={scopeNames[k]!}
                      value={s.scope[k]}
                      options={{
                        "": "—",
                        included: t("مشمول", "Included"),
                        separate: t("مستقل", "Separate"),
                        none: t("غير منطبق", "Not applicable"),
                      }}
                      change={(v) => change({ scope: { ...s.scope, [k]: v } })}
                    />
                  ),
                )}
                {!(rock && spatial && s.compare) && (
                  <Field
                    label={
                      rock
                        ? t(
                            "الصخر المنفذ م³، لا يكفي لتحديد الزائد والناقص",
                            "Measured rock m³, insufficient to infer over/underbreak",
                          )
                        : t("الحجم المنفذ بالمسح م³", "Surveyed volume m³")
                    }
                    value={s.asBuilt}
                    change={(asBuilt) => change({ asBuilt })}
                  />
                )}
                <Field
                  label={t("وحدة الدفع", "Payment unit")}
                  value={line.unit}
                  options={{
                    m3: "m³",
                    m2: "m²",
                    lm: "m",
                    ls: t("مقطوعية", "LS"),
                    t: "t",
                  }}
                  change={(unit) => change({ line: { ...emptyLine, unit } })}
                />
              </div>
              {actual.error && <p>{actual.error}</p>}
              {line.unit === "m3" && g && (
                <div className="scFlex">
                  <Button
                    variant="outline"
                    onClick={() =>
                      change({
                        line: {
                          ...line,
                          planned: (geo?.bank ?? g.bank).toFixed(),
                        },
                      })
                    }
                  >
                    {t("نسخ الصافي للمخطط", "Copy net to planned")}
                  </Button>
                  {actual.value && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        change({
                          line: {
                            ...line,
                            actual: geo?.measured?.toFixed() ?? s.asBuilt,
                          },
                        })
                      }
                    >
                      {t("نسخ المسح للمنفذ", "Copy as built")}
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
              <Button onClick={submit}>
                {t("نقل المقبول إلى BOQ", "Transfer accepted to BOQ")}
              </Button>
              <p role="status">{message}</p>
              <a href="#/boq">{t("فتح جدول الكميات", "View BOQ")}</a>
            </>
          )}
          {calc.error && (
            <p role="status" className="scError">
              {calc.error}
            </p>
          )}
        </Card>
        <Card className="card scStats">
          <h2>{t("نتائج الحصر", "Quantities")}</h2>
          <Estimate
            t={t}
            path={rock ? "rock" : "bulk"}
            net={rock ? geo?.bank : g?.bank}
            gross={rock ? undefined : g?.raw}
            inputs={s}
            id={s.line.id}
            assign={(id) => change({ line: { ...s.line, id } })}
          />
          <dl aria-live="polite">
            {stats.map(([label, value, unit]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd dir="ltr">
                  {f(value)} {unit}
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}
function Targets({
  rows,
  t,
  change,
}: {
  rows: Destination[];
  t: T;
  change: (rows: Destination[]) => void;
}) {
  const labels = {
    id: t("اسم الوجهة", "Destination"),
    capacity: t("سعة الشاحنة م³", "Truck m³"),
    payload: t("الحمولة الصافية طن", "Payload t"),
    eta: "η (0 < η ≤ 1)",
    distance: t("مسافة الذهاب كم", "One-way km"),
  };
  return (
    <>
      <p>
        {t(
          "اترك رمز التحميل فارغاً للفصل. استخدم الرمز نفسه فقط للمواد المتوافقة إلى الوجهة نفسها.",
          "Leave codes blank for separate loads. Share a code only for compatible materials going to the same destination.",
        )}
      </p>
      {rows.map((r, i) => (
        <div className="scFields" key={i}>
          {(Object.keys(labels) as (keyof Destination)[]).map((k) => (
            <Field
              key={k}
              label={labels[k]}
              value={r[k]}
              change={(v) =>
                change(rows.map((q, j) => (i === j ? { ...r, [k]: v } : q)))
              }
            />
          ))}
          {rows.length > 1 && (
            <Button
              variant="quiet"
              onClick={() => change(rows.filter((_, j) => i !== j))}
            >
              {t("حذف الوجهة", "Remove destination")}
            </Button>
          )}
        </div>
      ))}
      <Button
        variant="outline"
        onClick={() => change([...rows, destination()])}
      >
        {t("إضافة وجهة", "Add destination")}
      </Button>
    </>
  );
}
