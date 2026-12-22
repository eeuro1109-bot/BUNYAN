import { conflictIndex } from "../drawings/review.ts";
import { contexts, evaluate } from "../drawings/validation/engine.ts";
import { ruleName, severity, phase } from "../drawings/validation/Center.tsx";
import { instanceKey } from "../drawings/spatial/review.ts";
import { currentSnapshot, type Spatial } from "../drawings/spatial/model.ts";
import { title, state } from "../drawings/spatial/review.ts";
import { indexes } from "../drawings/spatial/engine.ts";
import { caption, targetName } from "../drawings/classification/labels.ts";
import { issueLabel, label } from "../drawings/labels.ts";
import { statusText, pageDetails } from "../drawings/status.ts";
import { referenceStates, units } from "@bunyan/units";
import { boq, D, drawingId, materialTotals } from "../boq/store.ts";
import type { Cell, Sheet } from "../boq/export.ts";
import type { Translate } from "../preferences.tsx";
import type { RecordSet } from "../drawings/archive.ts";
import { fields } from "../drawings/schema.ts";
import {
  calculate,
  missing,
  calculationMissing,
  conflicts,
  choices,
  categories,
} from "../drawings/bridge.ts";
const num = (v: string | null) =>
  v !== null && new D(v).sd() <= 15 && new D(Number(v)).eq(v) ? Number(v) : v;
