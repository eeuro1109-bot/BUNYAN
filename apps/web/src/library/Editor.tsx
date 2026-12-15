import { useState, type FormEvent } from "react";
import { Button, Card, Field } from "@bunyan/ui";
import type { Category, Calculation } from "@bunyan/boq-library";
import {
  units,
  references,
  referenceStates,
  type UnitId,
  type Reference,
} from "@bunyan/units";
import type { Translate } from "../preferences.tsx";
import { library, nextCode, ruleFor, bind, type Editor } from "./catalog.ts";

export function statusLabel(status: Reference["status"], t: Translate) {
  return t(
    referenceStates[status],
    {
      verified: "Verified",
      review: "Needs review",
      unavailable: "Unavailable",
    }[status],
  );
}
export function modeLabel(mode: Calculation["mode"], t: Translate) {
  return {
    manual: t("يدوي", "Manual"),
    automatic: t("آلي", "Automatic"),
    both: t("يدوي وآلي", "Manual and automatic"),
  }[mode];
}

export default function LibraryEditor({
  parent,
  editor,
  t,
  locale,
  close,
}: {
  parent: Category;
  editor: Editor;
  t: Translate;
  locale: "ar" | "en";
  close: () => void;
}) {
  const { previous: prev } = editor;
  const category = editor.kind === "category";
  const [code] = useState(() => prev?.code ?? nextCode(parent, category));
  const [unit, setUnit] = useState<UnitId | "">(prev?.unit ?? "");
  const [mode, setMode] = useState<Calculation["mode"]>(
    prev?.calculation.mode ?? "manual",
  );
  const [refId, setRefId] = useState(prev?.referenceId ?? "");
  const [source, setSource] = useState(
    prev?.measurement.source ?? "unspecified",
  );
  const [error, setError] = useState("");
  const ref = references.find((r) => r.id === refId);
  const rule = unit ? ruleFor(unit) : undefined;
  const version = (prev?.version ?? 0) + 1;
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!code) return;
    const data = new FormData(event.currentTarget);
    const read = (field: string) => String(data.get(field) ?? "").trim();
    const pair = (key: string) => ({
      ar: read(key + "Ar"),
      en: read(key + "En"),
    });
    try {
      const name = pair("name");
      const id = prev?.id ?? crypto.randomUUID();
      if (category)
        library.addCategory({ id, code, parentId: parent.id, name });
      else {
        if (!unit) return;
        const deductions = pair("deductions");
        library.addItem({
          id,
          code,
          name,
          version,
          origin: prev?.origin ?? "custom",
          categoryId: parent.id,
          description: pair("description"),
          unit,
          referenceId: refId || null,
          measurement:
            source === "unspecified"
              ? { source, method: null, deductions: null }
              : {
                  source,
                  method: pair("method"),
                  deductions:
                    deductions.ar || deductions.en ? deductions : null,
                },
          calculation: bind(mode, unit, read("output")),
        });
      }
      close();
    } catch (e) {
      setError(
        e instanceof Error && e.message.includes("Duplicate")
          ? t(
              "هذا الاسم أو الرمز مستخدم في التصنيف.",
              "Name or code already used in this category.",
            )
          : t(
              "تحقق من النصوص باللغتين ووحدة القياس والربط.",
              "Check both translations, the unit and the calculation link.",
            ),
      );
    }
  }
  function fields(
    key: string,
    title: string,
    initial?: { ar: string; en: string } | null,
    required = true,
  ) {
    return (
      <>
        <Field
          name={key + "Ar"}
          label={title + t(" بالعربية", " (Arabic)")}
          required={required}
          dir="rtl"
          defaultValue={initial?.ar}
        />
        <Field
          name={key + "En"}
          label={title + t(" بالإنجليزية", " (English)")}
          required={required}
          dir="ltr"
          defaultValue={initial?.en}
        />
      </>
    );
  }
  return (
    <Card>
      <form onSubmit={save} className="libForm">
        <h2>
          {category
            ? t("تصنيف فرعي جديد", "New subcategory")
            : prev
              ? t("إصدار جديد", "New revision")
              : t("بند مخصص جديد", "New custom item")}{" "}
          <bdi>
            {code} {!category && " · v" + version}
          </bdi>
        </h2>
        {fields("name", t("الاسم", "Name"), prev?.name)}
        {!category && (
          <>
            {fields(
              "description",
              t("الوصف", "Description"),
              prev?.description,
            )}
            <label>
              {t("وحدة القياس", "Unit")}
              <select
                required
                name="unit"
                value={unit}
                onChange={(e) => {
                  setUnit(e.target.value as UnitId);
                  setMode("manual");
                }}
              >
                <option value="">{t("اختر الوحدة", "Select unit")}</option>
                {(["contractual", "physical", "scalar"] as const).map(
                  (kind, i) => (
                    <optgroup
                      key={kind}
                      label={
                        [
                          t("تعاقدية", "Contractual"),
                          t("فيزيائية", "Physical"),
                          t("عدد ونسبة", "Count and ratio"),
                        ][i]
                      }
                    >
                      {Object.entries(units)
                        .filter(([, u]) => u.kind === kind)
                        .map(([key, u]) => (
                          <option key={key} value={key}>
                            {u.name[locale]} ({u.symbol[locale]})
                          </option>
                        ))}
                    </optgroup>
                  ),
                )}
              </select>
            </label>
            <label>
              {t("نوع الحساب", "Calculation mode")}
              <select
                name="mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as Calculation["mode"])}
              >
                {(["manual", "automatic", "both"] as const).map((m) => (
                  <option key={m} disabled={m !== "manual" && !rule} value={m}>
                    {modeLabel(m, t)}
                  </option>
                ))}
              </select>
            </label>
            {mode !== "manual" && rule && (
              <>
                <label>
                  {t("مخرج الحساب", "Calculation output")}
                  <select
                    name="output"
                    defaultValue={prev?.calculation.link?.output ?? "net"}
                  >
                    <option value="net">{t("الصافي", "Net")}</option>
                    <option value="waste">
                      {t("الهدر التقديري", "Estimated waste")}
                    </option>
                    <option value="estimatedTotal">
                      {t("الإجمالي التقديري", "Estimated total")}
                    </option>
                  </select>
                </label>
                <p>
                  {t("ربط فقط دون تشغيل الحساب", "Link only, no calculation")} ·{" "}
                  <bdi>
                    {rule.id} / v{rule.version}
                  </bdi>
                </p>
              </>
            )}
            <label>
              {t("المرجع الهندسي", "Engineering reference")}
              <select
                name="reference"
                value={refId}
                onChange={(e) => {
                  setRefId(e.target.value);
                  if (source === "reference") setSource("unspecified");
                }}
              >
                <option value="">{t("دون مرجع", "No reference")}</option>
                {references.map((r) => (
                  <option key={r.id} value={r.id}>
                    {t(r.family, r.id)}
                  </option>
                ))}
              </select>
              {statusLabel(ref?.status ?? "unavailable", t)}
            </label>
            <label>
              {t(
                "مصدر طريقة القياس والاستقطاعات",
                "Measurement and deduction source",
              )}
              <select
                value={source}
                name="source"
                onChange={(e) => setSource(e.target.value as typeof source)}
              >
                <option value="unspecified">
                  {t("غير محدد", "Unspecified")}
                </option>
                <option value="project">
                  {t("تعليمات المشروع", "Project instructions")}
                </option>
                <option value="reference" disabled={ref?.status !== "verified"}>
                  {t("مرجع موثّق", "Verified reference")}
                </option>
              </select>
            </label>
            {source !== "unspecified" && (
              <>
                {fields(
                  "method",
                  t("طريقة القياس", "Measurement method"),
                  prev?.measurement.method,
                )}
                {fields(
                  "deductions",
                  t("الاستقطاعات (اختياري)", "Deductions (optional)"),
                  prev?.measurement.deductions,
                  false,
                )}
              </>
            )}
          </>
        )}
        {(!code || error) && (
          <p role="alert">
            {error || t("لا توجد رموز متاحة", "No remaining codes")}
          </p>
        )}
        <div className="libActions">
          <Button type="submit" disabled={!code}>
            {t("حفظ", "Save")}
          </Button>
          <Button variant="outline" onClick={close}>
            {t("إلغاء", "Cancel")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
