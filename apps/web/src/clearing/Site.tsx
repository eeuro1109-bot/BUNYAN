import { Estimate } from "./Estimate.tsx";
import { useMemo, useState } from "react";
import { Button, Card } from "@bunyan/ui";
import {
  siteSurvey,
  gradeZone,
  gradeLayer,
  gradeMaterial,
  haulLeg,
  surveyCSV,
  siteBalance,
  siteHaul,
  siteEquipment,
  gradeTime,
  approve,
  sum,
  requireValue as check,
  type Prior,
} from "@bunyan/clearing";
import { Field, Table, tick } from "./controls.tsx";
import {
  blank,
  attempt,
  show as f,
  set,
  useSheet,
  type T,
  type SoilLine,
} from "./state.ts";
import { SiteViews, MassDiagram } from "./SiteViews.tsx";

const pay = { ...blank, unit: "m3" };
let draft = {
  project: "residential",
  crs: "",
  datum: "",
  metric: false,
  confirmed: false,
  zones: [
    {
      ...gradeZone(),
      id: "G01",
      layers: [{ code: "M1", thickness: "" }],
      fill: "M1",
    },
  ],
  materials: [{ ...gradeMaterial(), code: "M1" }],
  routes: [] as ReturnType<typeof haulLeg>[],
  equipment: [] as ReturnType<typeof siteEquipment>[],
  reference: "م.ب.ع 300",
  edition: "",
  clause: "",
  source: "",
  status: "review",
  survey: "",
  report: "",
  scope: "",
  cut: pay,
  fill: pay,
};
type Draft = typeof draft;
function fields<R extends object>(row: R, edit: (p: Partial<R>) => void) {
  return (
    key: keyof R,
    label: string,
    options?: Record<string, string>,
    area = false,
  ) => (
    <Field
      label={label}
      value={String(row[key])}
      options={options}
      area={area}
      change={(v) => edit({ [key]: v } as Partial<R>)}
    />
  );
}
function replace<R>(rows: R[], item: R, p: Partial<R>) {
  return rows.map((v) => (v === item ? { ...item, ...p } : v));
}
const audit = (l: SoilLine) => JSON.parse(l.audit);
const prior = (rows: SoilLine[]) => rows.map(audit) as Prior[];
export default function Site({ t }: { t: T }) {
  const [s, render] = useState(draft),
    [tab, select] = useState(0),
    [notice, msg] = useState("");
  const sheet = useSheet(),
    {
      bulkLines,
      fillLines,
      soilLines,
      footingLines,
      stripLines,
      trenchLines,
      raftLines,
    } = sheet;
  function change(p: Partial<Draft>) {
    draft = { ...s, ...p };
    if (
      p.zones ||
      p.materials ||
      p.crs !== undefined ||
      p.datum !== undefined ||
      p.metric !== undefined
    ) {
      draft.cut = pay;
      draft.fill = pay;
      draft.confirmed = false;
    }
    if (
      p.reference !== undefined ||
      p.edition !== undefined ||
      p.clause !== undefined ||
      p.source !== undefined
    )
      draft.status = "review";
    render(draft);
    msg("");
  }
  const input = fields(s, change);
  const geometry = useMemo(
    () =>
      attempt(() => {
        check(
          s.metric &&
            s.crs.trim() &&
            s.datum.trim() &&
            !/(4326|degrees|geographic|درجات)/i.test(s.crs),
          "حدّد نظاماً مستوياً مترياً ومرجعاً رأسياً موحداً",
          "Specify projected metric coordinates and one height datum",
        );
        const ids = s.zones.map((z) => z.id.trim());
        check(
          ![...bulkLines, ...fillLines].some((l) =>
            l.zones.some((id) => ids.includes(id)),
          ),
          "معرّف منطقة مسجل مسبقاً",
          "Zone already booked",
        );
        const pits = prior(footingLines),
          strips = prior([...stripLines, ...trenchLines]),
          rafts = prior(raftLines);
        const cuts = bulkLines.map(audit),
          fills = fillLines.map(audit);
        for (const a of [...cuts, ...fills])
          if (a.crs)
            check(
              a.crs === s.crs && a.datum === s.datum,
              "وحّد المرجع مع التسوية المنقولة",
              "Match previously booked grading datum",
            );
        const unmapped =
          !!soilLines.length ||
          [...cuts, ...pits, ...strips, ...rafts].some((a) => !a.mapped) ||
          fills.some(
            (a) =>
              !a.cells.length ||
              a.mapped === false ||
              a.profiles?.length ||
              a.floors?.some((z: { shape: string }) => z.shape === "direct") ||
              a.zones?.some((z: { source: string }) => z.source === "manual"),
          );
        return siteSurvey(
          s.zones,
          {
            pits,
            strips,
            rafts,
            cells: cuts.flatMap((a) => a.cells ?? []),
            unmapped,
          },
          fills.flatMap((a) => a.cells),
          s.confirmed,
        );
      }, t),
    [
      s.zones,
      s.datum,
      s.crs,
      s.metric,
      s.confirmed,
      bulkLines,
      fillLines,
      soilLines,
      footingLines,
      stripLines,
      raftLines,
      t,
    ],
  );
  const g = geometry.value;
  const materials = useMemo(
      () => attempt(() => (g ? siteBalance(g, s.materials) : undefined), t),
      [g, s.materials, t],
    ),
    groups = materials.value;
  const transport = attempt(
      () => (groups ? siteHaul(groups, s.routes) : undefined),
      t,
    ),
    loads = transport.value;
  const time = attempt(() => (g ? gradeTime(g, s.equipment) : undefined), t);
  const codes = Object.fromEntries([
    ["", "—"],
    ...s.materials.map((m) => [m.code, m.code]),
  ]);
  const zones = Object.fromEntries([
    ["", "—"],
    ...s.zones.map((z) => [z.id, z.id]),
  ]);
  const quantities = [
    ["cut", t("القطع الطبيعي", "Bank cut")],
    ["fill", t("الردم المحدول", "Compacted fill")],
  ] as const;
  function submit() {
    const saved = attempt(() => {
      check(
        g &&
          groups &&
          s.scope.trim() &&
          s.survey.trim() &&
          s.report.trim() &&
          s.confirmed,
        "أكمل المراجع والنطاق وتأكيد عدم التكرار في تبويب المسح",
        "Complete records, scope and survey separation confirmation",
      );
      check(
        groups.every(
          (r) => r.m.source.trim() && (!r.fill.gt(0) || r.m.approval.trim()),
        ),
        "وثّق معاملات المواد واعتماد الردم",
        "Document coefficients and fill approval",
      );
      if (s.status === "verified")
        check(
          [s.reference, s.edition, s.clause, s.source].every((v) => v.trim()),
          "أكمل سند التحقق",
          "Complete verification evidence",
        );
      const ids = [
        ...sheet.lines,
        ...soilLines,
        ...bulkLines,
        ...fillLines,
        ...sheet.compactionLines,
        ...footingLines,
        ...stripLines,
        ...raftLines,
        ...trenchLines,
      ].map((l) => l.id);
      check(
        !transport.error && !time.error,
        "راجع بيانات النقل والمعدات",
        "Check entered haulage and plant data",
      );
      const rows: { cut: SoilLine[]; fill: SoilLine[] } = { cut: [], fill: [] };
      for (const [k] of quantities) {
        if (!g[k].gt(0)) continue;
        const item = approve(s[k], [], false, ids);
        ids.push(item.id);
        const mapped = g.results.every((r) => r.map);
        rows[k].push({
          ...item,
          engineering: item.unit === "m3" ? g[k].toFixed() : undefined,
          grading: true,
          zones: s.zones.map((z) => z.id),
          basis: item.unit,
          audit: JSON.stringify({
            ...s,
            grading: true,
            mapped,
            mode: mapped ? "spatial" : "sections",
            forms: s.zones.map((z) => ({ id: z.id, strip: "" })),
            cells: k === "cut" ? g.cuts : g.fills,
          }),
        });
      }
      check(
        rows.cut.length || rows.fill.length,
        "لا توجد كمية",
        "No quantities",
      );
      return rows;
    }, t);
    if (!saved.value) return msg(saved.error);
    set({
      bulkLines: [...bulkLines, ...saved.value.cut],
      fillLines: [...fillLines, ...saved.value.fill],
    });
    msg(t("نُقلت الكميات المقبولة", "Accepted quantities transferred"));
  }
  return (
    <div className="sc">
      <div className="scTitle">
        <span>02 · {t("الأعمال الترابية", "Earthworks")}</span>
        <h2>
          {t("تسوية الموقع والقطع والردم", "Site grading & cut and fill")}
        </h2>
        <p>
          {t(
            "الوحدات م، م²، م³ والكثافات الجافة كغ/م³. تُمسح الجلسة عند إعادة التحميل.",
            "Use m, m², m³ and dry densities in kg/m³. Reload clears this session.",
          )}
        </p>
      </div>
      <div className="scLayout">
        <Card className="card scBody">
          <div className="scTabs">
            {[
              t("المسح والمناطق", "Survey & zones"),
              t("الخريطة والمقاطع", "Map & sections"),
              t("المواد والكتل", "Materials & mass haul"),
              t("النقل والمعدات", "Haulage & plant"),
              t("العقد والكيل", "Contract & BOQ"),
            ].map((label, i) => (
              <button
                key={i}
                aria-pressed={i === tab}
                onClick={() => select(i)}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 0 && (
            <>
              <div className="scFields">
                {input("project", t("نوع المشروع", "Project"), {
                  residential: t("سكني", "Residential"),
                  industrial: t("صناعي", "Industrial"),
                  road: t("طرق", "Roads"),
                  airport: t("مطارات", "Airports"),
                  yard: t("ساحات", "Yards"),
                  major: t("مشاريع كبرى", "Major works"),
                })}
                {input(
                  "crs",
                  t(
                    "النظام المسقط والمنطقة أو الشبكة المحلية",
                    "Projected CRS and zone or local grid",
                  ),
                )}
                {input(
                  "datum",
                  t(
                    "المرجع الرأسي ونقطة الضبط",
                    "Vertical datum and benchmark",
                  ),
                )}
              </div>
              {tick(
                t(
                  "تحققت من أن جميع النقاط والأعمال السابقة بالمتر وبنظام ومرجع رأسي موحد، دون إحداثيات جغرافية.",
                  "I verified metre units, common projected grid and vertical datum including earlier work. No geographic coordinates.",
                ),
                s.metric,
                (metric) => change({ metric }),
              )}
              {s.zones.map((z, i) => {
                const patch = (p: Partial<typeof z>) =>
                    change({ zones: replace(s.zones, z, p) }),
                  field = fields(z, patch);
                const profile = z.mode === "average" || z.mode === "prism";
                return (
                  <fieldset key={i}>
                    <legend>{z.id}</legend>
                    <div className="scFields">
                      {field("id", "Zone ID")}
                      {field("mode", t("طريقة الحصر", "Method"), {
                        plane: t(
                          "سطح منتظم وميول",
                          "Uniform levels and grades",
                        ),
                        grid: t("شبكة مستطيلة", "Rectangular grid"),
                        tin: "TIN",
                        average: t("متوسط المقاطع", "End areas"),
                        prism: t("منشوري بالمنتصف", "Prismoidal"),
                      })}
                      {!profile && (
                        <>
                          {field(
                            "station",
                            t(
                              "محطة المنطقة لمخطط الكتل م",
                              "Zone chainage for mass haul m",
                            ),
                          )}
                          {field("outline", t("الحدود", "Boundary"), {
                            box: t("مستطيل", "Rectangle"),
                            polygon: t("مضلع", "Polygon"),
                          })}
                          {z.outline === "box" ? (
                            <>
                              {field("x", "X min")}
                              {field("y", "Y min")}
                              {field("length", t("الطول X", "Length X"))}
                              {field("width", t("العرض Y", "Width Y"))}
                            </>
                          ) : (
                            field(
                              "boundary",
                              t(
                                "رؤوس X Y بالفاصل ;",
                                "X Y vertices separated by ;",
                              ),
                              undefined,
                              true,
                            )
                          )}
                          {field(
                            "exclude",
                            t(
                              "المستثنى، مضلع لكل سطر X Y بالفاصل ;",
                              "Exclusions, one polygon per row X Y separated by ;",
                            ),
                            undefined,
                            true,
                          )}
                          {z.mode === "plane" &&
                            field(
                              "existing",
                              t("المنسوب الطبيعي", "Existing elevation"),
                            )}
                          {field(
                            "design",
                            t(
                              "منسوب التصميم عند أول رأس للنقاط بلا تصميم",
                              "Design at first corner for points missing design",
                            ),
                          )}
                          {field(
                            "slopeX",
                            t("الميل الطولي X %", "Longitudinal X %"),
                          )}
                          {field(
                            "slopeY",
                            t("الميل العرضي Y %", "Crossfall Y %"),
                          )}
                        </>
                      )}
                    </div>
                    {!profile && z.mode !== "plane" && (
                      <>
                        <p>
                          {t(
                            "النقاط بصيغة ID,X,Y,Existing,Design. التصميم الاختياري يُحسب من المنسوب والميول. لا استقراء خارج الخلايا. استخدم نقطة واحدة لكل إحداثي.",
                            "Use ID,X,Y,Existing,Design. Missing design uses the level and grades. No extrapolation beyond cells. Use unique coordinates.",
                          )}
                        </p>
                        <label>
                          {t("استيراد CSV محلياً", "Import local CSV")}
                          <input
                            type="file"
                            accept=".csv,text/csv"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file) return;
                              if (file.size > 1000000)
                                return msg(
                                  t("الملف أكبر من 1 MB", "File exceeds 1 MB"),
                                );
                              try {
                                const points = await file.text(),
                                  result = attempt(() => surveyCSV(points), t);
                                if (!result.value) return msg(result.error);
                                if (draft !== s)
                                  return msg(
                                    t(
                                      "تغيرت البيانات، أعد الاستيراد",
                                      "Inputs changed, import again",
                                    ),
                                  );
                                patch({ points, tiles: "", breaks: "" });
                                msg(
                                  t(
                                    "عدد النقاط المستوردة ",
                                    "Imported points ",
                                  ) + result.value.length,
                                );
                              } catch {
                                msg(t("تعذرت قراءة الملف", "File read failed"));
                              }
                            }}
                          />
                        </label>
                        {field(
                          "points",
                          t("النقاط، حتى 1500", "Points, up to 1500"),
                          undefined,
                          true,
                        )}
                        {field(
                          "tiles",
                          z.mode === "grid"
                            ? t(
                                "أربعة رموز مرتبة لكل سطر، فارغ للشبكة الكاملة التلقائية",
                                "Four ordered IDs per row or blank for full auto grid",
                              )
                            : t(
                                "ثلاثة رموز نقاط لكل مثلث، مثلث لكل سطر",
                                "Three point IDs per triangle, one triangle per line",
                              ),
                          undefined,
                          true,
                        )}
                        {field(
                          "breaks",
                          t(
                            "خطوط الكسر، رموز رؤوس متتابعة بمسافات، خط لكل سطر",
                            "Breaklines along edges, ordered IDs per line",
                          ),
                          undefined,
                          true,
                        )}
                      </>
                    )}
                    <h3>{t("طبقات القطع من الأعلى", "Cut layers from top")}</h3>
                    {z.layers.map((l, j) => (
                      <div className="scFields" key={j}>
                        <Field
                          label={
                            "A" +
                            (j + 1) +
                            " · " +
                            t("رمز المادة", "Material ID")
                          }
                          value={l.code}
                          change={(code) =>
                            patch({ layers: replace(z.layers, l, { code }) })
                          }
                        />
                        {!profile && j < z.layers.length - 1 && (
                          <Field
                            label={t(
                              "السماكة الرأسية م",
                              "Vertical thickness m",
                            )}
                            value={l.thickness}
                            change={(thickness) =>
                              patch({
                                layers: replace(z.layers, l, { thickness }),
                              })
                            }
                          />
                        )}
                        {z.layers.length > 1 && (
                          <Button
                            variant="quiet"
                            onClick={() =>
                              patch({ layers: z.layers.filter((a) => a !== l) })
                            }
                          >
                            {t("حذف طبقة", "Remove layer")}
                          </Button>
                        )}
                      </div>
                    ))}
                    <Button
                      variant="outline"
                      onClick={() =>
                        patch({ layers: [...z.layers, gradeLayer()] })
                      }
                    >
                      {t("إضافة طبقة", "Add layer")}
                    </Button>
                    {field(
                      "fill",
                      t("رمز مادة الردم المطلوبة", "Required fill material ID"),
                    )}
                    {profile &&
                      field(
                        "profiles",
                        t(
                          "مساحات صافية، كل سطر محطة م ثم ردم م² ثم قطع م² لكل طبقة بالترتيب. للمنشور أدخل منتصف كل فترة.",
                          "Net rows: chainage m, fill m², then cut m² per layer in order. Include true midpoints for prisms.",
                        ),
                        undefined,
                        true,
                      )}
                    {s.zones.length > 1 && (
                      <Button
                        variant="quiet"
                        onClick={() =>
                          change({ zones: s.zones.filter((q) => q !== z) })
                        }
                      >
                        {t("حذف المنطقة", "Remove zone")}
                      </Button>
                    )}
                  </fieldset>
                );
              })}
              <Button
                onClick={() => change({ zones: [...s.zones, gradeZone()] })}
              >
                {t("إضافة منطقة", "Add zone")}
              </Button>
              {tick(
                t(
                  "تحققت من عدم تداخل المقاطع والمناطق وفصل الإزالة السطحية والأعمال السابقة غير الموقعة. الحجوم الموقعة السابقة تُستبعد هندسياً.",
                  "I checked sections and zones do not overlap and excluded prior stripping and unmapped work. Previous mapped volumes are clipped automatically.",
                ),
                s.confirmed,
                (confirmed) => change({ confirmed }),
              )}
            </>
          )}
          {g && tab === 1 && <SiteViews g={g} t={t} />}
          {tab === 2 && (
            <>
              <p>
                {t(
                  "رمز مستقل لكل مادة متجانسة معتمدة. لا تخلط أنواع التربة والصخور. للمواد غير المعتمدة أدخل صلاحية صفراً. حدّد الكثافة المحدولة أو اشتقها من الانكماش لنفس الكتلة.",
                  "One ID per approved compatible material. Keep soil and rock separate. Use zero reuse without approval. Enter compacted density or same-mass shrinkage.",
                )}
              </p>
              {s.materials.map((m, i) => {
                const input = fields(m, (p) =>
                  change({ materials: replace(s.materials, m, p) }),
                );
                return (
                  <fieldset key={i}>
                    <legend>{m.code}</legend>
                    <div className="scFields">
                      {input("code", t("رمز المادة", "Material ID"))}
                      {input("kind", t("الصنف", "Class"), {
                        "": "—",
                        soil: t("تربة", "Soil"),
                        rock: t("صخر", "Rock"),
                        topsoil: t("تربة سطحية", "Topsoil"),
                        reject: t("غير صالحة", "Unsuitable"),
                      })}
                      {input("bank", t("الجافة الطبيعية", "Dry bank"))}
                      {input("swell", t("الانتفاخ %", "Swell %"))}
                      {input(
                        "loose",
                        t("الجافة المفككة للنقل", "Dry loose for transport"),
                      )}
                      {!["reject", "topsoil"].includes(m.kind) && (
                        <>
                          {input(
                            "compacted",
                            t("الجافة المحدولة", "Dry compacted"),
                          )}
                          {input(
                            "shrink",
                            t("الانكماش البديل %", "Alternative shrinkage %"),
                          )}
                          {input("reuse", t("الصالح %", "Reusable %"))}
                          {input(
                            "loss",
                            t("الفاقد من الصالح %", "Loss of reusable %"),
                          )}
                          {input(
                            "approval",
                            t(
                              "الفحوصات وموافقة المهندس",
                              "Tests and engineer approval",
                            ),
                          )}
                        </>
                      )}
                      {input(
                        "source",
                        t(
                          "مصدر التصنيف والمعاملات",
                          "Classification and coefficient source",
                        ),
                      )}
                    </div>
                    {s.materials.length > 1 && (
                      <Button
                        variant="quiet"
                        onClick={() =>
                          change({
                            materials: s.materials.filter((v) => v !== m),
                          })
                        }
                      >
                        {t("حذف المادة", "Remove material")}
                      </Button>
                    )}
                  </fieldset>
                );
              })}
              <Button
                onClick={() =>
                  change({ materials: [...s.materials, gradeMaterial()] })
                }
              >
                {t("إضافة مادة", "Add material")}
              </Button>
              {groups && (
                <>
                  <Table
                    heads={[
                      "ID",
                      t("طبيعي م³", "Bank m³"),
                      t("مفكك م³", "Loose m³"),
                      t("قطع كغ", "Cut kg"),
                      t("صالح كغ", "Reusable kg"),
                      t("متاح كغ", "Available kg"),
                      t("ممكن محدول م³", "Possible fill m³"),
                      t("مطلوب كغ", "Required kg"),
                      t("عجز كغ", "Import kg"),
                      t("فائض كغ", "Surplus kg"),
                    ]}
                    rows={groups.map((r) => [
                      r.m.code,
                      ...[
                        r.cut,
                        r.loose,
                        r.mass,
                        r.reusable,
                        r.available,
                        r.capacity,
                        r.required,
                        r.imported,
                        r.surplus,
                      ].map(f),
                    ])}
                  />
                  {groups.map((r) => (
                    <MassDiagram group={r} key={r.m.code} t={t} />
                  ))}
                </>
              )}
            </>
          )}
          {tab === 3 && (
            <>
              <p>
                {t(
                  "أدخل مسافة المسار الفعلية باتجاه واحد. اترك الكتلة فارغة لتخصيص الأصغر من المتاح والطلب حسب ترتيب الصفوف. افصل الفائض عن المواد غير الصالحة.",
                  "Enter actual one-way road distance. Blank mass allocates the lesser of remaining supply and demand in row order. Separate surplus from rejects.",
                )}
              </p>
              {s.routes.map((r, i) => {
                const field = fields(r, (p) =>
                  change({ routes: replace(s.routes, r, p) }),
                );
                return (
                  <fieldset key={i}>
                    <legend>
                      {t("مسار", "Route")} {i + 1}
                    </legend>
                    <div className="scFields">
                      {field("code", t("المادة", "Material"), codes)}
                      {field("from", t("من", "From"), {
                        ...zones,
                        IMPORT: t("مصدر خارجي", "Borrow"),
                      })}
                      {field("to", t("إلى", "To"), {
                        ...zones,
                        SURPLUS: t("فائض", "Surplus"),
                        WASTE: t("غير مستخدم", "Unusable"),
                      })}
                      {field("mass", t("الجافة كغ", "Dry kg"))}
                      {field("moisture", t("رطوبة النقل %", "Haul moisture %"))}
                      {field("capacity", t("السعة م³", "Capacity m³"))}
                      {field("eta", "η (0,1]")}
                      {field("payload", t("الحمولة طن", "Payload t"))}
                      {field("distance", t("المسافة كم", "Distance km"))}
                    </div>
                    <Button
                      variant="quiet"
                      onClick={() =>
                        change({ routes: s.routes.filter((a) => a !== r) })
                      }
                    >
                      {t("حذف المسار", "Remove route")}
                    </Button>
                  </fieldset>
                );
              })}
              <Button
                onClick={() => change({ routes: [...s.routes, haulLeg()] })}
              >
                {t("إضافة مسار نقل", "Add haul route")}
              </Button>
              {loads && (
                <Table
                  heads={[
                    t("المادة", "Material"),
                    t("المسار", "Route"),
                    "kg",
                    "m³",
                    t("رطب طن", "Wet t"),
                    t("نقلات", "Trips"),
                    "km",
                    "t·km",
                  ]}
                  rows={loads.map((r) => [
                    r.l.code,
                    r.l.from + " → " + r.l.to,
                    ...[r.mass, r.volume, r.wet, r.trips, r.km, r.work].map(f),
                  ])}
                />
              )}
              {loads?.map((r, i) => (
                <p key={i} className="scMath">
                  V = {f(r.mass)} /{" "}
                  {s.materials.find((m) => m.code === r.l.code)?.loose} ={" "}
                  {f(r.volume)} m³ · M wet = {f(r.mass)} × (1 + {r.l.moisture}
                  /100) / 1000 = {f(r.wet)} t · N = {r.trace} · D = {f(r.trips)}{" "}
                  × {r.l.distance} = {f(r.km)} km
                </p>
              ))}
              <h3>
                {t(
                  "زمن المعدات لكل عملية مستقلة",
                  "Equipment time per independent operation",
                )}
              </h3>
              {s.equipment.map((r, i) => {
                const field = fields(r, (p) =>
                  change({ equipment: replace(s.equipment, r, p) }),
                );
                return (
                  <div key={i} className="scFields">
                    {field("name", t("المعدة", "Plant"))}
                    {field(
                      "basis",
                      t("العملية", "Operation"),
                      Object.fromEntries(quantities),
                    )}
                    {field(
                      "rate",
                      t("الإنتاجية الاسمية م³/ساعة", "Nominal m³/h"),
                    )}
                    {field("efficiency", "η (0,1]")}
                    {field("count", t("العدد", "Count"))}
                    <Button
                      variant="quiet"
                      onClick={() =>
                        change({
                          equipment: s.equipment.filter((a) => a !== r),
                        })
                      }
                    >
                      {t("حذف", "Remove")}
                    </Button>
                  </div>
                );
              })}
              <Button
                onClick={() =>
                  change({ equipment: [...s.equipment, siteEquipment()] })
                }
              >
                {t("إضافة معدة", "Add equipment")}
              </Button>
              {time.value?.map((r, i) => (
                <p className="scMath" key={i}>
                  {r.name} · T = {f(r.v)} / ({r.count} × {r.rate} ×{" "}
                  {r.efficiency}) = {f(r.hours)} h
                </p>
              ))}
              {transport.error && <p role="status">{transport.error}</p>}
              {time.error && <p role="status">{time.error}</p>}
            </>
          )}
          {tab === 4 && (
            <>
              <p>
                {t(
                  "التوثيق وفق سند المستخدم. راجع النص العراقي المنطبق وأولوية العقد. لا يثبت الحصر صلاحية التربة. أدخل لكل عملية موجبة بنداً مستقلاً.",
                  "User-supplied evidence. Verify applicable Iraqi text and contract precedence. Takeoff does not establish suitability. Enter separate lines for each positive operation.",
                )}
              </p>
              <div className="scFields">
                {input(
                  "reference",
                  t(
                    "رقم المواصفة المدنية أو الطرق والجسور",
                    "Civil or roads and bridges standard number",
                  ),
                )}
                {input("edition", t("الإصدار", "Edition"))}
                {input("clause", t("الفقرة", "Clause"))}
                {input("source", t("المصدر", "Source"))}
                {input("status", t("التوثيق", "Verification"), {
                  review: t("يحتاج إلى مراجعة", "Needs review"),
                  verified: t(
                    "تم التحقق رسمياً وفق السند",
                    "Officially verified per evidence",
                  ),
                  unavailable: t("المرجع غير متوفر", "Unavailable"),
                })}
                {input(
                  "survey",
                  t("المخطط المساحي وإصداره", "Survey drawing and revision"),
                )}
                {input(
                  "report",
                  t(
                    "التقرير الجيوتقني وإصداره",
                    "Geotechnical record and revision",
                  ),
                )}
                {input(
                  "scope",
                  t(
                    "نطاق الكيل والنقل والاستثناءات",
                    "Measurement, haulage and exclusions",
                  ),
                )}
              </div>
              {quantities.map(([k, label]) => {
                const r = s[k],
                  field = fields(r, (p) => change({ [k]: { ...r, ...p } }));
                if (g && g[k].isZero()) return null;
                return (
                  <fieldset key={k}>
                    <legend>
                      {label} · {f(g?.[k])} m³
                    </legend>
                    <div className="scFields">
                      {field("id", "Item ID")}
                      <Field
                        label={t("وحدة العقد", "Contract unit")}
                        options={{ m3: "m³", m2: "m²", t: "t", ls: "LS" }}
                        value={r.unit}
                        change={(unit) => change({ [k]: { ...pay, unit } })}
                      />
                      {field("planned", t("المخطط", "Planned"))}
                      {field("actual", t("المنفذ", "Executed"))}
                      {field("accepted", t("المقبول", "Accepted"))}
                      {field("contract", t("سند العقد", "Contract clause"))}
                      {field("approval", t("اعتماد المشرف", "Approval"))}
                    </div>
                    {g && r.unit === "m3" && (
                      <Button
                        variant="outline"
                        onClick={() =>
                          change({ [k]: { ...r, planned: g[k].toFixed() } })
                        }
                      >
                        {t("نسخ الحجم إلى المخطط", "Copy volume to planned")}
                      </Button>
                    )}
                  </fieldset>
                );
              })}
              <Button onClick={submit}>
                {t("نقل المقبول إلى BOQ", "Transfer accepted to BOQ")}
              </Button>{" "}
              <a href="#/boq">{t("فتح الجدول", "View BOQ")}</a>
            </>
          )}
          {g && tab < 2 && (
            <Table
              heads={[
                "ID",
                t("الصافي م²", "Net m²"),
                t("القطع م³", "Cut m³"),
                t("الردم م³", "Fill m³"),
              ]}
              rows={g.results.map((r) => [
                r.id,
                f(r.area),
                f(r.cut),
                f(r.fill),
              ])}
            />
          )}
          <p role="status">{notice}</p>
          {(geometry.error || (tab >= 2 && materials.error)) && (
            <p className="scError" role="status">
              {geometry.error || materials.error}
            </p>
          )}
        </Card>
        <Card className="card scStats">
          <h2>{t("حصيلة التسوية", "Grading quantities")}</h2>
          {quantities.map(([k]) => (
            <Estimate
              t={t}
              key={k}
              path="grading"
              part={k}
              net={g?.[k]}
              inputs={s}
              id={s[k].id}
              assign={(id) => change({ [k]: { ...s[k], id } })}
            />
          ))}
          <dl aria-live="polite">
            {[
              [t("المساحة م²", "Area m²"), f(g?.area)],
              [t("القطع الطبيعي م³", "Bank cut m³"), f(g?.cut)],
              [t("الردم المحدول م³", "Compacted fill m³"), f(g?.fill)],
              [
                t("القطع المفكك م³", "Loose cut m³"),
                f(groups && sum(groups.map((r) => r.loose))),
              ],
              [
                t("العجز كغ", "Shortage kg"),
                f(groups && sum(groups.map((r) => r.imported))),
              ],
              [
                t("الفائض كغ", "Surplus kg"),
                f(groups && sum(groups.map((r) => r.surplus))),
              ],
              [
                t("النقلات المخصصة", "Allocated trips"),
                f(loads?.length ? sum(loads.map((r) => r.trips)) : null),
              ],
              [
                t("المسافة المحملة كم", "Loaded km"),
                f(loads?.length ? sum(loads.map((r) => r.km)) : null),
              ],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd dir="ltr">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}
