import { useState, useSyncExternalStore } from "react";
import { units, referenceStates, type UnitId } from "@bunyan/units";
import { routes } from "../routes.ts";
import { construction, earthEntries } from "./adapters.ts";
import { useSheet, type T } from "../clearing/state.ts";
import { Accepted } from "./Accepted.tsx";
import {
  D,
  boq,
  materialTotals,
  type NewEntry,
  type BOQEntry,
} from "./store.ts";
import { csv, download, workbook, type Sheet } from "./export.ts";
import "./style.css";
const numeric = (s: string | null) => (s === null ? null : Number(s));
export default function Boq({
  t,
  constructionRows,
}: {
  t: T;
  constructionRows: Parameters<typeof construction>[0][];
}) {
  useSyncExternalStore(boq.subscribe, boq.revision);
  const lang = t("ar", "en") as "ar" | "en",
    ar = lang === "ar";
  const [manualUnit, setManualUnit] = useState<UnitId | "">("");
  const [search, find] = useState(""),
    [used, toggle] = useState(false),
    [sort, order] = useState(""),
    [filter, select] = useState(""),
    [fold, collapse] = useState<string[]>([]),
    [error, warn] = useState("");
  const earthState = useSheet();
  const groups = boq.getCategoryTotals(),
    all = groups.flatMap((g) => g.items),
    total = boq.getProjectTotal(),
    meta = boq.settings;
  const symbol = (u: UnitId) => units[u].symbol[lang];
  const desc = (x: BOQEntry) => x[lang] || x.ar;
  const status = (x: BOQEntry) => (ar ? referenceStates[x.status] : x.status);
  const money = (n: string | null) =>
    n === null ? t("غير مسعّر", "Unpriced") : n;
  const heads = [
    "#",
    t("وصف الفقرة والمواصفة", "Description & specification"),
    t("الوحدة", "Unit"),
    t("الصافي", "Net"),
    t("الهدر %", "Waste %"),
    t("التجهيز", "Supply"),
    t("الدفع", "Payable"),
    t("سعر الوحدة IQD", "Rate IQD"),
    t("المبلغ IQD", "Amount IQD"),
  ];
  const mats = boq.getMaterialTotals(),
    matHeads = [
      t("المادة", "Material"),
      t("الصنف والمواصفة", "Grade & specification"),
      heads[2]!,
      heads[3]!,
      heads[5]!,
    ];
  const adjustments = [
    ["discount", t("خصم", "Discount")],
    ["tax", t("ضريبة", "Tax")],
    ["reserve", t("احتياطي", "Reserve")],
    ["lump", t("مبلغ مقطوع", "Lump sum")],
  ] as const;
  const sumLabel = t("مجموع المسعّر", "Priced subtotal");
  const financial = [
    [sumLabel, total.subtotal.toFixed()],
    ...adjustments.map(([k, label]) => [label, meta[k]]),
    [t("الإجمالي", "Total"), total.total.toFixed()],
  ];
  function exportFile(excel: boolean) {
    const sheets: Sheet[] = [
      {
        name: t("جدول الكميات", "BOQ"),
        rows: [
          heads,
          ...all.map((x) => [
            x.number,
            desc(x) + " " + x.specification,
            symbol(x.unit),
            +x.net,
            +x.waste,
            +x.supply,
            +x.payment,
            numeric(x.price),
            numeric(x.amount),
          ]),
          ...financial.map(([label, v]) => [
            "",
            label!,
            "",
            "",
            "",
            "",
            "",
            "",
            Number(v),
          ]),
        ],
      },
      {
        name: t("خلاصة الأبواب", "Divisions"),
        rows: [
          ["#", t("الباب", "Division"), "IQD", money(null)],
          ...groups.map((g) => [
            g.category.code,
            g.category.name[lang],
            g.total.toNumber(),
            g.unpriced,
          ]),
        ],
      },
      {
        name: t("حصر المواد الأولية", "Materials"),
        rows: [
          matHeads,
          ...mats.map((m) => [
            m.name,
            m.spec,
            symbol(m.unit),
            m.net.toNumber(),
            m.supply.toNumber(),
          ]),
        ],
      },
      {
        name: t("تفاصيل الحسابات", "Calculations"),
        rows: [
          [
            "#",
            t("المصدر", "Source"),
            "Gross",
            "Deductions",
            "Actual",
            "Formula",
            "Inputs",
            "Snapshot",
          ],
          ...all.flatMap((x) =>
            Array.from(
              {
                length: Math.max(
                  1,
                  Math.ceil(
                    Math.max(x.inputs.length, x.snapshot.length) / 30000,
                  ),
                ),
              },
              (_, i) => [
                x.number,
                x.calculatorId + " " + x.recordId,
                +x.gross,
                +x.deductions,
                numeric(x.actual),
                x.formula,
                x.inputs.slice(i * 30000, i * 30000 + 30000),
                x.snapshot.slice(i * 30000, i * 30000 + 30000),
              ],
            ),
          ),
        ],
      },
      {
        name: t("المراجع والمواصفات", "References"),
        rows: [
          [
            "#",
            t("المرجع", "Reference"),
            "Status",
            "Spec",
            "Method",
            "Reason",
            "Evidence",
          ],
          ...all.map((x) => [
            x.number,
            x.reference,
            status(x),
            x.specification,
            x.method,
            x.reason,
            x.evidence,
          ]),
        ],
      },
    ];
    if (excel) download("xlsx", workbook(sheets, ar));
    else download("csv", csv(sheets[0]!.rows));
  }
  function run(fn: () => void) {
    try {
      fn();
      warn("");
    } catch {
      warn(
        t(
          "تحقق من القيم والخصومات والسند التعاقدي",
          "Check values, deductions and contract evidence",
        ),
      );
    }
  }
  function decimal(v: string) {
    const value = v
      .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
      .replace("٫", ".");
    if (!/^\d+(?:\.\d+)?$/.test(value) || value.length > 256) throw Error();
    return value;
  }
  function paste(e: React.ClipboardEvent<HTMLTableElement>) {
    const raw = e.clipboardData.getData("text/plain").trimEnd();
    if (!/[\t\n]/.test(raw) || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    const td = e.target.closest("td"),
      tr = td?.closest("tr");
    if (!td || !tr) return;
    const trs = Array.from(
      tr.parentElement!.querySelectorAll<HTMLTableRowElement>(
        ":scope > tr[data-id]",
      ),
    );
    run(() => {
      const batch = new Map<string, Partial<NewEntry>>();
      raw.split(/\r?\n/).forEach((line, i) => {
        const x = all.find(
          (x) => x.id === trs[trs.indexOf(tr) + i]?.dataset.id,
        );
        if (!x) throw Error();
        const patch: Partial<NewEntry> = {};
        line.split("\t").forEach((v, j) => {
          const col = td.cellIndex + j;
          if (col === 1) patch[lang] = v;
          else if (col === 3)
            patch.gross = new D(decimal(v)).plus(x.deductions).toFixed();
          else if (col === 4) patch.waste = decimal(v);
          else if (col === 7) patch.price = v ? decimal(v) : null;
          else if (col === 6 && v && v !== x.payment) {
            patch.payable = decimal(v);
            patch.reason = prompt(t("سبب تعديل الدفع", "Reason")) ?? "";
            patch.evidence = prompt(t("المصدر", "Evidence")) ?? "";
          } else if (![2, 5, 6, 8].includes(col)) throw Error();
        });
        batch.set(x.id, patch);
      });
      boq.updateMany(batch);
    });
  }
  function field(label: string, v: string, save: (s: string) => void) {
    return (
      <>
        <input
          key={label + v}
          aria-label={label}
          placeholder={label}
          defaultValue={v}
          onBlur={(e) => {
            const s = e.currentTarget.value.trim();
            if (s !== v) {
              run(() => save(s));
              e.currentTarget.value = v;
            }
          }}
        />
        <span className="paper">{v}</span>
      </>
    );
  }
  function cell(
    x: BOQEntry,
    k:
      | "net"
      | "payment"
      | "price"
      | "waste"
      | "ar"
      | "en"
      | "specification"
      | "gross"
      | "deductions"
      | "method"
      | "reference",
    label: string,
  ) {
    return field(label, x[k] ?? "", (v) => {
      if (k === "payment") {
        const reason = prompt(t("سبب تعديل الدفع", "Payment reason"), x.reason),
          evidence = prompt(t("مصدر التعديل", "Evidence"), x.evidence);
        if (!reason || !evidence) return;
        boq.updateBOQItem(x.id, {
          payable: decimal(v),
          source: "override",
          reason,
          evidence,
        });
        return;
      }
      if (k === "net") {
        boq.updateBOQItem(x.id, {
          gross: new D(decimal(v)).plus(x.deductions).toFixed(),
        });
        return;
      }
      boq.updateBOQItem(x.id, {
        [k]:
          k === "price" && !v
            ? null
            : ["price", "gross", "waste", "deductions"].includes(k)
              ? decimal(v)
              : v,
      });
    });
  }
  function materialTable(data: typeof mats) {
    return (
      <div className="bscroll">
        <table>
          <thead>
            <tr>
              {matHeads.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((m, i) => (
              <tr key={i}>
                <td>{m.name}</td>
                <td>{m.spec}</td>
                <td>{symbol(m.unit)}</td>
                <td>{m.net.toFixed()}</td>
                <td>{m.supply.toFixed()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="master">
      <h2>{t("جدول الكميات", "Bill of quantities")} · IQD</h2>
      <div className="btools">
        {(
          [
            ["project", t("المشروع", "Project")],
            ["client", t("الجهة", "Client")],
            ["date", t("التاريخ", "Date")],
            ["report", t("رقم التقرير", "Report No.")],
            ["contract", t("سند التسويات", "Adjustment clause")],
            ...adjustments,
          ] as const
        ).map(([k, l]) => (
          <label key={k}>
            {l}
            {field(l, meta[k], (v) => boq.configure({ [k]: v }))}
          </label>
        ))}
      </div>
      <div className="card btools">
        {financial.map(([l, v]) => (
          <strong key={l}>
            {l} · {v}
          </strong>
        ))}
        <span>
          {t("مسعّر", "Priced")} {total.priced} · {money(null)} {total.unpriced}
        </span>
      </div>
      {boq.warning && (
        <p role="alert">
          {boq.warning === "save"
            ? t("تعذر الحفظ المحلي", "Local save failed")
            : t("تعذرت استعادة البيانات", "Recovery failed")}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="btools screen">
        <input
          placeholder={t("بحث", "Search")}
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        <select value={filter} onChange={(e) => select(e.target.value)}>
          <option value="">{t("كل الأبواب", "All divisions")}</option>
          {groups.map(({ category: c }) => (
            <option key={c.id} value={c.id}>
              {c.code} {c.name[lang]}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => order(e.target.value)}>
          <option value="">#</option>
          <option value="name">{heads[1]}</option>
          <option value="amount">{heads[8]} ↓</option>
        </select>
        <button aria-pressed={used} onClick={() => toggle(!used)}>
          {used ? "✓ " : ""}
          {t("المستخدمة فقط", "Used only")}
        </button>
        <select
          aria-label={t("وحدة البند اليدوي", "Manual item unit")}
          value={manualUnit}
          onChange={(e) => setManualUnit(e.target.value as UnitId)}
        >
          <option value="">{t("وحدة البند اليدوي", "Manual item unit")}</option>
          {Object.entries(units).map(([id, u]) => (
            <option key={id} value={id}>
              {u.symbol[lang]} · {id}
            </option>
          ))}
        </select>
        <button
          onClick={() =>
            run(() => {
              const missing = [
                ...constructionRows.map(construction),
                ...earthEntries(null, earthState, routes),
              ].filter(
                (r) =>
                  !all.some(
                    (x) =>
                      x.calculatorId === r.calculatorId &&
                      x.recordId === r.recordId,
                  ),
              );
              if (missing.length) boq.addBOQItem(missing);
            })
          }
        >
          {t("ترحيل سجلات الجلسة غير المدرجة", "Import missing session rows")}
        </button>
        <button onClick={() => boq.undo()}>↶ {t("تراجع", "Undo")}</button>
        <button onClick={() => exportFile(true)}>XLSX</button>
        <button onClick={() => exportFile(false)}>CSV</button>
        <button onClick={() => window.print()}>
          {t("طباعة", "Print")} / PDF
        </button>
      </div>
      <small className="screen">
        {t(
          "تعديل الكميات أو الهدر يستلزم إعادة ترحيل المواد من الحاسبة. التسويات مبالغ بالدينار.",
          "Quantity or waste changes require a fresh material transfer. Adjustments are IQD amounts.",
        )}
      </small>
      <div className="bscroll">
        <table
          onPaste={paste}
          onKeyDown={(e) => {
            if (!(e.target instanceof HTMLInputElement)) return;
            const a = Array.from(
                e.currentTarget.querySelectorAll("input"),
              ).filter((x) => x.offsetWidth),
              idx = a.indexOf(e.target);
            if (e.key === "Enter") e.target.blur();
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              const row = e.target.closest("tr")!,
                i = Array.from(row.querySelectorAll("input")).indexOf(e.target),
                next =
                  e.key === "ArrowUp"
                    ? row.previousElementSibling
                    : row.nextElementSibling;
              next?.querySelectorAll("input")[i]?.focus();
              e.preventDefault();
            }
            if (e.ctrlKey && e.key.startsWith("Arrow"))
              a[idx + (e.key === "ArrowLeft" ? -1 : 1)]?.focus();
          }}
        >
          <thead>
            <tr>
              {heads.map((h) => (
                <th key={h}>{h}</th>
              ))}
              <th className="screen">{t("إجراءات", "Actions")}</th>
            </tr>
          </thead>
          {groups.map(({ category: c, items, total: sum, unpriced }) => {
            const list = items.filter((x) =>
              [x.number, x.ar, x.en, x.specification, x.recordId]
                .join(" ")
                .toLowerCase()
                .includes(search.toLowerCase()),
            );
            if (
              (filter && filter !== c.id) ||
              (used && !items.length) ||
              (search && !list.length)
            )
              return null;
            if (sort)
              list.sort((a, b) =>
                sort === "name"
                  ? desc(a).localeCompare(desc(b))
                  : new D(b.amount ?? -1).cmp(a.amount ?? -1),
              );
            const closed = fold.includes(c.id);
            return (
              <tbody key={c.id}>
                <tr className="band">
                  <th colSpan={9}>
                    <button
                      aria-expanded={!closed}
                      onClick={() =>
                        collapse(
                          closed
                            ? fold.filter((x) => x !== c.id)
                            : [...fold, c.id],
                        )
                      }
                    >
                      {closed ? "+" : "−"} {c.code} · {c.name[lang]} (
                      {items.length})
                    </button>{" "}
                    {sum.toFixed()} IQD · {unpriced} {money(null)}
                  </th>
                  <td className="screen">
                    <button
                      onClick={() => {
                        if (!manualUnit) {
                          warn(
                            t(
                              "اختر وحدة البند اليدوي أولاً",
                              "Choose a manual item unit first",
                            ),
                          );
                          return;
                        }
                        warn("");
                        boq.addBOQItem({
                          categoryId: c.id,
                          ar: "بند يدوي",
                          en: "Manual item",
                          unit: manualUnit,
                          gross: "0",
                        });
                        collapse(fold.filter((x) => x !== c.id));
                        find("");
                      }}
                    >
                      ＋ {t("إضافة", "Add")}
                    </button>
                  </td>
                </tr>
                {!closed &&
                  list.map((x) => (
                    <tr data-id={x.id} key={x.id}>
                      <td>
                        <bdi>{x.number}</bdi>
                      </td>
                      <td>
                        {cell(x, lang, heads[1]!)}
                        {cell(
                          x,
                          "specification",
                          t("المواصفة", "Specification"),
                        )}
                        <details>
                          <summary>
                            {t("التفاصيل", "Details")} · {status(x)}
                          </summary>
                          {cell(
                            x,
                            ar ? "en" : "ar",
                            ar ? "English" : "العربية",
                          )}
                          {t("الإجمالي", "Gross")}
                          {cell(x, "gross", "Gross")}
                          {t("الخصم", "Deduction")}
                          {cell(x, "deductions", "Deductions")}
                          {cell(x, "method", t("طريقة القياس", "Method"))}
                          {cell(x, "reference", t("المرجع", "Reference"))}
                          <p>
                            {t("معرف السجل", "Record")} · {x.id} ·{" "}
                            {x.libraryItemId} v{x.version}
                          </p>
                          <p>
                            {x.source} · {x.calculatorId} · {x.recordId} ·{" "}
                            {x.actual} · {x.reason} · {x.evidence}
                          </p>
                          <p>{x.formula}</p>
                          {x.calculatorId && !x.materials.length && (
                            <small>
                              {t(
                                "راجع سجل الحاسبة لتفاصيل المواد",
                                "Check source calculation for material details",
                              )}
                            </small>
                          )}
                          {x.materials.length
                            ? materialTable(materialTotals([x]))
                            : t(
                                "تفاصيل المواد غير متاحة",
                                "Materials unavailable",
                              )}
                          <details>
                            <summary>{t("المدخلات", "Inputs")}</summary>
                            <pre>{x.inputs}</pre>
                          </details>
                          <details>
                            <summary>{t("نتيجة الحاسبة", "Snapshot")}</summary>
                            <pre>{x.snapshot}</pre>
                          </details>
                        </details>
                      </td>
                      <td>
                        {x.calculatorId ? (
                          symbol(x.unit)
                        ) : (
                          <>
                            <select
                              value={x.unit}
                              onChange={(e) =>
                                run(() =>
                                  boq.updateBOQItem(x.id, {
                                    unit: e.target.value as UnitId,
                                  }),
                                )
                              }
                            >
                              {Object.entries(units).map(([id, u]) => (
                                <option key={id} value={id}>
                                  {u.symbol[lang]}
                                </option>
                              ))}
                            </select>
                            <span className="paper">{symbol(x.unit)}</span>
                          </>
                        )}
                      </td>
                      <td>{cell(x, "net", heads[3]!)}</td>
                      <td>{cell(x, "waste", heads[4]!)}</td>
                      <td>{x.supply}</td>
                      <td>{cell(x, "payment", heads[6]!)}</td>
                      <td>{cell(x, "price", heads[7]!)}</td>
                      <td>{money(x.amount)}</td>
                      <td className="screen">
                        <button onClick={() => boq.move(x.id, -1)}>↑</button>
                        <button onClick={() => boq.move(x.id, 1)}>↓</button>
                        <button onClick={() => boq.duplicateBOQItem(x.id)}>
                          {t("تكرار", "Copy")}
                        </button>
                        <button onClick={() => boq.removeBOQItem(x.id)}>
                          {t("حذف", "Delete")}
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            );
          })}
        </table>
      </div>
      <h3>{t("حصر المواد", "Material takeoff")}</h3>
      {materialTable(mats)}
      <p>
        {t("دون تفاصيل مواد", "Missing materials")} ·{" "}
        {all
          .filter((x) => !x.materials.length)
          .map((x) => x.number)
          .join(", ") || "—"}
      </p>
      {groups
        .filter((g) => g.items.length)
        .map((g) => (
          <details className="screen" key={g.category.id}>
            <summary>
              {g.category.name[lang]} · {g.total.toFixed()} IQD
            </summary>
            {materialTable(materialTotals(g.items))}
          </details>
        ))}
      <details className="screen">
        <summary>{t("سجل التعديلات", "Audit log")}</summary>
        {boq.log.map((l, i) => (
          <p key={i}>
            {l.at} {l.event}
          </p>
        ))}
      </details>
      <details className="screen" open>
        <summary>
          {t("سجلات الأعمال الترابية للجلسة", "Session earthwork records")}
        </summary>
        <Accepted t={t} />
      </details>
      <p className="paper">
        {t("إعداد", "Prepared by")} __________　 {t("مراجعة", "Reviewed by")}{" "}
        __________
      </p>
    </div>
  );
}
