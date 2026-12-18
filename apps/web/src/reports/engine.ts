import { statusText } from "../drawings/status.ts";
import { referenceStates, units } from "@bunyan/units";
import { boq, D } from "../boq/store.ts";
import type { Cell, Sheet } from "../boq/export.ts";
import type { Translate } from "../preferences.tsx";
import type { RecordSet } from "../drawings/archive.ts";
import { fields } from "../drawings/schema.ts";
import { calculate, conflicts } from "../drawings/bridge.ts";
const num = (v: string | null) =>
  v !== null && new D(v).sd() <= 15 && new D(Number(v)).eq(v) ? Number(v) : v;
export function report(
  t: Translate,
  versions: RecordSet[],
  notes: string,
): Sheet[] {
  const latest = new Map<string, RecordSet>();
  for (const v of versions)
    if ((latest.get(v.data.drawing.id)?.version ?? 0) < v.version)
      latest.set(v.data.drawing.id, v);
  const archive = [...latest.values()],
    docs = archive.map((r) => r.data),
    lang = t("ar", "en") as "ar" | "en";
  const info = boq.settings,
    sum = boq.getProjectTotal(),
    rows = boq.getCategoryTotals().flatMap((g) => g.items);
  const elements = docs.flatMap((a) =>
    a.extracted_elements.map((e) => ({
      a,
      e,
      name: a.drawing.sheet_number ?? a.drawing.file_name,
      issues: conflicts(a, e, docs),
    })),
  );
  const tag = t("العنصر", "Tag"),
    sheet = t("اللوحة", "Sheet"),
    unit = t("الوحدة", "Unit"),
    net = t("الصافي", "Net"),
    supply = t("التجهيز", "Supply"),
    spec = t("المواصفة", "Specification"),
    source = t("المصدر", "Source"),
    status = t("الحالة", "Status"),
    formula = t("المعادلة", "Formula");
  const sections: Sheet[] = [];
  function add(name: string, header: string[], data: Cell[][]) {
    sections.push({ name, rows: [header, ...data] });
  }
  add(
    t("الملخص الهندسي", "Engineering summary"),
    [t("البيان", "Field"), t("القيمة", "Value")],
    [
      [t("المشروع", "Project"), info.project],
      [t("الجهة", "Client"), info.client],
      [t("رقم التقرير", "Report ID"), info.report],
      [t("التاريخ", "Date"), info.date],
      [
        status,
        t(
          "تقرير مراجعة هندسية · لا يمثل اعتماداً رسمياً",
          "Engineering review · not official certification",
        ),
      ],
      [t("ملخص المهندس", "Engineer notes"), notes],
      [t("المخططات", "Drawings"), archive.length],
      [
        t("العناصر المراجعة بالموافقة", "Approved elements"),
        elements.filter((x) => x.e.review_status === "approved").length,
      ],
      [t("المسعّر", "Priced"), sum.priced],
      [t("غير المسعّر", "Unpriced"), sum.unpriced],
      [
        t("إجمالي المسعّر مع التسويات", "Priced total with adjustments") +
          " IQD",
        sum.priced ? num(sum.total.toFixed()) : null,
      ],
      [t("سند التسويات", "Adjustments reference"), info.contract],
    ],
  );
  add(
    t("المخططات", "Drawings"),
    [
      sheet,
      t("الملف", "File"),
      t("التخصص", "Type"),
      t("الطابق", "Floor"),
      t("الإصدار", "Revision"),
      "v",
      t("المقياس", "Scale"),
      unit,
      t("الصفحات", "Pages"),
    ],
    archive.map(({ data: { drawing: d }, pages, version }) => [
      d.sheet_number,
      d.file_name,
      d.drawing_type,
      d.floor_level,
      d.revision,
      version,
      d.scale,
      d.original_unit,
      pages,
    ]),
  );
  add(
    t("الملاحظات الفنية", "Technical observations"),
    [
      sheet,
      t("الملخص الأولي", "Preliminary notes"),
      t("الملاحظات", "Observations"),
      t("النواقص", "Missing"),
      t("التعارضات", "Conflicts"),
    ],
    docs.map(({ drawing: d, project_report: p }) => [
      d.file_name,
      p.executive_summary,
      p.technical_observations.join("\n"),
      p.missing_data_alerts.join("\n"),
      p.dimension_conflicts.join("\n"),
    ]),
  );
  add(
    t("العناصر", "Elements"),
    [
      sheet,
      tag,
      t("الطابق", "Floor"),
      t("البند", "Item"),
      t("العدد", "Count"),
      ...t(
        "طول عرض ارتفاع سمك عمق قطر",
        "Length Width Height Thickness Depth Diameter",
      )
        .split(" ")
        .map((x) => x + " m"),
      spec,
      status,
    ],
    elements.map(({ name, e, a }) => [
      name,
      e.tag_or_name,
      e.floor_level ?? a.drawing.floor_level,
      e.library_item_id,
      e.count,
      ...fields.map((k) => e.dimensions_m[k]),
      e.material_spec,
      statusText(e.review_status, t),
    ]),
  );
  add(
    t("أدلة الاستخراج", "Evidence"),
    [
      sheet,
      tag,
      t("الحقل", "Field"),
      source,
      t("الصفحة", "Page"),
      "X",
      "Y",
      t("الدليل", "Quote"),
    ],
    elements.flatMap(({ name, e }) =>
      e.field_evidence.map((f) => [
        name,
        e.tag_or_name,
        f.field,
        statusText(f.method, t),
        f.page,
        f.x,
        f.y,
        f.quote,
      ]),
    ),
  );
  add(
    t("متابعة المراجعة", "Review queue"),
    [
      sheet,
      tag,
      status,
      t("الحساب", "Calculation"),
      t("نواقص", "Missing"),
      t("تعارض أو تكرار", "Conflicts or duplicates"),
    ],
    elements
      .filter(
        ({ e, issues }) =>
          issues.length ||
          e.review_status !== "approved" ||
          !["transferred", "calculated"].includes(e.calculation_status),
      )
      .map(({ name, e, issues }) => [
        name,
        e.tag_or_name,
        statusText(e.review_status, t),
        statusText(e.calculation_status, t),
        e.missing_fields.join(", "),
        issues.join("\n"),
      ]),
  );
  add(
    t("حصر المخططات", "Drawing takeoff"),
    [sheet, tag, unit, net, formula, status],
    elements.flatMap(({ a, name, e, issues }): Cell[][] => {
      if (e.review_status !== "approved" || issues.length) return [];
      try {
        const q = calculate(a, e);
        return q
          ? [
              [
                name,
                e.tag_or_name,
                units[q.unit].symbol[lang],
                num(new D(q.gross).minus(q.deductions ?? 0).toFixed()),
                q.formula ?? null,
                statusText(e.calculation_status, t),
              ],
            ]
          : [];
      } catch {
        return [
          [
            name,
            e.tag_or_name,
            null,
            null,
            null,
            t("تلزم إعادة المراجعة", "Review again"),
          ],
        ];
      }
    }),
  );
  add(
    t("جدول الكميات", "BOQ"),
    [
      "#",
      t("الوصف", "Description"),
      unit,
      net,
      supply,
      t("المنفذ", "Actual"),
      t("الدفع", "Payable"),
      t("السعر", "Price") + " IQD",
      t("المبلغ", "Amount") + " IQD",
    ],
    rows.map((r) => [
      r.number,
      r[lang] || r.ar,
      units[r.unit].symbol[lang],
      num(r.net),
      num(r.supply),
      num(r.actual),
      num(r.payment),
      num(r.price),
      num(r.amount),
    ]),
  );
  add(
    t("المواد الأولية", "Materials"),
    [t("المادة", "Material"), spec, unit, net, supply],
    boq
      .getMaterialTotals()
      .map((m) => [
        m.name,
        m.spec,
        units[m.unit].symbol[lang],
        num(m.net.toFixed()),
        num(m.supply.toFixed()),
      ]),
  );
  add(
    t("المعادلات والمراجع", "Sources and references"),
    [
      "#",
      source,
      formula,
      t("طريقة الكيل", "Measurement"),
      spec,
      t("المرجع", "Reference"),
      status,
      t("المواد", "Materials"),
    ],
    rows.map((r) => [
      r.number,
      [r.source, r.calculatorId, r.elementId].join(" · "),
      r.formula,
      r.method,
      r.specification,
      r.reference,
      lang === "ar" ? referenceStates[r.status] : r.status,
      r.materials.length || t("غير متوفرة", "Unavailable"),
    ]),
  );
  add(
    t("سجل المراجعات", "Review history"),
    [t("الوقت", "Time"), source, t("الإجراء", "Action")],
    [
      ...versions.map((r) => [
        r.at,
        r.data.drawing.file_name + " v" + r.version,
        r.event,
      ]),
      ...boq.log.map((l) => [l.at, "BOQ", l.event]),
    ],
  );
  return sections;
}