export type ReportMode = "executive" | "detailed" | "audit";
export function report(
  t: Translate,
  versions: RecordSet[],
  notes: string,
  project: boolean,
  session: string,
  sessionRecords: RecordSet[],
  saved?: Spatial,
  mode: ReportMode = "executive",
): Sheet[] {
  const audit = mode === "audit",
    detail = mode !== "executive";
  const latest = new Map<string, RecordSet>();
  for (const v of versions)
    if ((latest.get(v.data.drawing.id)?.version ?? 0) < v.version)
      latest.set(v.data.drawing.id, v);
  const archive = [...latest.values()],
    docs = archive.map((r) => r.data),
    lang = t("ar", "en") as "ar" | "en";
  const info = boq.settings;
  const scope = new Map<string, RecordSet>();
  for (const r of sessionRecords)
    if ((scope.get(r.data.drawing.id)?.version ?? 0) < r.version)
      scope.set(r.data.drawing.id, r);
  const sessionDocs = [...scope.values()].map((r) => r.data);
  const validation = contexts([...scope.values()], saved, boq.getBOQItems());
  const computed = new Map<string, ReturnType<typeof calculate>>();
  function takeoff(id: string) {
    if (!computed.has(id)) computed.set(id, calculate(validation.get(id)!));
    return computed.get(id);
  }
  const rows = boq.getCategoryTotals().flatMap((g) =>
    g.items.filter((r) => {
      if (r.calculatorId !== "drawing") return project;
      if (latest.has(drawingId(r))) return true;
      try {
        const link = JSON.parse(r.inputs);
        return project && link.deleted && link.session === session;
      } catch {
        return false;
      }
    }),
  );
  const priced = rows.filter((r) => r.amount !== null);
  const settled = project && rows.length === boq.getBOQItems().length;
  const sum = {
    priced: priced.length,
    unpriced: rows.length - priced.length,
    total: settled
      ? boq.getProjectTotal().total
      : priced.reduce((s, x) => s.add(x.amount!), new D(0)),
  };
  const describe = (category: string | null, id: string | null) => {
    const option = category && choices(category).find((i) => i.id === id);
    return option
      ? option[lang]
      : (categories().find((c) => c.id === category)?.name[lang] ?? null);
  };

  const marksByTag = conflictIndex(sessionDocs);
  const elements = docs.flatMap((a) => {
    const pages = new Map(a.sheets?.map((s) => [s.page, s]));
    return a.extracted_elements.map((e) => {
      const page = e.source_references[0]?.page,
        s = page ? pages.get(page) : undefined;
      return {
        a,
        e,
        name: [s?.number ?? a.drawing.file_name, page]
          .filter(Boolean)
          .join(" · "),
        discipline:
          e.classification?.discipline ??
          s?.discipline ??
          a.drawing.drawing_type,
        floor: e.floor_level ?? s?.floor ?? a.drawing.floor_level,
        issues: conflicts(a, e, marksByTag),
      };
    });
  });
  const order = new Intl.Collator(lang, { numeric: true });
  elements.sort(
    (a, b) =>
      order.compare(a.discipline ?? "", b.discipline ?? "") ||
      order.compare(a.floor ?? "", b.floor ?? "") ||
      order.compare(a.name, b.name),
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
    if (data.length) sections.push({ name, rows: [header, ...data] });
  }
  add(
    t("الملخص الهندسي", "Engineering summary"),
    [t("البيان", "Field"), t("القيمة", "Value")],
    [
      ["BUNYAN | بنيان", t("تقرير هندسي", "Engineering report")],
      [t("المشروع", "Project"), info.project],
      [
        t("نطاق التقرير", "Scope"),
        project
          ? t("المشروع والجلسة المختارة", "Project and selected session")
          : t("مخططات محددة", "Selected drawings"),
      ],
      [
        t("المكونات", "Components"),
        [
          ...new Set(
            elements
              .filter((x) => x.e.review_status !== "rejected")
              .map(
                ({ e }) =>
                  describe(e.category_id, e.library_item_id) ?? e.element_type,
              )
              .filter(Boolean),
          ),
        ].join(" · "),
      ],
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
        t("الصفحات المسجلة", "Registered pages"),
        docs.reduce((n, a) => n + (a.sheets?.length ?? 0), 0),
      ],
      [t("العناصر المستخرجة", "Extracted elements"), elements.length],
      [
        t("عناصر مرتبطة بباب واضح", "Elements with unambiguous division"),
        elements.filter(
          ({ e }) =>
            e.category_id &&
            e.classification?.status !== "ambiguous" &&
            e.classification?.status !== "unclassified",
        ).length,
      ],
      [
        t("عناصر فيها نواقص رسم", "Missing drawing inputs"),
        elements.filter(({ e }) => missing(e).length).length,
      ],
      [
        t("عناصر فيها تعارضات", "Elements with conflicts"),
        elements.filter(
          ({ e, issues }) => issues.length || e.conflicting_fields?.length,
        ).length,
      ],
      [
        t("العناصر المراجعة بالموافقة", "Approved elements"),
        elements.filter((x) => x.e.review_status === "approved").length,
      ],
      [
        t("بلاغات نواقص اللوحات", "Sheet alerts"),
        docs.reduce(
          (n, a) => n + new Set(a.project_report.missing_data_alerts).size,
          0,
        ),
      ],
      [
        t("تعارضات اللوحات", "Sheet conflicts"),
        docs.reduce(
          (n, a) => n + new Set(a.project_report.dimension_conflicts).size,
          0,
        ),
      ],
      [t("المسعّر", "Priced"), sum.priced],
      [t("غير المسعّر", "Unpriced"), sum.unpriced],
      [
        (settled
          ? t("إجمالي المسعّر مع التسويات", "Priced total with adjustments")
          : t(
              "إجمالي المسعّر ضمن النطاق قبل التسويات",
              "Scoped priced subtotal",
            )) + " IQD",
        sum.priced ? num(sum.total.toFixed()) : null,
      ],
      [
        t("سند التسويات", "Adjustments reference"),
        settled ? info.contract : null,
      ],
    ].filter((row) => row[1] !== "" && row[1] != null),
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
  if (detail)
    add(
      t("الملاحظات الفنية", "Technical observations"),
      [
        sheet,
        t("النظام الإنشائي المنصوص عليه", "Explicit structural system"),
        t("الملخص الأولي", "Preliminary notes"),
        t("الملاحظات", "Observations"),
        t("النواقص", "Missing"),
        t("التعارضات", "Conflicts"),
      ],
      docs.map(({ drawing: d, project_report: p, cad }) => [
        d.file_name,
        p.structural_system,
        p.executive_summary,
        [
          ...p.technical_observations,
          ...(cad
            ? [
                "DXF · $INSUNITS " +
                  cad.code +
                  " · " +
                  (cad.unit ?? "—") +
                  " · " +
                  (cad.factor ?? "—") +
                  " m · " +
                  cad.approval,
                ...cad.issues,
                ...cad.references.map(
                  (r) =>
                    "XREF " +
                    r.name +
                    " → " +
                    (sessionDocs.find((a) => a.drawing.id === r.file)?.drawing
                      .file_name ?? "—"),
                ),
              ]
            : []),
        ].join("\n"),
        p.missing_data_alerts.filter((v) => !v.startsWith("⊘ ")).join("\n"),
        p.dimension_conflicts.filter((s) => !s.startsWith("↔ ")).join("\n"),
      ]),
    );
  const disciplineLabel = t("التخصص", "Discipline");
  add(
    t("العناصر", "Elements"),
    [
      sheet,
      disciplineLabel,
      t("الطابق", "Floor"),
      tag,
      t("البند", "Item"),
      t("العدد", "Count"),
      t(
        "الأبعاد بالمتر والقياسات (* مستنتج)",
        "Dimensions in m and measurements (* inferred)",
      ),
      spec,
      status,
    ],
    elements.map(({ name, discipline, floor, e }) => {
      const dimensions = fields.flatMap((k) => {
        const value = e.dimensions_m[k];
        if (value == null) return [];
        const inferred =
          e.field_evidence.some(
            (f) => f.field === k && f.method === "inferred",
          ) &&
          !e.field_evidence.some((f) => f.field === k && f.method === "manual");
        return [label(k, t) + " " + value + (inferred ? " *" : "")];
      });
      const raw = e.additional_properties.size;
      if (
        raw != null &&
        (detail ||
          !dimensions.length ||
          e.field_evidence.some((f) => f.field === "size_review"))
      )
        dimensions.push(String(raw));
      if (e.additional_properties.level != null)
        dimensions.push(
          t("منسوب", "Level") + " " + e.additional_properties.level,
        );
      for (const [k, v] of Object.entries(e.additional_properties)) {
        if (v == null || k === "level") continue;
        const proof = e.field_evidence.find(
          (f) => f.field === k && f.conversion,
        );
        if (proof?.conversion)
          dimensions.push(label(k, t) + " " + v + " " + proof.conversion.base);
      }
      return [
        name,
        discipline,
        floor,
        e.tag_or_name,
        describe(e.category_id, e.library_item_id) ?? e.element_type,
        e.count,
        dimensions.join(" · "),
        e.material_spec,
        statusText(e.review_status, t),
      ];
    }),
  );
  if (!audit) {
    // Aggregate only for presentation. Preserve the rule outcomes and their history.
    const groups = new Map<
      string,
      {
        rule: string;
        discipline: string | null;
        state: string;
        affected: Set<number>;
      }
    >();
    elements.forEach(({ a, e, discipline }, i) => {
      const ctx = validation.get(instanceKey(a.drawing.id, e.element_id));
      const group = (rule: string, state: string) => {
        const key = JSON.stringify([rule, discipline, state]);
        if (!groups.has(key))
          groups.set(key, { rule, discipline, state, affected: new Set() });
        groups.get(key)!.affected.add(i);
      };
      if (!ctx)
        group(
          t("سياق التحقق", "Validation context"),
          severity("NotEvaluated", t),
        );
      else
        for (const f of evaluate(ctx).findings) {
          if (f.status === "Passed" || f.status === "NotApplicable") continue;
          group(f.id + " · " + ruleName(f.id, t), severity(f.status, t));
        }
    });
    add(
      t("ملخص التحقق", "Validation summary"),
      [
        t("القاعدة", "Rule"),
        disciplineLabel,
        status,
        t("المتأثرة", "Affected"),
        t("أمثلة من العناصر واللوحات", "Example elements and sheets"),
      ],
      [...groups.values()].map((g) => [
        g.rule,
        g.discipline,
        g.state,
        g.affected.size,
        Array.from(g.affected)
          .slice(0, 4)
          .map((i) => {
            const x = elements[i]!;
            return [x.e.tag_or_name, x.name].filter(Boolean).join(" · ");
          })
          .join(" / "),
      ]),
    );
  }
  if (audit) {
    add(
      t("التحقق الهندسي", "Engineering validation"),
      [
        sheet,
        tag,
        t("المسار", "Workflow"),
        t("اكتمال المدخلات", "Complete inputs"),
        t("جاهزية الحساب", "Calculation ready"),
        t("القاعدة", "Rule"),
        t("الإصدار", "Version"),
        status,
        source,
        t("الدليل", "Evidence"),
      ],
      elements.flatMap(({ a, e, name }): Cell[][] => {
        const ctx = validation.get(instanceKey(a.drawing.id, e.element_id));
        if (!ctx) return [];
        const v = evaluate(ctx);
        return v.findings.map((f) => [
          name,
          e.tag_or_name,
          phase(v.phase, t),
          v.complete ? t("نعم", "Yes") : t("لا", "No"),
          v.ready ? t("نعم", "Yes") : t("لا", "No"),
          f.id + " · " + ruleName(f.id, t),
          f.version,
          severity(f.status, t),
          f.source,
          f.detail,
        ]);
      }),
    );
    const visited = new Set<string>();
    add(
      t("سجل التحقق", "Validation history"),
      [
        sheet,
        tag,
        t("التاريخ", "Date"),
        t("المراجع", "Reviewer"),
        t("القرار", "Decision"),
        t("نتائج القواعد", "Rule outcomes"),
      ],
      versions.flatMap((r) =>
        Object.entries(r.validation ?? {}).flatMap(([id, x]): Cell[][] => {
          const k = JSON.stringify([r.data.drawing.id, id, x.at, x.action]);
          if (visited.has(k)) return [];
          visited.add(k);
          return [
            [
              r.data.drawing.file_name,
              r.data.extracted_elements.find((e) => e.element_id === id)
                ?.tag_or_name ?? null,
              x.at,
              x.receipt?.user ?? t("محلي غير موثق", "Unverified local"),
              x.action,
              x.findings
                .map(
                  (f) => f.id + " v" + f.version + " " + severity(f.status, t),
                )
                .join(" · "),
            ],
          ];
        }),
      ),
    );
    const spatial = currentSnapshot(saved, [...scope.values()]);
    if (spatial) {
      const { instances, occurrences, views } = indexes(spatial);
      const describePoint = (id: string) => {
        const o = occurrences.get(id),
          v = o && views.get(o.view),
          e = o && instances.get(o.instance);
        return v && e && latest.has(v.file)
          ? [
              v.number ?? latest.get(v.file)!.data.drawing.file_name,
              v.page,
              v.revision,
              e.tag,
            ]
              .filter((x) => x != null)
              .join(" · ")
          : null;
      };
      add(
        t("العلاقات المكانية", "Spatial links"),
        [
          tag,
          t("العلاقة", "Relation"),
          t("الموضع المرتبط", "Linked location"),
          source,
          t("الدليل", "Evidence"),
          status,
          t("المراجعة", "Review"),
        ],
        spatial.links.flatMap((r) => {
          const a = describePoint(r.from),
            b = r.to ? describePoint(r.to) : null;
          if (!a || (r.to && !b)) return [];
          return [
            [
              a,
              title(r.kind, t),
              b,
              r.proof.source,
              [r.proof.text, r.proof.written, r.proof.measured]
                .filter((x) => x != null)
                .join(" · "),
              state(r, t) + (r.conflict ? " ⚠" : ""),
              r.note,
            ],
          ];
        }),
      );
    }
  }
  if (detail) {
    add(
      t("التصنيف الهندسي", "Engineering classification"),
      [
        sheet,
        tag,
        t("التخصص", "Discipline"),
        t("نوع العنصر", "Type"),
        t("الباب والبند", "Division and item"),
        t("حالة التصنيف", "Classification"),
        t("الترجيح التقديري %", "Heuristic score %"),
        t("الأسباب", "Reasons"),
        t("البدائل", "Alternatives"),
        t("مصادر الترجيح", "Sources"),
      ],
      elements.map(({ name, e }) => {
        const c = e.classification;
        return [
          name,
          e.tag_or_name,
          c?.discipline ?? null,
          c?.type ?? e.element_type,
          describe(e.category_id, e.library_item_id),
          c ? caption(c.status, t) : null,
          c?.score != null ? Math.round(c.score * 100) : null,
          c?.reasons.map((r) => caption(r, t)).join(" · ") ?? null,
          c?.alternatives.map((v) => targetName(v, t)).join(" / ") ?? null,
          c
            ? [
                ...new Set(
                  c.evidence.map(
                    (f) =>
                      caption(f.source, t) +
                      " · " +
                      f.page +
                      (audit ? " · " + f.quote : ""),
                  ),
                ),
              ].join(" / ")
            : null,
        ];
      }),
    );
    const evidenceRows = (
      name: string,
      element: string | null,
      proofs: NonNullable<(typeof docs)[number]["drawing_evidence"]>,
    ) => {
      const groups = new Map<
        string,
        { proof: (typeof proofs)[number]; fields: Set<string> }
      >();
      for (const f of proofs) {
        if (
          !audit &&
          !f.conversion &&
          !fields.some((k) => k === f.field) &&
          !["count", "material_spec", "size", "level", "size_review"].includes(
            f.field,
          ) &&
          f.method !== "inferred"
        )
          continue;
        const k = JSON.stringify([
          f.page,
          f.x,
          f.y,
          f.method,
          f.origin,
          f.model,
          f.region_id,
          f.confidence,
          f.quote,
          f.region_box,
          f.ocr_line,
        ]);
        if (!groups.has(k)) groups.set(k, { proof: f, fields: new Set() });
        const c = f.conversion;
        groups
          .get(k)!
          .fields.add(
            label(f.field, t) +
              (c
                ? " · " +
                  c.raw +
                  " → " +
                  c.value +
                  " " +
                  c.base +
                  " (×" +
                  c.factor +
                  " · " +
                  c.unit +
                  " · " +
                  (c.source === "compound"
                    ? t("بعد مركب", "Compound dimension")
                    : c.source === "text"
                      ? t("النص", "Text")
                      : c.source === "header"
                        ? t("العمود", "Header")
                        : c.source === "sheet"
                          ? sheet
                          : c.source) +
                  ")"
                : ""),
          );
      }
      return [...groups.values()].map(({ proof: f, fields }) => [
        name,
        element,
        [...fields].join(t("، ", ", ")),
        [
          statusText(f.method, t),
          f.origin === "vision"
            ? f.model
            : f.origin === "cad"
              ? "CAD"
              : f.origin === "pdf"
                ? "PDF"
                : f.origin === "ocr"
                  ? "OCR"
                  : null,
          f.region_id,
          f.confidence == null ? null : Math.round(f.confidence * 100) + "%",
        ]
          .filter(Boolean)
          .join(" · "),
        f.page,
        Number(f.x.toFixed(3)),
        Number(f.y.toFixed(3)),
        f.quote,
      ]);
    };
    add(
      t("أدلة الاستخراج", "Evidence"),
      [
        sheet,
        tag,
        t("الحقول", "Fields"),
        source,
        t("الصفحة", "Page"),
        "X",
        "Y",
        t("الدليل", "Quote"),
      ],
      [
        ...docs.flatMap((a) =>
          evidenceRows(a.drawing.file_name, null, a.drawing_evidence ?? []),
        ),
        ...elements.flatMap(({ name, e }) =>
          evidenceRows(name, e.tag_or_name, e.field_evidence),
        ),
      ],
    );
    add(
      t("متابعة المراجعة", "Review queue"),
      [
        sheet,
        tag,
        status,
        t("الحساب", "Calculation"),
        t("نواقص الرسم", "Missing drawing data"),
        t("إعدادات الحساب", "Calculator settings"),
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
          missing(e)
            .map((k) => label(k, t))
            .join(" · "),
          calculationMissing(e)
            .map((k) => label(k, t))
            .join(" · "),
          [
            ...(e.conflicting_fields ?? []).map((k) => label(k, t)),
            ...issues.map((v) => issueLabel(v, t)),
          ].join("\n"),
        ]),
    );
  }
  add(
    t("حصر المخططات", "Drawing takeoff"),
    [sheet, tag, unit, net, formula, status],
    elements.flatMap(({ a, name, e, issues }): Cell[][] => {
      if (e.review_status !== "approved" || issues.length) return [];
      try {
        const q = takeoff(instanceKey(a.drawing.id, e.element_id));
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
      r.payment ? num(r.payment) : t("بانتظار اعتماد الدفع", "Payment pending"),
      num(r.price),
      num(r.amount),
    ]),
  );
  add(
    t("المواد الأولية", "Materials"),
    [t("المادة", "Material"), spec, unit, net, supply],
    materialTotals(rows).map((m) => [
      m.name,
      m.spec,
      units[m.unit].symbol[lang],
      num(m.net.toFixed()),
      num(m.supply.toFixed()),
    ]),
  );
  if (detail)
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
        r.calculatorId === "drawing"
          ? (latest.get(drawingId(r))?.data.drawing.file_name ??
            t("مصدر محذوف", "Source deleted"))
          : [r.source, r.calculatorId].filter(Boolean).join(" · "),
        r.formula,
        r.method,
        r.specification,
        r.reference,
        lang === "ar" ? referenceStates[r.status] : r.status,
        r.materials.length || t("غير متوفرة", "Unavailable"),
      ]),
    );
  if (audit)
    add(
      t("سجل المراجعات", "Review history"),
      [t("الوقت", "Time"), source, t("الإجراء", "Action")],
      [
        ...versions.map((r) => [
          r.at,
          r.data.drawing.file_name + " v" + r.version,
          label(r.event.split(" · ")[0]!, t),
        ]),
        ...rows.map((r) => [r.modified, "BOQ · " + r.number, r[lang] || r.ar]),
      ],
    );
  add(
    t("بيانات اللوحات", "Sheet register"),
    [
      t("الملف", "File"),
      t("الصفحة", "Page"),
      sheet,
      t("الطابق", "Floor"),
      t("الإصدار", "Revision"),
      t("وحدة الأبعاد المكتوبة", "Written dimension unit"),
      t("حالة القراءة", "Reading status"),
      t("العناصر", "Elements"),
    ],
    docs.flatMap((a) =>
      pageDetails(a, t).map((s) => [
        a.drawing.file_name,
        s.page,
        s.number,
        s.floor,
        s.revision,
        s.unit,
        s.message,
        audit
          ? s.elements.map((e) => e.tag_or_name ?? e.element_type).join(" · ")
          : s.elements.length,
      ]),
    ),
  );
  add(
    t("مواد حصر المخططات", "Drawing takeoff materials"),
    [sheet, tag, t("المادة", "Material"), spec, unit, net, supply],
    elements.flatMap(({ a, e, name, issues }): Cell[][] => {
      if (issues.length || e.review_status !== "approved") return [];
      try {
        return (
          takeoff(instanceKey(a.drawing.id, e.element_id))?.materials ?? []
        ).map((m) => [
          name,
          e.tag_or_name,
          m.name,
          [m.grade, m.variant, m.specification].filter(Boolean).join(" · "),
          units[m.unit].symbol[lang],
          num(m.netQuantity),
          m.supplyQuantity ? num(m.supplyQuantity) : null,
        ]);
      } catch {
        return [];
      }
    }),
  );
  add(
    t("التوقيعات", "Signatures"),
    [
      t("المسؤولية", "Role"),
      t("الاسم والتوقيع والتاريخ", "Name, signature and date"),
    ],
    [
      [t("إعداد", "Prepared by"), null],
      [t("مراجعة", "Checked by"), null],
    ],
  );
  return sections;
}
