import {
  type materials,
  type trees,
  type haul,
  type Row,
} from "@bunyan/clearing";
import { type T, show, useSheet, set } from "./state.ts";
import { fields, Field, Rows, Table, tick } from "./controls.tsx";
const statuses = (t: T) => ({
  estimate: t("تقدير مستخدم", "User estimate"),
  review: t("للمراجعة", "For review"),
  survey: t("قياس موقعي", "Field measurement"),
  document: t("موثّق حسب المستخدم", "Documented by user"),
});
function zoneOptions(rows: Row[]) {
  return Object.fromEntries(
    rows.filter((r) => !r.reason).map((r) => [r.id, r.id + " " + r.note]),
  );
}
export function Waste({
  t,
  data,
}: {
  t: T;
  data: ReturnType<typeof materials> | undefined;
}) {
  const s = useSheet();
  const kinds: Record<string, string> = {
    general: t("عامة", "General"),
    grass: t("أعشاب ونباتات", "Grass"),
    shrubs: t("شجيرات", "Shrubs"),
    trees: t("أشجار وجذور", "Trees and roots"),
    wood: t("خشبية", "Wood"),
    concrete: t("خرسانية", "Concrete"),
    brick: t("طابوق وبلوك", "Masonry"),
    metal: t("معدنية", "Metal"),
    mixed: t("مختلطة", "Mixed"),
    custom: t("مخصصة", "Custom"),
    hazard: t("خطرة أو ملوثة", "Hazardous or contaminated"),
  };
  return (
    <>
      <p>
        {t(
          "أدخل مساحة الانتشار الفعلية لكل تجمع دون تكرار. لا تجمع الكومة مع طبقتها الأصلية.",
          "Use actual spread areas. Do not count a heap and its original layer twice.",
        )}
      </p>
      <Rows t={t} group="debris">
        {(r, update) => {
          const f = fields(r, (p) => {
            if (p.form) update({ ...p, a: "", b: "", c: "", survey: "" });
            else if (p.state)
              update({
                ...p,
                swell: "",
                swellSource: "",
                density: "",
                source: "",
                status: "estimate",
                swellStatus: "estimate",
              });
            else update(p);
          });
          return (
            <>
              {f("kind", t("المخلفات", "Waste"), kinds)}
              {f("zone", "Zone ID", {
                "": t("حدد منطقة", "Select zone"),
                ...zoneOptions(s.zones),
              })}
              {f("note", t("وصف التجمع", "Description"))}
              {r.kind === "hazard" ? (
                <strong>
                  {t(
                    "بند متخصص للمراجعة، مستبعد من الحساب والنقل",
                    "Specialist review required, excluded from totals and haulage",
                  )}
                </strong>
              ) : (
                <>
                  {f("form", t("الحالة الهندسية", "Geometry"), {
                    manual: t("حجم مقاس", "Measured volume"),
                    layer: t("انتشار بسماكة", "Spread layer"),
                    cone: t("كومة مخروطية", "Cone"),
                    frustum: t("مخروط ناقص", "Frustum"),
                    prism: t("كومة منشورية", "Prism"),
                  })}
                  {r.form === "manual" ? (
                    f("a", "V (m³)")
                  ) : (
                    <>
                      {f(
                        "a",
                        r.form === "layer"
                          ? "A (m²)"
                          : r.form === "prism"
                            ? "A base (m²)"
                            : r.form === "frustum"
                              ? "R (m)"
                              : "r (m)",
                      )}
                      {r.form === "frustum" && f("c", "r (m)")}
                      {f(
                        "b",
                        r.form === "layer"
                          ? t("السماكة", "Thickness")
                          : "h (m)",
                      )}
                      {r.form === "layer"
                        ? f("thickness", t("وحدة السماكة", "Unit"), {
                            mm: "mm",
                            cm: "cm",
                            m: "m",
                          })
                        : f(
                            "survey",
                            t(
                              "تقديري ما لم يذكر سند مسح معتمد",
                              "Estimated unless approved survey cited",
                            ),
                          )}
                    </>
                  )}
                  {f("state", t("حالة القياس", "Volume state"), {
                    loose: t("مفكك بالفعل", "Already loose"),
                    original: t("قبل التفكيك", "Original"),
                  })}
                  {r.state === "original" && (
                    <>
                      {f(
                        "swell",
                        t("زيادة الحجم % · اختياري", "Swell % · optional"),
                      )}
                      {r.swell &&
                        f(
                          "swellSource",
                          t(
                            "مصدر الزيادة · مدخل مستخدم",
                            "Swell source · user supplied",
                          ),
                        )}
                      {r.swell &&
                        f(
                          "swellStatus",
                          t("حالة الزيادة", "Swell status"),
                          statuses(t),
                        )}
                    </>
                  )}
                  {f(
                    "density",
                    t(
                      "كثافة حجمية بنفس حالة القياس kg/m³",
                      "Bulk density in measured state kg/m³",
                    ),
                  )}
                  {r.density && (
                    <>
                      {f("source", t("مصدر الكثافة", "Density source"))}
                      {f(
                        "status",
                        t("الحالة حسب الإدخال", "Reported status"),
                        statuses(t),
                      )}
                    </>
                  )}
                  {f(
                    "group",
                    t(
                      "رمز تحميل مشترك للمواد المتوافقة فقط",
                      "Shared haul code for compatible loads only",
                    ),
                  )}
                </>
              )}
            </>
          );
        }}
      </Rows>
      <p>
        {t(
          "عند اختلاف حالات القياس، يمثل مجموع الأحجام قياسات كل صف بحالته. استخدم الحجم المفكك للنقل.",
          "For mixed states the measured total sums rows as recorded. Use loose volume for haulage.",
        )}
      </p>
      <p>
        {t(
          "اترك رمز التحميل فارغاً للفصل. لا تدخل كثافة المادة الصلبة. لا تُحسب الكتلة الكلية إذا نقصت كثافة، ولا الحجم المفكك إذا غابت الزيادة للحالة الأصلية.",
          "Blank codes separate loads. Never use solid density. Missing densities or swell leave affected totals unavailable.",
        )}
      </p>
      {data && (
        <>
          <Table
            heads={[
              "ID",
              t("النوع", "Type"),
              "A m²",
              "t",
              "ρ",
              "V m³",
              "kg",
              "t mass",
              t("مفكك m³", "Loose m³"),
            ]}
            rows={data.parts.map((p) => [
              p.row.id,
              kinds[p.row.kind]!,
              p.row.form === "layer" ? p.row.a : "—",
              p.area ? p.row.b + " " + p.row.thickness : "—",
              p.row.density || "—",
              show(p.volume),
              show(p.kg),
              show(p.kg?.div(1000)),
              show(p.loose),
            ])}
          />
          {data.parts.map((p) => (
            <p className="scMath" key={p.row.id}>
              {p.row.id} · {p.trace.join(" · ")}
            </p>
          ))}
          {data.average && (
            <p className="scMath">
              ΣAt = {show(data.layerVolume)} m³ · t_avg ={" "}
              {show(data.layerVolume)} / {show(data.area)} ={" "}
              {show(data.average)} m
            </p>
          )}
        </>
      )}
    </>
  );
}
export function Planting({
  t,
  data,
}: {
  t: T;
  data: ReturnType<typeof trees> | undefined;
}) {
  const s = useSheet();
  const actions = {
    keep: t("محافظة", "Keep"),
    cut: t("قص", "Cut"),
    remove: t("اقتلاع", "Grub"),
    move: t("نقل", "Relocate"),
  };
  return (
    <>
      {s.road && (
        <p>
          {t(
            "تصنيف R2 يدوي حسب الفقرة الموثقة بالمشروع فقط. لا توجد حدود أقطار متحقق منها أو استحقاقات تلقائية.",
            "Use documented project R2 classification only. No verified thresholds or automatic payment.",
          )}
        </p>
      )}
      <Rows group="plants" t={t}>
        {(r, update) => {
          const f = fields(r, (p) =>
            update({ ...p, ...(p.size ? { a: "" } : {}), confirmed: false }),
          );
          return (
            <>
              {f("number", t("رقم الشجرة", "Tree ID"))}
              {f("zone", "Zone ID", {
                "": t("حدد منطقة", "Select zone"),
                ...zoneOptions(s.zones),
              })}
              {f("species", t("النوع", "Species"))}
              {f("count", t("العدد", "Count"))}
              {f("size", t("طريقة القياس", "Method"), {
                diameter: t("قطر", "Diameter"),
                circumference: t("محيط", "Circumference"),
              })}
              {f("a", r.size === "diameter" ? "d (cm)" : "C (cm)")}
              {f("b", t("ارتفاع القياس (م)", "Measurement height (m)"))}
              {f("action", t("الإجراء", "Action"), actions)}
              {f("reference", t("السند الفني", "Technical reference"))}
              {s.road && (
                <>
                  {f("clause", t("فقرة المشروع", "Project clause"), {
                    "": "—",
                    ...Object.fromEntries(
                      [1, 2, 3, 4, 5].map((i) => ["R2-0" + i, "R2-0" + i]),
                    ),
                  })}
                  {r.clause && (
                    <>
                      {f(
                        "classification",
                        t(
                          "تصنيف النبات والجذور حسب السند",
                          "Documented plant/root class",
                        ),
                      )}
                      {f(
                        "minDiameter",
                        t(
                          "أدنى قطر شامل حسب السند (سم) · اختياري",
                          "Documented minimum inclusive (cm) · optional",
                        ),
                      )}
                      {f(
                        "maxDiameter",
                        t(
                          "أعلى قطر شامل حسب السند (سم) · اختياري",
                          "Documented maximum inclusive (cm) · optional",
                        ),
                      )}
                      {tick(
                        t(
                          "راجعت التصنيف والحدود في الفقرة المحددة",
                          "I checked the classification and limits against the clause",
                        ),
                        r.confirmed,
                        (confirmed) => update({ confirmed }),
                      )}
                    </>
                  )}
                </>
              )}
            </>
          );
        }}
      </Rows>
      {data && (
        <Table
          heads={[
            "ID",
            t("نوع", "Species"),
            "N",
            "d (cm)",
            "h (m)",
            t("الإجراء", "Action"),
            t("السند", "Source"),
            ...(s.road ? ["R2"] : []),
          ]}
          rows={data.entries.map((p, i) => {
            const r = s.plants[i]!;
            return [
              r.number,
              r.species,
              p.count.toString(),
              (r.size === "circumference" ? r.a + " / π = " : "") +
                show(p.diameter),
              r.b,
              actions[r.action as keyof typeof actions],
              r.reference,
              ...(s.road ? [p.classification || "—"] : []),
            ];
          })}
        />
      )}
      <p>
        {t("تُستبعد الأشجار المحفوظة.", "Preserved trees excluded.")} N ={" "}
        {show(data?.total)}
      </p>
    </>
  );
}
export function Transport({
  t,
  data,
}: {
  t: T;
  data: ReturnType<typeof haul> | undefined;
}) {
  const s = useSheet();
  const labels = {
    capacity: t("صندوق الشاحنة m³", "Truck volume m³"),
    payload: t("الحمولة الصافية t", "Net payload t"),
    eta: "η (0 < η ≤ 1)",
    out: t("إلى المكب المعتمد km", "To approved disposal km"),
    back: t("العودة km", "Return km"),
    source: t(
      "مصدر الاستغلال · إدخال مستخدم",
      "Utilization source · user input",
    ),
    status: t("حالة المعامل", "Factor status"),
  };
  return (
    <>
      {tick(t("تفعيل تخطيط النقل", "Plan haulage"), s.haul, (v) =>
        set({ haul: v }),
      )}
      {s.haul && (
        <div className="scFields">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
            <Field
              key={k}
              options={k === "status" ? statuses(t) : undefined}
              label={labels[k]}
              value={s.truck[k]}
              change={(v) => set({ truck: { ...s.truck, [k]: v } })}
            />
          ))}
        </div>
      )}
      {data && (
        <>
          <p className="scMath">
            C = {s.truck.capacity} × {s.truck.eta} = {show(data.effective)} m³
          </p>
          <Table
            heads={["ID", "N volume", "N weight", "N final"]}
            rows={data.loads.map((l) => [
              l.ids.join(" + "),
              l.nv.toString(),
              l.nw.toString(),
              l.n.toString(),
            ])}
          />
          {data.loads.map((l) => (
            <p key={l.ids[0]} className="scMath">
              {l.trace}
            </p>
          ))}
          <p className="scMath">
            D = {data.trips.toString()} × {s.truck.out} = {show(data.loaded)} km
            · D ↔ = {data.trips.toString()} × ({s.truck.out} + {s.truck.back}) ={" "}
            {show(data.round)} km
          </p>
        </>
      )}
    </>
  );
}
