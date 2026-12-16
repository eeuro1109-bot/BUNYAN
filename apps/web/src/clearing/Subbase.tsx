import { Button } from "@bunyan/ui";
import {
  aggregate,
  sieve,
  grading,
  supplyInfo,
  type FillMaterial,
  type SupplyInfo,
  type Aggregate,
  type ImportedLot,
  type Num,
} from "@bunyan/clearing";
import { Field, Table } from "./controls.tsx";
import { attempt, show as f, type T } from "./state.ts";

export const statusLabel = (v: boolean | null | undefined, t: T) =>
  v == null
    ? t("بيانات غير كافية", "Insufficient data")
    : v
      ? t("مطابق", "Pass")
      : t("غير مطابق", "Fail");
function Curve({ data, t }: { data: ReturnType<typeof grading>; t: T }) {
  const rows = data.rows.filter((r) => r.size);
  if (rows.length < 2 || !data.balanced) return null;
  const log = (v: Num) => Math.log10(v.toNumber());
  const lo = log(rows[rows.length - 1]!.size!),
    hi = log(rows[0]!.size!);
  if (!(hi > lo)) return null;
  const x = (v: Num) => 52 + (550 * (log(v) - lo)) / (hi - lo);
  const y = (v: Num) => 240 - 2.1 * v.toNumber();
  const keys = ["low", "high", "passing"] as const;
  return (
    <>
      <p>
        {t(
          "المار بخط متصل، الحد الأدنى بشرطات قصيرة والأعلى بطويلة. فتحة المنخل مم بمحور لوغاريتمي.",
          "Solid passing curve, short dashes for lower limits and long for upper. Logarithmic opening in mm.",
        )}
      </p>
      <svg
        width="100%"
        viewBox="0 0 650 293"
        role="img"
        aria-label={t("منحنى التدرج الحبيبي", "Particle size distribution")}
        direction="ltr"
      >
        {[0, 20, 40, 60, 80, 100].map((n) => (
          <g key={n}>
            <line
              x1="52"
              x2="602"
              y1={240 - n * 2.1}
              y2={240 - n * 2.1}
              stroke="currentColor"
              opacity=".2"
            />
            <text
              x="44"
              y={245 - n * 2.1}
              textAnchor="end"
              fontSize="13"
              fill="currentColor"
            >
              {n}%
            </text>
          </g>
        ))}
        {keys.map((k, j) => (
          <g
            key={k}
            stroke={j === 2 ? "currentColor" : "#a87831"}
            strokeWidth={j === 2 ? 2.8 : 2}
            strokeDasharray={["3 3", "10 4", "none"][j]}
          >
            {rows.map((r, i) => {
              const p = rows[i - 1],
                v = r[k],
                prev = p?.[k];
              if (!v) return null;
              return (
                <g key={i}>
                  {p && prev && (
                    <line
                      x1={x(p.size!)}
                      x2={x(r.size!)}
                      y1={y(prev)}
                      y2={y(v)}
                    />
                  )}
                  <circle
                    cx={x(r.size!)}
                    cy={y(v)}
                    r={j === 2 ? 3 : 1.5}
                    fill={j === 2 ? "currentColor" : "#a87831"}
                  >
                    <title>
                      {f(r.size)} mm · {f(v)}%
                    </title>
                  </circle>
                </g>
              );
            })}
          </g>
        ))}
        {rows.map((r, i) =>
          i === 0 ||
          i === rows.length - 1 ||
          i % Math.ceil(rows.length / 9) === 0 ? (
            <text
              key={i}
              transform={"translate(" + x(r.size!) + ",257) rotate(-35)"}
              textAnchor="end"
              fontSize="12"
              fill="currentColor"
            >
              {f(r.size)}
            </text>
          ) : null,
        )}
      </svg>
    </>
  );
}
export function AggregateFields({
  m,
  edit,
  t,
}: {
  m: FillMaterial;
  edit: (p: Partial<FillMaterial>) => void;
  t: T;
}) {
  const a = m.aggregate ?? aggregate(),
    s = m.supply ?? supplyInfo();
  const patch = (p: Partial<Aggregate>) =>
    edit({ approval: "", aggregate: { ...a, ...p } });
  const field = (
    k: Exclude<keyof Aggregate, "sieves">,
    label: string,
    options?: Record<string, string>,
  ) => (
    <Field
      label={label}
      value={a[k]}
      options={options}
      change={(v) =>
        patch({
          [k]: v,
          ...(["grade", "edition", "source", "table", "kind", "use"].includes(k)
            ? { status: "review" }
            : {}),
        })
      }
    />
  );
  const source = (k: "source" | "basis" | "loss", label: string) => (
    <Field
      label={label}
      value={s[k]}
      change={(v) =>
        edit({ supply: { ...s, [k]: v } as SupplyInfo, approval: "" })
      }
    />
  );
  const check = attempt(() => grading(a), t),
    g = check.value;
  return (
    <>
      <div className="scFields">
        {field("use", t("الاستخدام", "Use"), {
          "": "—",
          floor: t("تحت الأرضيات", "Under floors"),
          foundation: t("الأسس", "Foundations"),
          road: t("الطرق", "Roads"),
          yard: t("الساحات", "Yards"),
          walk: t("الأرصفة", "Pavements"),
        })}
        {field("kind", t("المادة", "Material"), {
          "": "—",
          subbase: t("سبيس", "Subbase"),
          gravel: t("ردم بالحصى", "Gravel fill"),
        })}
        {field("grade", t("الصنف المعتمد حسب الوثائق", "Specified class"))}
        {source("source", t("مصدر المادة", "Material source"))}
        {source("loss", t("الفاقد من المورّد %", "Loss of supply %"))}
        {source("basis", t("سند الفاقد", "Loss basis"))}
      </div>
      <details open>
        <summary>
          {t("جدول الصنف وفحص المناخل", "Class envelope and sieve analysis")} ·{" "}
          {statusLabel(g?.passed, t)}
        </summary>
        <div className="scFields">
          {field(
            "table",
            t("رقم المواصفة والجدول والفقرة", "Standard, table and clause"),
          )}
          {field("edition", t("الإصدار", "Edition"))}
          {field("source", t("مصدر حدود الصنف", "Envelope source"))}
          {field("status", t("توثيق المرجع", "Evidence"), {
            review: t("يحتاج إلى مراجعة", "Needs review"),
            verified: t(
              "تم التحقق رسمياً وفق السند",
              "Officially verified per record",
            ),
            unavailable: t("المرجع غير متوفر", "Unavailable"),
          })}
          {field("sample", t("معرّف العينة", "Sample ID"))}
          {field("mass", t("كتلة العينة الجافة غ", "Dry sample g"))}
          {field("pan", t("المتبقي في الصحن غ", "Pan g"))}
        </div>
        <p>
          {t(
            "أدخل منخلين على الأقل ورتب الفتحات تنازلياً وأدخل المحتجز الفردي. اترك الحد غير المنصوص عليه فارغاً. يجب أن يساوي مجموع المحتجز والصحن كتلة العينة.",
            "Enter at least two sieves, largest first. Enter individual retained weights and only specified passing limits. Retained plus pan must equal the sample.",
          )}
        </p>
        {a.sieves.map((r, i) => {
          const cell = (k: keyof typeof r, label: string) => (
            <Field
              label={label}
              value={r[k]}
              change={(v) =>
                patch({
                  sieves: a.sieves.map((q) => (q === r ? { ...r, [k]: v } : q)),
                })
              }
            />
          );
          return (
            <div key={i} className="scFields">
              {cell("size", t("الفتحة مم", "Opening mm"))}
              {cell("retained", t("المحتجز غ", "Retained g"))}
              {cell("min", t("أدنى مار %", "Min passing %"))}
              {cell("max", t("أعلى مار %", "Max passing %"))}
              {a.sieves.length > 1 && (
                <Button
                  variant="quiet"
                  onClick={() =>
                    patch({ sieves: a.sieves.filter((q) => q !== r) })
                  }
                >
                  {t("حذف المنخل", "Remove sieve")}
                </Button>
              )}
            </div>
          );
        })}
        <Button
          variant="outline"
          onClick={() => patch({ sieves: [...a.sieves, sieve()] })}
        >
          {t("إضافة منخل", "Add sieve")}
        </Button>
        {check.error && (
          <p className="scError" role="status">
            {check.error}
          </p>
        )}
        {g && (
          <>
            <p role="status">
              {t("اتزان الكتلة", "Mass balance")} · {f(g.total)} / {f(g.sample)}{" "}
              g · {statusLabel(g.balanced, t)}
            </p>
            <Curve data={g} t={t} />
            <Table
              heads={[
                "mm",
                t("المحتجز %", "Retained %"),
                t("المتراكم غ", "Cumulative g"),
                t("المتراكم %", "Cumulative %"),
                t("المار %", "Passing %"),
                t("الحد الأدنى", "Lower"),
                t("الحد الأعلى", "Upper"),
                t("الحالة", "Status"),
              ]}
              rows={g.rows.map((r) => [
                f(r.size),
                f(r.retained),
                f(r.cumulative),
                f(
                  g.sample && r.cumulative
                    ? r.cumulative.mul(100).div(g.sample)
                    : null,
                ),
                f(r.passing),
                f(r.low),
                f(r.high),
                statusLabel(r.passed, t),
              ])}
            />
            {g.rows.map(
              (r, i) =>
                r.passing && (
                  <p key={i} className="scMath">
                    {f(r.size)} mm · R = {f(r.mass)} / {f(g.sample)} × 100 ={" "}
                    {f(r.retained)}% · P = 100 − {f(r.cumulative)} /{" "}
                    {f(g.sample)} × 100 = {f(r.passing)}%
                  </p>
                ),
            )}
          </>
        )}
      </details>
      <details>
        <summary>{t("مؤشر اللدونة", "Plasticity index")}</summary>
        <div className="scFields">
          {field("ll", "LL %")}
          {field("pl", "PL %")}
          {field("piMin", t("أدنى PI", "Min PI"))}
          {field("piMax", t("أعلى PI", "Max PI"))}
          {field("piReference", t("سند القبول", "Acceptance reference"))}
        </div>
        {g?.pi && (
          <p className="scMath">
            PI = {a.ll} − {a.pl} = {f(g.pi)} ·{" "}
            {statusLabel(g.plastic.passed, t)}
          </p>
        )}
      </details>
    </>
  );
}
export function AggregateSummary({
  lots,
  states,
  t,
}: {
  lots: ImportedLot[];
  states: (boolean | null)[];
  t: T;
}) {
  return (
    <>
      <Table
        heads={[
          "ID",
          t("الصنف", "Grade"),
          t("الجافة كغ", "Dry kg"),
          t("التجهيز كغ", "Supply kg"),
          t("الفاقد كغ", "Lost kg"),
          "K",
          t("المطابقة الإجمالية", "Overall compliance"),
        ]}
        rows={lots.map((r, i) => [
          r.m.id,
          r.m.aggregate!.grade,
          f(r.mass),
          f(r.supply),
          f(r.lost),
          f(r.factor),
          statusLabel(states[i], t),
        ])}
      />
      <p>
        {t(
          "معامل التحويل دون فاقد. الحجم المفكك والنقل يشملان الفاقد مرة واحدة. الماء للكتلة الموضوعة فقط.",
          "K excludes loss. Loose supply and transport include loss once. Water is for placed material only.",
        )}
      </p>
    </>
  );
}
