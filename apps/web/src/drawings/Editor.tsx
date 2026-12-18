import { useState } from "react";
import type { Translate } from "../preferences.tsx";
import { earthKeys } from "./earth.ts";
import { categories, choices, params, missing } from "./bridge.ts";
import { fields, type Element, type Position } from "./schema.ts";
const labels: Record<string, string> = {
  length: "الطول",
  width: "العرض",
  height: "الارتفاع",
  thickness: "السماكة",
  depth: "العمق",
  diameter: "القطر",
  count: "العدد",
  tag_or_name: "وسم العنصر الفريد",
  element_type: "نوع العنصر",
  floor_level: "الطابق",
  material_spec: "المواصفة",
  variant: "النوع",
  ratio: "نسبة الخلط",
  factor: "معامل الحجم الجاف",
  waste: "الهدر %",
  grade: "الصنف",
  clause: "السند",
  mortar: "المونة",
  mortarWaste: "هدر المونة %",
  unit: "الوحدة",
  application: "الاستخدام",
  threshold: "حد الخصم م²",
  billing: "الدفع",
  level: "المنسوب م",
  profile: "شكل الحفر",
  material: "رمز المادة",
  occupied: "المشغول م³",
  direction: "القطع أو الردم",
  existing: "المنسوب الطبيعي",
  design: "منسوب التصميم",
  ground: "منسوب الأرض",
  rockTop: "أعلى الصخر",
  rockBottom: "أسفل الصخر",
  wall: "جدار الأنبوب م",
  bedding: "الفرشة م",
  invert: "القاع الداخلي",
  endInvert: "القاع النهائي",
  endGround: "الأرض عند النهاية",
  slopeX: "الميل X %",
  slopeY: "الميل Y %",
  leftHV: "يسار H:V",
  rightHV: "يمين H:V",
  frontHV: "أمام H:V",
  backHV: "خلف H:V",
};
export const label = (k: string, t: Translate) =>
  t(labels[k] ?? k, k.replaceAll("_", " "));
