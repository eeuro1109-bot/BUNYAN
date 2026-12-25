import Related from "./Related.tsx";
import { pages, type Page } from "./relatedCatalog.ts";
import BrickEditor from "./BrickEditor.tsx";
import { useState, useMemo, useRef } from "react";
import { Layers, Plus } from "@bunyan/ui";
import { masonryWorks } from "@bunyan/boq-library";
import Metric from "../Metric.tsx";
import {
  items,
  start,
  calculate,
  config,
  metrics,
  type Draft,
  type Fields,
  type MasonryEntry,
} from "./model.ts";
import "../concrete/concrete.css";

type Props = {
  entries: MasonryEntry[];
  onAddItem: (x: MasonryEntry) => void;
  onRemove: (id: string) => void;
};
const names: Fields = {
  inclusive440: "440 طابوقة/م³ شامل التلف",
  percentage: "376 طابوقة/م³ + الهدر",
  yes: "سمك جزئي",
  no: "كامل السمك",
};
function Stats({ rows }: { rows: MasonryEntry[] }) {
  return (
    <>
      {metrics(rows).map(([label, v]) => (
        <Metric key={label} label={label} {...v} />
      ))}
    </>
  );
}
function Summary({ entries }: { entries: MasonryEntry[] }) {
  return useMemo(
    () => (
      <div className="ccStats">
        {["م³", "م²", "م.ط"].map((unit) => {
          const rows = entries.filter((x) => x.row.unit === unit);
          if (!rows.length) return null;
          return (
            <div key={unit}>
              {(["net", "total"] as const).map((key) => (
                <Metric
                  key={key}
                  unit={unit}
                  label={key === "net" ? "الصافي" : "مع الهدر"}
                  value={rows
                    .map((x) => x.result.quantity[key])
                    .reduce((a, b) => a.plus(b))}
                />
              ))}
            </div>
          );
        })}
        <Stats rows={entries} />
      </div>
    ),
    [entries],
  );
}
export default function Masonry({ entries, onAddItem, onRemove }: Props) {
  const [tab, choose] = useState("brick");
  const advanced = tab !== "quick";
  const [draft, set] = useState(() => start(items[0]));
  const [editing, edit] = useState("");
  const [notice, notify] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const summary = useRef<HTMLElement>(null);
  const { item, f, holes } = draft;
  const { variant, unit, custom, inclusive, gypsum } = config(draft);
  const dpc = item.id === "dpc";
  function reset(next: Draft, id = "") {
    edit(id);
    set(next);
    notify("");
  }
  function update(key: string, value: string, index?: number) {
    notify("");
    if (index !== undefined) {
      set({
        ...draft,
        holes: holes.map((h, i) => (i === index ? { ...h, [key]: value } : h)),
      });
      return;
    }
    const next = { ...draft, f: { ...f, [key]: value } };
    if (key === "variant" || key === "application")
      next.f.mortar = config(next).defaultMortar;
    if (["variant", "application", "unit", "thickness"].includes(key)) {
      delete next.f.units;
      delete next.f.wet;
    }
    set(next);
  }
  function field(
    key: string,
    label: string,
    options?: readonly (string | number)[],
    index?: number,
  ) {
    const value = (index === undefined ? f : holes[index])?.[key] ?? "";
    return (
      <label>
        {label}
        {options ? (
          <select
            value={value}
            onChange={(e) => update(key, e.target.value, index)}
          >
            {options.map((x) => (
              <option key={x} value={x}>
                {x === "" ? "نطاق 1.5–2" : (names[x] ?? x)}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="number"
            dir="ltr"
            required
            min={key === "count" ? 1 : 0}
            step={key === "count" ? 1 : "any"}
            value={value}
            onChange={(e) => update(key, e.target.value, index)}
          />
        )}
      </label>
    );
  }
  let live: MasonryEntry | undefined,
    error = "";
  try {
    live = calculate(draft, editing);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    error =
      msg === "missing"
        ? "أكمل الحقول المطلوبة"
        : /eduction/.test(msg)
          ? "راجع أبعاد الخصومات ومجموعها"
          : "تحقق من الأبعاد والسماكات والعدد ونسب الهدر";
  }
  return (
    <div className="cc" dir="rtl" lang="ar">
      <header>
        <div>
          <small>حساب الكميات / القسم 06</small>
          <h2>أعمال البناء بالطابوق والكتل البنائية</h2>
        </div>
        <button
          onClick={() => {
            choose("quick");
            requestAnimationFrame(() => summary.current?.scrollIntoView());
          }}
        >
          ملخص الحاسبة التقديرية ({entries.length}) ↓
        </button>
      </header>
      <div className="ccRow">
        <button aria-pressed={tab === "brick"} onClick={() => choose("brick")}>
          حصر الطابوق التفصيلي
        </button>
        <button aria-pressed={tab === "block"} onClick={() => choose("block")}>
          حصر البلوك والثرمستون
        </button>
        {Object.entries(pages).map(([key, title]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => choose(key)}
          >
            {title}
          </button>
        ))}
        <button aria-pressed={!advanced} onClick={() => choose("quick")}>
          الحاسبة التقديرية والبنود الثمانية
        </button>
      </div>
      {Object.hasOwn(pages, tab) && <Related page={tab as Page} />}
      <div hidden={tab !== "brick"}>
        <BrickEditor />
      </div>
      <div hidden={tab !== "block"}>
        <BrickEditor block />
      </div>
      <p hidden={advanced}>
        المعاملات والسماكات في هذا الوضع تقديرية وتحتاج إلى مراجعة. استخدم الحصر
        التفصيلي للمقاسات والخلطات الفعلية.
      </p>
      <div
        className="ccLayout"
        style={advanced ? { display: "none" } : undefined}
      >
        <nav className="card" aria-label="بنود البناء">
          {items.map((x) => (
            <button
              key={x.id}
              aria-pressed={item === x}
              onClick={() => {
                if (item !== x) reset(start(x));
              }}
            >
              <Layers />
              <span>
                {x.arabicName}
                <br />
                <small>
                  {typeof x.iraqiStandardCode === "string"
                    ? x.iraqiStandardCode
                    : (x.iraqiStandardCode?.join(" / ") ??
                      "رقم المواصفة غير متوفر")}
                </small>
              </span>
            </button>
          ))}
        </nav>
        <form
          className="card"
          id="masonry-form"
          ref={form}
          onSubmit={(e) => {
            e.preventDefault();
            if (!live) return;
            const id = editing || crypto.randomUUID();
            onAddItem({ ...live, id, row: { ...live.row, rowId: id } });
            reset(start(item));
            notify(editing ? "حُفظ التعديل" : "أُضيف البند إلى الملخص");
          }}
        >
          <small>
            <bdi>{item.code}</bdi> · {unit} · المراجع والمعاملات تحتاج إلى
            مراجعة
          </small>
          <h3>{item.arabicName}</h3>
          <label>
            وصف الموقع (اختياري)
            <input
              placeholder="جدران الطابق الأرضي الخارجية"
              value={f.description ?? ""}
              onChange={(e) => update("description", e.target.value)}
            />
          </label>
          <div className="ccGrid">
            {item.variants.length > 1 &&
              field(
                "variant",
                "النوع",
                item.variants.map((v) => v.name),
              )}
            {"applications" in item
              ? field(
                  "application",
                  "الاستخدام",
                  item.applications.map((a) => a.name),
                )
              : item.allowedUnits.length > 1 &&
                field("unit", "وحدة القياس", item.allowedUnits)}
            {"grade" in variant && (
              <label>
                صنف الطابوق
                <input readOnly value={variant.grade} />
              </label>
            )}
            {"grades" in variant &&
              field("grade", "صنف الطابوق", variant.grades)}
            {"iraqiStandardCode" in variant && (
              <small>{variant.iraqiStandardCode}</small>
            )}
            {item.id === "hollow-clay" && (
              <label>
                سند القياس
                <input
                  required
                  value={f.clause ?? ""}
                  onChange={(e) => update("clause", e.target.value)}
                />
              </label>
            )}
            {field("length", "الطول (م)")}
            {dpc
              ? field("width", "العرض (م)")
              : field("height", "الارتفاع (م)")}
            {field(
              "thickness",
              item.id === "clay-bearing" ? "السمك (سم) ≥ 24" : "السمك (سم)",
              "thicknessesCm" in item ? item.thicknessesCm : undefined,
            )}
            {field("count", "العدد")}
            {field("waste", "هدر البند (%)")}
            {inclusive &&
              field("supply", "تجهيز الطابوق", ["inclusive440", "percentage"])}
          </div>
          {!dpc && (
            <>
              <section>
                <h4>المونة والمواد</h4>
                <div className="ccGrid">
                  {field(
                    "mortar",
                    "نوع المونة ونسبتها",
                    item.id === "aac"
                      ? [item.defaultMortar]
                      : [
                          "مونة سمنت ورمل 1:3",
                          "مونة سمنت ورمل 1:4",
                          ...(gypsum ? ["مونة جص"] : []),
                        ],
                  )}
                  {field("mortarWaste", "هدر المونة (%)")}
                  {item.id === "aac" &&
                    field("adhesive", "استهلاك اللاصق (كغم/م²)", [
                      "",
                      1.5,
                      1.6,
                      1.7,
                      1.8,
                      1.9,
                      2,
                    ])}
                  {custom && (
                    <>
                      {field("units", "قطع لكل " + unit)}
                      {field("wet", "مونة رطبة (م³) لكل " + unit)}
                    </>
                  )}
                </div>
                {custom && (
                  <small>
                    أدخل معاملات الاستهلاك الصافية المعتمدة للمشروع.
                  </small>
                )}
              </section>
              <section>
                <button
                  type="button"
                  data-variant="outline"
                  onClick={() => {
                    notify("");
                    set({
                      ...draft,
                      holes: [
                        ...holes,
                        { kind: "فتحة باب", count: "1", partial: "no" },
                      ],
                    });
                  }}
                >
                  <Plus />
                  إضافة فتحة أو خصم
                </button>
                {holes.length > 0 && (
                  <small>
                    الخصومات لكامل السطر دون تداخل. تُستثنى الفتحات الأقل من 0.1
                    م².
                  </small>
                )}
                {holes.map((h, i) => (
                  <section key={i}>
                    <div className="ccGrid">
                      {field(
                        "kind",
                        "نوع الخصم",
                        masonryWorks.deductionTypes,
                        i,
                      )}
                      {field("width", "العرض (م)", undefined, i)}
                      {field("height", "الارتفاع (م)", undefined, i)}
                      {field("count", "عدد الخصومات", undefined, i)}
                      {field("partial", "عمق الخصم", ["no", "yes"], i)}
                      {h.partial === "yes" &&
                        field("depth", "السمك المتداخل (سم)", undefined, i)}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        set({
                          ...draft,
                          holes: holes.filter((_, j) => i !== j),
                        })
                      }
                    >
                      حذف الخصم {i + 1}
                    </button>
                  </section>
                ))}
              </section>
            </>
          )}
        </form>
        <section className="card ccLive" aria-live="polite">
          <h3>النتائج الفورية</h3>
          <Metric
            label="الكمية الصافية"
            value={live?.result.quantity.net}
            unit={unit}
          />
          <Metric
            label="الكمية مع الهدر"
            value={live?.result.quantity.total}
            unit={unit}
          />
          {live && !dpc && (
            <>
              <h4>المواد مع الهدر</h4>
              {live.result.units && (
                <small>
                  صافي القطع{" "}
                  {live.result.units.net.toSignificantDigits(8).toString()} ·
                  التجهيز بالعدد الصحيح الأعلى
                </small>
              )}
              <Stats rows={[live]} />
            </>
          )}
          <small>{notice || error}</small>
          <button
            type="submit"
            form="masonry-form"
            data-variant="primary"
            disabled={!live}
          >
            <Plus />
            {editing ? "حفظ التعديل" : "إضافة / ترحيل البند"}
          </button>
          {editing && (
            <button onClick={() => reset(start(item))}>إلغاء التعديل</button>
          )}
        </section>
      </div>
      <section
        className="card"
        ref={summary}
        style={advanced ? { display: "none" } : undefined}
      >
        <h3>ملخص أعمال البناء ({entries.length})</h3>
        <small>محلي حتى إعادة تحميل الصفحة · المواد تشمل الهدر</small>
        {entries.length ? (
          <Summary entries={entries} />
        ) : (
          <p>لم تُضف بنود بعد.</p>
        )}
        {entries.map((x) => (
          <div className="ccRow" key={x.id}>
            <div>
              <strong>{x.draft.item.arabicName}</strong>
              <br />
              {x.row.variant} · {x.row.thicknessCm} سم · {x.draft.f.description}
            </div>
            <span>
              الصافي {x.result.quantity.net.toSignificantDigits(8).toString()} ·
              الإجمالي{" "}
              {x.result.quantity.total.toSignificantDigits(8).toString()}{" "}
              {x.row.unit}
            </span>
            <button
              onClick={() => {
                reset(x.draft, x.id);
                form.current?.scrollIntoView();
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
