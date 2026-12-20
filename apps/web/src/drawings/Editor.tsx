import { useState } from "react";
import type { Translate } from "../preferences.tsx";
import { earthKeys } from "./earth.ts";
import {
  categories,
  choices,
  params,
  missing,
  isGeometry,
  calculationMissing,
} from "./bridge.ts";
import { fields, type Element, type Position } from "./schema.ts";
import { label } from "./labels.ts";
import { statusText } from "./status.ts";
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
      conflicting_fields: (e.conflicting_fields ?? []).filter(
        (k) =>
          k !== field &&
          !(
            field === "properties" &&
            Object.hasOwn(e.additional_properties, k) &&
            !(k in params(e))
          ),
      ),
      field_evidence: [
        ...e.field_evidence
          .filter(
            (x) =>
              x.field !== field ||
              x.method === "written" ||
              x.method === "inferred",
          )
          .slice(-499),
        {
          page: point.page,
          x: point.x,
          y: point.y,
          field,
          ...(["category_id", "library_item_id"].includes(field)
            ? { origin: "manual" as const, method: "manual" as const }
            : { method }),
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
        {[true, false].map((geometry) => {
          const entries = Object.entries(options).filter(
            ([k]) => isGeometry(k) === geometry,
          );
          return (
            entries.length > 0 && (
              <div key={String(geometry)} style={{ gridColumn: "1 / -1" }}>
                <h4>
                  {geometry
                    ? t("بيانات هندسية إضافية", "Additional geometry")
                    : t(
                        "إعدادات الحساب بعد المراجعة",
                        "Calculation settings after review",
                      )}
                </h4>
                <div className="planGrid">
                  {entries.map(([k, opts]) => {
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
                        <input
                          value={v}
                          onChange={(ev) => patch(ev.target.value)}
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            )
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
        <p>
          {t(
            "لكل فتحة أدخل x وy بالمتر من ركن الوجه، وcopy لرقم النسخة بدءاً من 1، وcount بقيمة 1.",
            "Enter each opening separately with x/y offsets in metres from the face corner, copy index starting at 1 and count 1.",
          )}
        </p>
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
            {label(k, t)}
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
            {label(x.field, t)} · {statusText(x.method, t)} ↗ {x.page}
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
      {!!calculationMissing(e).length && (
        <p>
          {t("قبل الحساب", "Before calculation")} ·{" "}
          {calculationMissing(e)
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
