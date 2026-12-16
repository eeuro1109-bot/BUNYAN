import { Button } from "@bunyan/ui";
import {
  compactionReferences as refs,
  documented,
  densityReading,
  type Evidence,
  type DensityInput,
  type FieldReading,
  type ProctorInput,
  type Fraction,
  type Oversize,
  type Acceptance,
} from "@bunyan/clearing";
import { Field, tick } from "../controls.tsx";
import { attempt, show as f, type T } from "../state.ts";
export const evidence = (number = ""): Evidence => ({
  number,
  edition: "",
  source: "",
  clause: "",
  adoption: "",
  status: "review",
});
export const status = (s: Acceptance | undefined, t: T) =>
  s === "pass"
    ? t("مطابق", "Pass")
    : s === "fail"
      ? t("غير مطابق", "Fail")
      : t("بيانات غير كافية", "Insufficient data");
export function inputs<R extends object>(value: R, edit: (v: R) => void) {
  return (key: keyof R, label: string, options?: Record<string, string>) => (
    <Field
      label={label}
      value={String(value[key] ?? "")}
      options={options}
      change={(v) => edit({ ...value, [key]: v })}
    />
  );
}
export function replace<R>(rows: R[], index: number, value: R) {
  return rows.map((r, i) => (i === index ? value : r));
}
export function RecordFields({
  r,
  title,
  edit,
  t,
  options = [],
}: {
  r: Evidence;
  title: string;
  edit: (r: Evidence) => void;
  t: T;
  options?: readonly string[];
}) {
  const field = inputs(r, (value) =>
    edit(value.status === r.status ? { ...value, status: "review" } : value),
  );
  return (
    <details>
      <summary>
        {title} · {r.number} ·{" "}
        {documented(r)
          ? t("موثّق", "Documented")
          : t("غير مكتمل", "Unconfirmed")}
      </summary>
      {options.length > 0 && (
        <div className="scFlex">
          {options.map((n) => (
            <Button key={n} variant="outline" onClick={() => edit(evidence(n))}>
              {n}
            </Button>
          ))}
        </div>
      )}
      <div className="scFields">
        {field("number", t("المرجع ورقمه", "Reference and number"))}
        {field("edition", t("الإصدار", "Edition"))}
        {field("clause", t("الفقرة", "Clause"))}
        {field("source", t("المصدر", "Source"))}
        {field("adoption", t("سند اعتماد المشروع", "Project adoption record"))}
        {field("status", t("حالة التوثيق", "Verification"), {
          review: t("يحتاج إلى مراجعة", "Needs review"),
          verified: t(
            "تم التحقق رسمياً وفق السند",
            "Officially verified per evidence",
          ),
          unavailable: t("المرجع غير متوفر", "Unavailable"),
        })}
      </div>
      {r.status === "verified" && !documented(r) && (
        <p role="status">
          {t(
            "أكمل جميع حقول السند لتفعيل المقارنة.",
            "Complete all evidence fields for assessment.",
          )}
        </p>
      )}
    </details>
  );
}
export function Reading({
  r,
  edit,
  t,
}: {
  r: DensityInput;
  edit: (v: DensityInput) => void;
  t: T;
}) {
  const field = inputs(r, edit);
  const result = attempt(() => densityReading(r), t);
  return (
    <>
      <div className="scFields">
        {field("dry", t("الكثافة الجافة كغ/م³", "Dry density kg/m³"))}
        {field("wet", t("الكثافة الرطبة كغ/م³", "Wet density kg/m³"))}
        {!r.sample && field("moisture", t("الرطوبة %", "Moisture %"))}
      </div>
      <details>
        <summary>
          {t(
            "الحساب من أوزان العينة وحجمها",
            "Calculate from sample masses and volume",
          )}
        </summary>
        <div className="scFields">
          {field("wetKg", t("كتلة العينة الرطبة كغ", "Wet mass kg"))}
          {field("sampleVolume", t("حجم عينة الكثافة م³", "Density sample m³"))}
        </div>
        {tick(
          t(
            "حساب الرطوبة من كتلتي عينة التجفيف",
            "Calculate moisture from oven sample",
          ),
          !!r.sample,
          (on) => {
            const { sample, ...rest } = r;
            edit(
              on
                ? { ...rest, moisture: "", sample: { wetKg: "", dryKg: "" } }
                : rest,
            );
          },
        )}
        {r.sample && (
          <div className="scFields">
            {inputs(r.sample, (sample) => edit({ ...r, sample }))(
              "wetKg",
              t("قبل التجفيف كغ", "Before drying kg"),
            )}
            {inputs(r.sample, (sample) => edit({ ...r, sample }))(
              "dryKg",
              t("بعد التجفيف كغ", "After drying kg"),
            )}
          </div>
        )}
      </details>
      {result.error ? (
        <p role="status" className="scError">
          {result.error}
        </p>
      ) : (
        result.value?.dry && (
          <p className="scMath">
            ρ dry = {f(result.value.dry)} kg/m³ · w = {f(result.value.w)}%
          </p>
        )
      )}
    </>
  );
}
type Sample = { fraction: Fraction; correction?: Oversize };
export function FractionFields<R extends Sample>({
  r,
  edit,
  t,
}: {
  r: R;
  edit: (value: R) => void;
  t: T;
}) {
  const o = r.correction;
  const update = (correction: Oversize) => edit({ ...r, correction });
  function remove(fraction: Fraction) {
    const { correction, ...rest } = r;
    edit({ ...rest, fraction } as R);
  }
  return (
    <>
      <Field
        label={t("أساس العينة", "Sample fraction")}
        value={r.fraction}
        options={{
          whole: t("كامل المادة", "Whole material"),
          fine: t("الجزء المار بعد استبعاد الكبير", "Undersize fraction"),
        }}
        change={(v) => remove(v as Fraction)}
      />
      {r.fraction === "fine" &&
        tick(
          t("تصحيح الحبيبات كبيرة الحجم", "Oversize correction"),
          !!o,
          (on) =>
            on
              ? update({
                  method: "additiveVolumes",
                  coarseDensity: "",
                  sieveMm: "",
                  dryPercent: "",
                  reference: evidence(),
                })
              : remove("fine"),
        )}
      {o && (
        <fieldset>
          <legend>
            {t("تحويل إلى كامل المادة", "Correct to whole material")}
          </legend>
          <Field
            label={t("الطريقة المعتمدة", "Approved procedure")}
            value={o.method}
            options={{
              additiveVolumes: t(
                "جمع الحجوم بحسب الكسور الكتلية الجافة",
                "Additive volumes by dry mass fractions",
              ),
              certified: t(
                "نتيجة مصححة من المختبر",
                "Corrected laboratory result",
              ),
            }}
            change={(v) => {
              const base = {
                sieveMm: o.sieveMm,
                dryPercent: o.dryPercent,
                reference: evidence(),
              };
              update(
                v === "certified"
                  ? {
                      ...base,
                      method: "certified",
                      correctedDry: "",
                      report: "",
                    }
                  : { ...base, method: "additiveVolumes", coarseDensity: "" },
              );
            }}
          />
          <div className="scFields">
            {inputs(o, update)(
              "sieveMm",
              t("فتحة المنخل مم", "Sieve opening mm"),
            )}
            {inputs(o, update)(
              "dryPercent",
              t("نسبة الكبير من الكتلة الجافة %", "Oversize by dry mass %"),
            )}
            {o.method === "certified" ? (
              <>
                {inputs(o, (v) => update(v))(
                  "correctedDry",
                  t("الكثافة المصححة كغ/م³", "Corrected density kg/m³"),
                )}
                {inputs(o, (v) => update(v))(
                  "correctedMoisture",
                  t("الرطوبة المصححة %", "Corrected moisture %"),
                )}
                {inputs(o, (v) => update(v))(
                  "report",
                  t("تقرير التصحيح", "Correction report"),
                )}
              </>
            ) : (
              <>
                {inputs(o, (v) => update(v))(
                  "coarseDensity",
                  t(
                    "كثافة الجزء الكبير الجافة كغ/م³",
                    "Dry coarse density kg/m³",
                  ),
                )}
                {inputs(o, (v) => update(v))(
                  "coarseMoisture",
                  t("رطوبة الجزء الكبير %", "Coarse moisture %"),
                )}
              </>
            )}
          </div>
          <RecordFields
            title={t("سند التصحيح", "Correction evidence")}
            r={o.reference}
            edit={(reference) => update({ ...o, reference })}
            t={t}
          />
        </fieldset>
      )}
    </>
  );
}
export function Laboratory({
  lab,
  edit,
  t,
}: {
  lab: ProctorInput;
  edit: (v: ProctorInput) => void;
  t: T;
}) {
  const input = inputs(lab, edit);
  return (
    <>
      <div className="scFields">
        {input("id", t("رقم تقرير بروكتور", "Proctor report ID"))}
        <Field
          label={t("طريقة بروكتور", "Proctor method")}
          value={lab.method}
          options={{
            standard: "Standard Proctor",
            modified: "Modified Proctor",
          }}
          change={(method) =>
            edit({
              method: method as ProctorInput["method"],
              id: "",
              lot: lab.lot,
              mode: lab.mode,
              points: [],
              fraction: "whole",
              reference: evidence(),
            })
          }
        />
        {input("mode", t("تحديد القمة", "Peak source"), {
          laboratory: t("نتائج المختبر المعتمدة", "Laboratory results"),
          fit: t("ملاءمة تربيعية محلية", "Local quadratic fit"),
        })}
        {lab.mode === "laboratory" && (
          <>
            {input(
              "maximum",
              t("الجافة العظمى كغ/م³", "Maximum dry density kg/m³"),
            )}
            {input("optimum", t("الرطوبة المثلى %", "Optimum moisture %"))}
          </>
        )}
      </div>
      <p>
        {t(
          "تغيير طريقة بروكتور يمسح قياسات هذا التقرير. افصل نتائج الطريقتين. تحتاج الملاءمة ثلاث نقاط على الأقل وقمة داخلية واحدة.",
          "Changing Proctor method clears this report’s readings. Keep methods separate. Fitting needs at least three points and a unique interior peak.",
        )}
      </p>
      <RecordFields
        r={lab.reference}
        edit={(reference) => edit({ ...lab, reference })}
        t={t}
        options={refs[lab.method]}
        title={t("مرجع بروكتور", "Proctor standard")}
      />
      <FractionFields r={lab} edit={edit} t={t} />
      {lab.points.map((r, i) => (
        <fieldset key={i}>
          <legend>
            {t("نقطة", "Point")} {i + 1}
          </legend>
          <Reading
            r={r}
            edit={(v) => edit({ ...lab, points: replace(lab.points, i, v) })}
            t={t}
          />
          <Button
            variant="quiet"
            onClick={() =>
              edit({ ...lab, points: lab.points.filter((p) => p !== r) })
            }
          >
            {t("حذف النقطة", "Remove point")}
          </Button>
        </fieldset>
      ))}
      <Button
        variant="outline"
        onClick={() => edit({ ...lab, points: [...lab.points, {}] })}
      >
        {t("إضافة نقطة مختبرية", "Add laboratory point")}
      </Button>
    </>
  );
}
export function TestFields({
  r,
  edit,
  t,
}: {
  r: FieldReading;
  edit: (r: FieldReading) => void;
  t: T;
}) {
  const field = inputs(r, edit);
  return (
    <>
      <div className="scFields">
        {field("id", t("رقم الفحص", "Test ID"))}
        {field("location", t("الموقع أو المحطة", "Location or station"))}
        {field("layer", t("رقم الطبقة", "Lift number"))}
        <label>
          {t("التاريخ", "Date")}
          <input
            type="date"
            value={r.date}
            onChange={(e) => edit({ ...r, date: e.target.value })}
          />
        </label>
        {field("lot", t("الدفعة", "Lot"))}
        {field("labId", t("رقم تقرير بروكتور", "Proctor report ID"))}
        <Field
          label={t("الطريقة", "Method")}
          value={r.method}
          options={{
            sandCone: t("المخروط الرملي", "Sand cone"),
            nuclear: t("الكثافة النووية", "Nuclear density"),
            other: t("طريقة أخرى معتمدة", "Other approved method"),
          }}
          change={(method) =>
            edit({
              ...r,
              method: method as FieldReading["method"],
              reference: evidence(),
              measurement: {},
            })
          }
        />
      </div>
      <Reading
        r={r.measurement}
        edit={(measurement) => edit({ ...r, measurement })}
        t={t}
      />
      <FractionFields r={r} edit={edit} t={t} />
      <RecordFields
        title={t("مرجع الفحص", "Field test standard")}
        r={r.reference}
        edit={(reference) => edit({ ...r, reference })}
        options={r.method === "other" ? [] : [refs[r.method]]}
        t={t}
      />
    </>
  );
}
