import { useMemo, useState } from "react";
import { Card, Button } from "@bunyan/ui";
import {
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
let draft = {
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
  scope: { support: "", water: "", haul: "", backfill: "" },
};
type Draft = typeof draft;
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
export default function Bulk({ t }: { t: T }) {
  const [s, render] = useState(draft),
    [tab, select] = useState(0),
    [message, msg] = useState("");
  const {
    bulkLines,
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
  function change(p: Partial<Draft>) {
    draft = { ...s, ...p };
    if (
      p.forms ||
      p.mode ||
      p.exclusions !== undefined ||
      p.stations !== undefined ||
      p.wet !== undefined
    ) {
      draft.confirmed = false;
      draft.line = emptyLine;
      draft.asBuilt = "";
    }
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
      cells: saved.flatMap((g) => (g.mapped ? g.cells : [])),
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
        return bulkExcavation(s, existing);
      }, t),
    [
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
    actual = attempt(() => (s.asBuilt ? num(s.asBuilt, true) : null), t);
  const trips = attempt(
    () => (s.transport && a ? bulkHaul(a.layers, s.targets) : undefined),
    t,
  );
  const scopeNames = {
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
        Object.values(s.scope).every(Boolean),
        "حدد نطاق العقد",
        "Define the contractual scope",
      );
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
        ].map((l) => l.id),
      );
      if (actual.value && line.unit === "m3")
        requireValue(
          actual.value.eq(num(item.actual, true)),
          "وحّد الحفر المنفذ مع المسح",
          "Reconcile as-built volume",
        );
      const mapped =
        spatial &&
        forms.every((v) => v.outline === "polygon" || !!(v.cx && v.cy));
      return {
        ...item,
        zones,
        basis: line.unit,
        audit: JSON.stringify({
          ...s,
          forms,
          mapped,
          cells: "netCells" in g ? g.netCells : [],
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
    [t("التربة", "Soil"), g?.soil, "m³"],
    [t("الصخر", "Rock"), g?.rock, "m³"],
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
      actual.value && g ? D.max(0, actual.value.minus(g.bank)) : null,
      "m³",
    ],
    [t("النقلات", "Trips"), trips.value?.trips, ""],
    [t("المسافة المحملة", "Loaded distance"), trips.value?.km, "km"],
  ];
  return (
    <div className="sc">
      <div className="scTitle">
        <span>02 · {t("الأعمال الترابية", "Earthworks")}</span>
        <h2>{t("الحفريات العامة والكتلية", "General & bulk excavation")}</h2>
        <p>
          {t(
            "جميع الأبعاد بالمتر. الحصر لا يثبت استقرار الميول. إعادة التحميل تمسح بيانات الجلسة.",
            "Metres throughout. Takeoff does not establish slope stability. Reload clears this session.",
          )}
        </p>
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
                      forms[0]!.layers
                        .map((_, i) => "A" + (i + 1))
                        .join(" · ") +
                      (s.wet
                        ? " · " +
                          forms[0]!.layers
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
                {t(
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
              {forms.map((v, i) => {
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
                        name: t("التصنيف", "Class"),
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
                          <Field
                            label={t("الطبقة", "Layer") + " " + (j + 1)}
                            value={r.kind}
                            options={{
                              soil: t("تربة", "Soil"),
                              rock: t("صخر", "Rock"),
                            }}
                            change={(kind) => patch({ kind })}
                          />
                          {(Object.keys(fields) as (keyof typeof fields)[]).map(
                            (k) =>
                              (spatial || k !== "thickness") && (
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
                      onClick={() => edit([...v.layers, stratum()])}
                    >
                      {t("إضافة طبقة", "Add layer")}
                    </Button>
                  </fieldset>
                );
              })}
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
              <h3>{t("نطاق سعر الحفر", "Excavation rate scope")}</h3>
              <div className="scFields">
                {(Object.keys(scopeNames) as (keyof typeof scopeNames)[]).map(
                  (k) => (
                    <Field
                      key={k}
                      label={scopeNames[k]}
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
                <Field
                  label={t("الحجم المنفذ بالمسح م³", "Surveyed volume m³")}
                  value={s.asBuilt}
                  change={(asBuilt) => change({ asBuilt })}
                />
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
                      change({ line: { ...line, planned: g.bank.toFixed() } })
                    }
                  >
                    {t("نسخ الصافي للمخطط", "Copy net to planned")}
                  </Button>
                  {actual.value && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        change({ line: { ...line, actual: s.asBuilt } })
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
