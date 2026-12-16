import { useState, useMemo, useRef } from "react";
import {
  Layers,
  Box,
  Blocks,
  Building2,
  Grid3X3,
  SquareStack,
  Ruler,
  Move,
  LayoutGrid,
  Boxes,
  Construction,
  PenTool,
  Plus,
} from "@bunyan/ui";
import { concreteMixRatios } from "@bunyan/boq-library";
import {
  calculate,
  items,
  start,
  dimensions,
  unitOf,
  totals,
  type Fields,
  type ConcreteEntry,
  type Draft,
} from "./model.ts";
import "./concrete.css";

const icons = [
  Layers,
  Box,
  Blocks,
  Building2,
  Grid3X3,
  SquareStack,
  Construction,
  Move,
  LayoutGrid,
  Boxes,
  Ruler,
  PenTool,
];
const labels: Fields = {
  count: "العدد",
  lengthM: "الطول (م)",
  widthM: "العرض (م)",
  thicknessM: "السمك (م)",
  heightM: "الارتفاع (م)",
  stepCount: "عدد الدرجات",
  inclinedLengthM: "الطول المائل (م)",
  treadM: "النائمة (م)",
  riserM: "القائمة (م)",
  landingVolumeM3: "حجم البسطات (م³)",
  voidVolumeM3: "فراغات الهردي (م³)",
  contactAreaM2: "مساحة التلامس (م²)",
  sectionM2: "مساحة المقطع (م²)",
  pieceM3: "حجم القطعة (م³)",
  exposedHeightM: "ارتفاع الجانب المكشوف (م)",
  waste: "الهدر (%)",
  manual: "مساحة مباشرة",
  column: "عمود",
  foundation: "أساس",
  flat: "وجه مستوٍ",
  beam: "جسر",
  custom: "خلطة مخصصة",
  includedInConcrete: "محمّلة على الخرسانة",
  separate: "منفصلة",
};
function numberField(
  key: string,
  values: Fields,
  patch: (v: Fields) => void,
  name = labels[key],
) {
  const integer = key === "count" || key === "stepCount";
  return (
    <label key={key}>
      {name}
      <input
        type="number"
        dir="ltr"
        required
        min={integer ? 1 : 0}
        step={integer ? 1 : "any"}
        value={values[key] ?? ""}
        onChange={(e) => patch({ [key]: e.target.value })}
      />
    </label>
  );
}
function Metric({
  label,
  value,
  unit,
}: {
  label: string;
  value?:
    | { toSignificantDigits(n: number): { toString(): string } }
    | null
    | undefined;
  unit: string;
}) {
  return (
    <div className="ccMetric">
      <span>{label}</span>
      <strong>
        <bdi>{value?.toSignificantDigits(8).toString() ?? "—"}</bdi>{" "}
        <small>{unit}</small>
      </strong>
    </div>
  );
}
type Props = {
  entries: ConcreteEntry[];
  onAddItem: (item: ConcreteEntry) => void;
  onRemove: (id: string) => void;
};
export default function Concrete({ entries, onAddItem, onRemove }: Props) {
  const [draft, set] = useState<Draft>(() => start(items[0]));
  const [editing, edit] = useState("");
  const [notice, notify] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const { item, fields: f, holes } = draft;
  const unit = unitOf(draft);
  const summary = useMemo(() => totals(entries), [entries]);
  function reset(next: Draft, id = "") {
    set(next);
    edit(id);
    notify("");
  }
  function patch(change: Fields) {
    const next = { ...draft, fields: { ...f, ...change } };
    if (unitOf(next) !== unit) next.fields.overlap = "0";
    set(next);
    notify("");
  }
  function select(
    k: string,
    title: string,
    options: readonly (string | number)[],
  ) {
    return (
      <label>
        {title}
        <select
          required
          dir={k === "ratio" ? "ltr" : "rtl"}
          value={f[k]}
          onChange={(e) => patch({ [k]: e.target.value })}
        >
          {options.map((o) => (
            <option key={o} value={o}>
              {o === "" ? "اختر…" : (labels[o] ?? o)}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function text(
    k: string,
    title: string,
    placeholder: string,
    required = true,
  ) {
    return (
      <label>
        {title}
        <input
          required={required}
          value={f[k] ?? ""}
          placeholder={placeholder}
          onChange={(e) => patch({ [k]: e.target.value })}
        />
      </label>
    );
  }
  let live: ConcreteEntry | undefined,
    error = "";
  try {
    live = calculate(draft, editing);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    error =
      msg === "missing"
        ? "أكمل الحقول المطلوبة لعرض النتائج"
        : msg.includes("eduction")
          ? "راجع الخصومات، يجب أن تكون أقل من الكمية الإجمالية"
          : "تحقق من الأبعاد والأعداد ونسب الخلط والخصومات";
  }
  const concrete = item.defaultMixRatio !== null;
  const contract =
    holes.length > 0 || item.requiredInputs.some((k) => k === "contractClause");
  return (
    <div className="cc" dir="rtl" lang="ar">
      <header>
        <div>
          <small>حساب الكميات / القسم 04</small>
          <h2>الأعمال الخرسانية</h2>
        </div>
        <button
          onClick={() => document.getElementById("cc-list")?.scrollIntoView()}
        >
          ملخص القسم ({entries.length}) ↓
        </button>
      </header>
      <div className="ccLayout">
        <nav className="card" aria-label="بنود الأعمال الخرسانية">
          {items.map((x, i) => {
            const Icon = icons[i]!;
            return (
              <button
                type="button"
                key={x.id}
                aria-pressed={item.id === x.id}
                onClick={() => {
                  if (item.id !== x.id) reset(start(x));
                }}
              >
                <Icon />
                {x.arabicName}
              </button>
            );
          })}
        </nav>
        <form
          className="card"
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            if (!live) return;
            const id = editing || crypto.randomUUID();
            onAddItem({ ...live, id, row: { ...live.row, rowId: id } });
            reset(start(item));
            notify(editing ? "تم حفظ التعديلات" : "أُضيف البند إلى ملخص القسم");
          }}
        >
          <small>
            <bdi>{item.code}</bdi> · {editing ? "تعديل البند" : "بند جديد"}
          </small>
          <h3>{item.arabicName}</h3>
          {text(
            "description",
            "وصف العنصر (اختياري)",
            "مثال: أعمدة الطابق الأرضي",
            false,
          )}
          <div className="ccGrid">
            {"variants" in item && select("variant", "النوع", item.variants)}
            {item.id !== "blinding" &&
              item.allowedUnits.length > 1 &&
              select("unit", "وحدة القياس", item.allowedUnits)}
            {item.id === "steel" &&
              select("diameterMm", "القطر (ملم)", item.diametersMm)}
            {item.id === "formwork" && (
              <>
                {select("shape", "أوجه التلامس", [
                  "manual",
                  "column",
                  "foundation",
                  "beam",
                  "flat",
                ])}
                {select("billing", "طريقة الاحتساب", ["", ...item.billing])}
              </>
            )}
            {dimensions(draft).map((k) => numberField(k, f, patch))}
            {item.id !== "formwork" && numberField("waste", f, patch)}
            {(unit === "م²" || unit === "م³") &&
              numberField(
                "overlap",
                f,
                patch,
                "تداخل صافٍ للسطر (" + unit + ")",
              )}
          </div>
          {item.id === "blinding" && (
            <small>حتى 10 سم بالمتر المربع، وما فوقه بالمتر المكعب.</small>
          )}
          {"openingRule" in item && (
            <section>
              <button
                type="button"
                data-variant="outline"
                onClick={() =>
                  set({ ...draft, holes: [...holes, { count: "1" }] })
                }
              >
                <Plus /> إضافة فتحة للخصم
              </button>
              {!!holes.length && (
                <>
                  {select(
                    "threshold",
                    "خصم الفتحات الأكبر من (م²) لكل عنصر",
                    item.openingRule.thresholdsM2,
                  )}
                  {holes.map((h, i) => (
                    <div className="ccGrid" key={i}>
                      {["widthM", "heightM", "count"].map((k) =>
                        numberField(k, h, (v) =>
                          set({
                            ...draft,
                            holes: holes.map((x, j) =>
                              i === j ? { ...x, ...v } : x,
                            ),
                          }),
                        ),
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          set({
                            ...draft,
                            holes: holes.filter((_, j) => i !== j),
                          })
                        }
                      >
                        حذف فتحة {i + 1}
                      </button>
                    </div>
                  ))}
                </>
              )}
            </section>
          )}
          {contract &&
            text("clause", "سند القياس أو الخصم", "رقم الفقرة أو بند العقد")}
          {concrete && (
            <section>
              <h4>تحليل الخلطة الحجمية</h4>
              <div className="ccGrid">
                {select(
                  "ratio",
                  "سمنت : رمل : حصى",
                  item.id === "blinding"
                    ? item.mixOptions
                    : [...concreteMixRatios, "custom"],
                )}
                {select("factor", "معامل الحجم الجاف", [1.54, 1.52])}
                {f.ratio === "custom" &&
                  text("custom", "النسبة المخصصة", "1:2:4")}
              </div>
              <small>
                راجع الخلطة والهدر وقواعد القياس مع وثائق المشروع قبل الاعتماد.
              </small>
            </section>
          )}
        </form>
        <section className="card ccLive" aria-live="polite">
          <h3>النتائج الفورية</h3>
          <Metric label="الكمية الصافية" value={live?.result.net} unit={unit} />
          {item.id !== "formwork" && (
            <Metric
              label={
                unit === "م³"
                  ? "حجم الخرسانة الرطبة مع الهدر"
                  : "الكمية مع الهدر"
              }
              value={live?.result.total}
              unit={unit}
            />
          )}
          {concrete && (
            <>
              <h4>المواد مع الهدر</h4>
              {unit !== "م³" && (
                <Metric
                  label="حجم الخرسانة الرطبة"
                  value={live?.mix?.wetM3}
                  unit="م³"
                />
              )}
              <Metric
                label="الحجم الجاف للخلطة"
                value={live?.mix?.dryM3}
                unit="م³"
              />
              <Metric
                label="السمنت"
                value={live?.mix?.bags50Kg}
                unit="كيس 50 كغم"
              />
              <Metric label="الرمل" value={live?.mix?.sandM3} unit="م³" />
              <Metric label="الحصى" value={live?.mix?.gravelM3} unit="م³" />
            </>
          )}
          {item.id === "steel" && <small>حديد بقطر {f.diameterMm} ملم</small>}
          {live && !live.result.separatelyBillable && (
            <small>القوالب محمّلة على الخرسانة</small>
          )}
          <small>{notice || error}</small>
          <button
            type="button"
            data-variant="primary"
            disabled={!live}
            onClick={() => form.current?.requestSubmit()}
          >
            <Plus />
            {editing ? "حفظ التعديل" : "إضافة / ترحيل البند"}
          </button>
          {editing && (
            <button onClick={() => reset(start(item))}>إلغاء التعديل</button>
          )}
        </section>
      </div>
      <section className="card" id="cc-list">
        <h3>ملخص الأعمال الخرسانية ({entries.length})</h3>
        <small>محلي حتى إعادة تحميل الصفحة · المواد تشمل الهدر</small>
        <div className="ccStats">
          {(
            [
              ["net", "صافي الخرسانة", "م³"],
              ["wetM3", "الخرسانة الرطبة مع الهدر", "م³"],
              ["dryM3", "الحجم الجاف مع الهدر", "م³"],
              ["bags", "السمنت", "كيس"],
              ["sand", "الرمل", "م³"],
              ["gravel", "الحصى", "م³"],
              ["steel", "الحديد", "طن"],
            ] as const
          ).map(([k, label, u]) => (
            <Metric key={k} label={label} unit={u} value={summary[k]} />
          ))}
        </div>
        {!entries.length && <p>لم تُضف بنود بعد.</p>}
        {entries.map((x) => (
          <div key={x.id} className="ccRow">
            <div>
              <strong>
                {x.draft.item.arabicName}{" "}
                {x.row.itemId === "steel" &&
                  " • " + x.row.inputs.diameterMm + " ملم"}
              </strong>
              <br />
              {x.draft.fields.description}
              {x.mix && (
                <div>
                  الخرسانة الرطبة{" "}
                  {x.mix.wetM3.toSignificantDigits(8).toString()} م³
                  {" · "}الحجم الجاف{" "}
                  {x.mix.dryM3.toSignificantDigits(8).toString()} م³
                  {" (مع الهدر)"}
                </div>
              )}
            </div>
            <span>
              الصافي {x.result.net.toSignificantDigits(8).toString()} · الإجمالي{" "}
              {x.result.total.toSignificantDigits(8).toString()} {x.result.unit}
            </span>
            <button
              onClick={() => {
                reset(x.draft, x.id);
                form.current?.scrollIntoView({ block: "start" });
              }}
            >
              تعديل
            </button>
            <button
              onClick={() => {
                onRemove(x.id);
                if (editing === x.id) reset(start(item));
              }}
            >
              حذف
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}