export default function Editor({
  t,
  initial,
  point,
  jump,
  commit,
  cancel,
}: {
  t: Translate;
  initial: Element;
  point: Position;
  jump: (p: Position) => void;
  commit: (e: Element) => void;
  cancel: () => void;
}) {
  const [e, set] = useState(initial),
    [method, mode] =
      useState<NonNullable<Element["extraction_method"]>>("manual"),
    [note, source] = useState(""),
    [error, warn] = useState("");
  function change(field: string, v: Partial<Element>) {
    set({
      ...e,
      ...v,
      field_evidence: [
        ...e.field_evidence.filter((x) => x.field !== field),
        {
          page: point.page,
          x: point.x,
          y: point.y,
          field,
          method,
          quote: note.trim() || null,
        },
      ],
    });
  }
  const options = params(e);
  const list = e.category_id ? choices(e.category_id) : [];
  function select(
    k: string,
    value: string,
    values: string[],
    update: (v: string) => void,
    names = values,
  ) {
    return (
      <label key={k}>
        {label(k, t)}
        <select value={value} onChange={(ev) => update(ev.target.value)}>
          <option value="">—</option>
          {values.map((v, i) => (
            <option key={v} value={v}>
              {names[i]}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const cats = categories();
  return (
    <form
      className="panelForm"
      onSubmit={(ev) => {
        ev.preventDefault();
        try {
          const data = new FormData(ev.currentTarget);
          const read = (k: string) => JSON.parse(String(data.get(k)));
          if (
            !read("properties") ||
            Array.isArray(read("properties")) ||
            typeof read("properties") !== "object"
          )
            throw Error();
          const result = {
            ...e,
            geometry: read("geometry"),
            openings: read("openings"),
            additional_properties: {
              ...read("properties"),
              ...Object.fromEntries(
                Object.keys(options).map((k) => [
                  k,
                  e.additional_properties[k] ?? null,
                ]),
              ),
            },
          };
          if (e.field_evidence.some((x) => x.method === "measured" && !x.quote))
            throw Error();
          commit(result);
        } catch {
          warn(
            t(
              "راجع JSON أو وثّق معايرة القيم المقاسة.",
              "Check JSON or document calibration for measured fields.",
            ),
          );
        }
      }}
    >
      <h3>{t("تحرير العنصر", "Element editor")}</h3>
      <p>
        {t(
          "حدّد موضع المصدر بالنقر على اللوحة قبل تعديل القيمة. القياس يتطلب توثيق المعايرة.",
          "Click the source on the sheet before editing a value. Document calibration for measured entries.",
        )}{" "}
        <bdi>
          {point.page} · {point.x.toFixed(3)}, {point.y.toFixed(3)}
        </bdi>
      </p>
      {earthKeys.includes(e.library_item_id ?? "") && (
        <p>
          {t(
            "منطقة مستقلة واحدة. أدخل حدود قاع الحفر الفعلية شاملة مسافة العمل. للردم أدخل سماكة الردم الصافية وحجم العناصر المشغولة. راجع عدم التداخل قبل الاعتماد.",
            "One independent zone. Use actual excavation bottom limits with clearance or net fill thickness and occupied volume. Verify separation before approval.",
          )}
        </p>
      )}
      <div className="planGrid">
        {select(
          t("نوع الدليل", "Evidence"),
          method,
          ["manual", "written", "measured", "inferred", "unknown"],
          (v) => mode(v as typeof method),
          [
            t("يدوي", "Manual"),
            t("مكتوب", "Written"),
            t("مقاس", "Measured"),
            t("مستنتج", "Inferred"),
            t("مجهول", "Unknown"),
          ],
        )}
        <label>
          {t("النص أو سند المعايرة", "Quote or calibration")}
          <input value={note} onChange={(ev) => source(ev.target.value)} />
        </label>
        {select(
          t("الباب", "Division"),
          e.category_id ?? "",
          cats.map((x) => x.id),
          (v) =>
            change("category_id", {
              category_id: v || null,
              library_item_id: null,
            }),
          cats.map((x) => x.code + " · " + t(x.name.ar, x.name.en)),
        )}
        {select(
          t("البند", "Library item"),
          e.library_item_id ?? "",
          list.map((i) => i.id),
          (v) => change("library_item_id", { library_item_id: v || null }),
          list.map((x) => t(x.ar, x.en)),
        )}
        {(
          [
            "tag_or_name",
            "element_type",
            "floor_level",
            "material_spec",
          ] as const
        ).map((k) => (
          <label key={k}>
            {label(k, t)}
            <input
              value={e[k] ?? ""}
              onChange={(ev) => change(k, { [k]: ev.target.value || null })}
            />
          </label>
        ))}
        {[...fields, "count" as const].map((k) => (
          <label key={k}>
            {label(k, t)} {k === "count" ? "" : "(m)"}
            <input
              type="number"
              step={k === "count" ? 1 : "any"}
              min={0}
              defaultValue={
                (k === "count" ? initial.count : initial.dimensions_m[k]) ?? ""
              }
              onChange={(ev) => {
                const v = ev.target.value ? ev.target.valueAsNumber : null;
                change(
                  k,
                  k === "count"
                    ? { count: v }
                    : { dimensions_m: { ...e.dimensions_m, [k]: v } },
                );
              }}
            />
          </label>
        ))}
        {Object.entries(options).map(([k, opts]) => {
          const v = String(e.additional_properties[k] ?? "");
          const patch = (s: string) =>
            change(k, {
              additional_properties: {
                ...e.additional_properties,
                [k]: s || null,
              },
            });
          return opts.length ? (
            select(k, v, [...opts], patch)
          ) : (
            <label key={k}>
              {label(k, t)}
              <input value={v} onChange={(ev) => patch(ev.target.value)} />
            </label>
          );
        })}
      </div>
      <details>
        <summary>
          {t(
            "الإحداثيات المترية والمسارات والفتحات والخصائص الإضافية",
            "Metric coordinates, paths, openings and properties",
          )}{" "}
          · JSON
        </summary>
        {Object.entries({
          geometry: initial.geometry,
          openings: initial.openings,
          properties: Object.fromEntries(
            Object.entries(initial.additional_properties).filter(
              ([k]) => !(k in params(initial)),
            ),
          ),
        }).map(([k, v]) => (
          <label key={k}>
            {k}
            <textarea
              name={k}
              dir="ltr"
              defaultValue={JSON.stringify(v)}
              onChange={() => change(k, {})}
            />
          </label>
        ))}
      </details>
      <div className="planBar">
        {e.field_evidence.map((x, i) => (
          <button
            key={i}
            type="button"
            title={x.quote ?? ""}
            onClick={() => jump(x)}
          >
            {label(x.field, t)} · {x.method} ↗ {x.page}
          </button>
        ))}
      </div>
      {missing(e).length > 0 && (
        <p>
          {t("ينقص", "Missing")} ·{" "}
          {missing(e)
            .map((k) => label(k, t))
            .join(" · ")}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="planBar">
        <button data-variant="primary">
          {t("حفظ للمراجعة", "Save for review")}
        </button>
        <button type="button" onClick={cancel}>
          {t("إلغاء", "Cancel")}
        </button>
      </div>
    </form>
  );
}
