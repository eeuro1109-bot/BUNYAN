import { useRef, useState, useSyncExternalStore } from "react";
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
// Excel retains at most 15 significant digits. Preserve longer decimals as text.
function numeric(s: string | null) {
  if (s === null) return null;
  const n = Number(s);
  return /^-?\d+(?:\.\d+)?$/.test(s) &&
    Number.isFinite(n) &&
    new D(n).eq(s) &&
    new D(s).sd() <= 15
    ? n
    : s;
}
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
  const [printMode, setPrintMode] = useState("boq");
  const [engineering, showEngineering] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [chapter, setChapter] = useState("");
  const [manualUnit, setManualUnit] = useState<UnitId | "">("");
  const [search, find] = useState(""),
    [used, toggle] = useState(true),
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
    n === null
      ? t("غير مسعّر", "Unpriced")
      : n.replace(/\B(?=(\d{3})+(?!\d))/g, (m, i) =>
          n.slice(0, i).includes(".") ? m : ",",
        );
  const heads = [
    t("رقم الفقرة", "Item No."),
    t("وصف الفقرة والمواصفات الفنية", "Description & specification"),
    t("الوحدة", "Unit"),
    t("الصافي", "Net"),
    t("الهدر %", "Waste %"),
    t("التجهيز", "Supply"),
    t("الكمية التعاقدية", "Payable qty."),
    t("سعر الوحدة (د.ع)", "Rate IQD"),
    t("المبلغ الكلي (د.ع)", "Amount IQD"),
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
  const charges = adjustments.filter(([k]) => new D(meta[k]).gt(0));
  const totalLabel = total.unpriced
    ? t("مجموع الفقرات المسعّرة", "Priced items total")
    : t("المجموع الكلي", "Grand total");
  const finalAmount =
    total.priced || charges.length ? total.total.toFixed() : null;
  const financial: [string, string | null][] = [];
  if (charges.length)
    financial.push(
      [sumLabel, total.priced ? total.subtotal.toFixed() : null],
      ...charges.map(([k, label]): [string, string] => [
        label,
        (k === "discount" ? "-" : "") + meta[k],
      ]),
    );
  financial.push([
    charges.length ? t("المجموع بعد التسويات", "Adjusted total") : totalLabel,
    finalAmount,
  ]);
  function currency(v: string | null) {
    return v === null ? money(null) : money(v) + t(" د.ع", " IQD");
  }
  function subtotal(list: BOQEntry[]) {
    const priced = list.filter((x) => x.amount !== null);
    return priced.length
      ? priced.reduce((s, x) => s.plus(x.amount!), new D(0)).toFixed()
      : null;
  }
  const columns = engineering
    ? [0, 1, 2, 3, 4, 5, 6, 7, 8]
    : [0, 1, 2, 6, 7, 8];
  const mainHeads = [0, 1, 2, 6, 7, 8].map((i) => heads[i]!);
  const active = groups.filter((g) => g.items.length);
  const caption = (g: (typeof groups)[number]) =>
    g.category.code + " · " + g.category.name[lang];
  const summaryLabel = (n: number) =>
    n
      ? t("مجموع المسعّر فقط", "Priced items only") +
        " · " +
        n +
        " " +
        money(null)
      : t("مجموع الباب", "Division total");
  const reportRows = active.flatMap((g) => [
    [g.category.code, g.category.name[lang], "", "", "", ""],
    ...g.items.map((x) => [
      x.number,
      [desc(x), x.specification].filter(Boolean).join(" — "),
      symbol(x.unit),
      x.payment || t("بانتظار اعتماد الدفع", "Payment pending"),
      x.price ?? money(null),
      x.amount ?? money(null),
    ]),
    [
      "",
      summaryLabel(g.unpriced),
      "",
      "",
      "",
      subtotal(g.items) ?? money(null),
    ],
  ]);
  const takeoffTitle = t("جدول حصر الكميات", "Quantity takeoff");
  const materialsTitle = t("حصر المواد الأولية", "Material takeoff");
  const takeoffHeads = [
    heads[0]!,
    heads[1]!,
    heads[2]!,
    t("الإجمالي", "Gross"),
    t("الاستقطاعات", "Deductions"),
    heads[3]!,
    heads[4]!,
    heads[5]!,
    heads[6]!,
    t("المنفذ", "Actual"),
  ];
  const takeoffRows = active.flatMap((g) => [
    [
      g.category.code,
      g.category.name[lang],
      ...Array<string>(takeoffHeads.length - 2).fill(""),
    ],
    ...g.items.map((x) => [
      x.number,
      [desc(x), x.specification].filter(Boolean).join(" — "),
      symbol(x.unit),
      x.gross,
      x.deductions,
      x.net,
      x.waste,
      x.supply,
      x.payment || t("بانتظار اعتماد الدفع", "Payment pending"),
      x.actual ?? "—",
    ]),
  ]);
  const materialRows = mats.map((m) => [
    m.name,
    m.spec,
    symbol(m.unit),
    m.net.toFixed(),
    m.supply.toFixed(),
  ]);
  const missing = all
    .filter((x) => !x.materials.length)
    .map((x) => x.number)
    .join(", ");
  const reportInfo = (
    <p>
      {t("المشروع", "Project")} {meta.project || "—"}　{t("الجهة", "Client")}{" "}
      {meta.client || "—"}　{t("التقرير", "Report")} {meta.report || "—"}　
      {meta.date}
    </p>
  );
  function printTable(
    title: string,
    labels: string[],
    rows: string[][],
    materials = false,
  ) {
    return (
      <section className="printReport appendix">
        <h2>{title}</h2>
        {reportInfo}
        <table>
          <thead>
            <tr>
              {labels.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className={row[2] ? "" : "subtotal"}>
                {row.map((v, j) => (
                  <td key={j}>{j >= 3 ? <bdi>{money(v)}</bdi> : v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p>{t("لا توجد بيانات", "No data")}</p>}
        {materials && missing && (
          <p>
            {t("فقرات دون تفاصيل مواد", "Items without material details")} ·{" "}
            {missing}
          </p>
        )}
      </section>
    );
  }
  function openAdd(category: string) {
    dialog.current?.querySelector("form")?.reset();
    setChapter(category);
    setManualUnit("");
    dialog.current?.showModal();
  }
  function exportFile(excel: boolean) {
    const sheets: Sheet[] = [
      {
        name: t("جدول الكميات", "BOQ"),
        rows: [
          mainHeads,
          ...reportRows.map((row) =>
            row.map((v, i) => (excel && i >= 3 ? numeric(v) : v)),
          ),
          ...financial.map(([label, v]) => [
            "",
            label!,
            "",
            "",
            "",
            numeric(v) ?? money(null),
          ]),
        ],
      },
      {
        name: t("خلاصة الأبواب", "Divisions"),
        rows: [
          ["#", t("الباب", "Division"), "IQD", money(null)],
          ...active.map((g) => [
            g.category.code,
            g.category.name[lang],
            numeric(subtotal(g.items)) ?? money(null),
            g.unpriced,
          ]),
        ],
      },
      {
        name: t("حصر المواد الأولية", "Materials"),
        rows: [
          matHeads,
          ...materialRows.map((row) =>
            row.map((v, i) => (i >= 3 ? numeric(v) : v)),
          ),
        ],
      },
      {
        name: t("تفاصيل الحسابات", "Calculations"),
        rows: [
          [
            "#",
            t("المصدر", "Source"),
            heads[3]!,
            heads[4]!,
            heads[5]!,
            t("الإجمالي", "Gross"),
            t("الاستقطاعات", "Deductions"),
            t("المنفذ", "Actual"),
            t("المعادلة", "Formula"),
            t("المدخلات", "Inputs"),
            t("نسخة النتائج", "Snapshot"),
          ],
          ...all.map((x) => [
            x.number,
            x.calculatorId + " " + x.recordId,
            numeric(x.net),
            numeric(x.waste),
            numeric(x.supply),
            numeric(x.gross),
            numeric(x.deductions),
            numeric(x.actual),
            x.formula,
            x.inputs,
            x.snapshot,
          ]),
        ],
      },
      {
        name: t("المراجع والمواصفات", "References"),
        rows: [
          [
            "#",
            t("المرجع", "Reference"),
            t("حالة التحقق", "Status"),
            t("المواصفة", "Spec"),
            t("طريقة القياس", "Method"),
            t("سبب التعديل", "Reason"),
            t("السند", "Evidence"),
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
      {
        name: takeoffTitle,
        rows: [
          takeoffHeads,
          ...takeoffRows.map((row) =>
            row.map((v, i) => (i >= 3 ? numeric(v) : v)),
          ),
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
          const col = columns[td.cellIndex + j];
          if (col === undefined) throw Error();
          if (
            col === 6 &&
            !engineering &&
            !x.calculatorId &&
            x.payable === null
          ) {
            patch.gross = new D(decimal(v)).plus(x.deductions).toFixed();
            return;
          }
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
          placeholder={
            label === heads[6] && !v
              ? t("بانتظار اعتماد الدفع", "Payment pending")
              : label === heads[7]
                ? money(null)
                : label
          }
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
    if (k === "ar" || k === "en" || k === "specification")
      return (
        <textarea
          aria-label={label}
          placeholder={label}
          key={k + x[k]}
          rows={k === "specification" ? 1 : 2}
          defaultValue={k === lang ? desc(x) : x[k]}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v !== (k === lang ? desc(x) : x[k])) {
              e.target.value = x[k];
              run(() => boq.updateBOQItem(x.id, { [k]: v }));
            }
          }}
        />
      );
    return field(label, x[k] ?? "", (v) => {
      if (k === "payment") {
        const reason = prompt(
            t("سبب تعديل الدفع", "Payment reason"),
            x.payment ? x.reason : "",
          ),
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
    <div className="master" data-print={printMode}>
      <header className="btools btitle screen">
        <h2>{t("جدول الكميات", "Bill of quantities")}</h2>{" "}
        <button onClick={() => exportFile(true)}>XLSX</button>
        <button onClick={() => exportFile(false)}>CSV</button>
        <select
          aria-label={t("محتوى الطباعة", "Print content")}
          value={printMode}
          onChange={(e) => setPrintMode(e.target.value)}
        >
          <option value="boq">{t("جدول الكميات المسعّر", "Priced BOQ")}</option>
          <option value="takeoff">{takeoffTitle}</option>
          <option value="materials">{materialsTitle}</option>
          <option value="all">
            {t("طباعة جميع الجداول", "All schedules")}
          </option>
        </select>
        <button onClick={() => window.print()}>
          {t("طباعة", "Print")} / PDF
        </button>
        <button data-variant="primary" onClick={() => openAdd(filter)}>
          {t("＋ إضافة فقرة", "＋ Add item")}
        </button>
      </header>
      <dialog ref={dialog}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!manualUnit || !chapter) return;
            const form = new FormData(e.currentTarget);
            const description = String(form.get("description")).trim();
            if (!description) return;
            run(() => {
              boq.addBOQItem({
                categoryId: chapter,
                ar: description,
                en: ar ? "" : description,
                unit: manualUnit,
                gross: decimal(String(form.get("quantity"))),
              });
              find("");
              if (filter) select(chapter);
              collapse(fold.filter((x) => x !== chapter));
              dialog.current?.close();
              e.currentTarget.reset();
            });
          }}
        >
          <h3>{t("إضافة فقرة", "Add item")}</h3>
          <label>
            {t("الباب", "Division")}
            <select
              required
              value={chapter}
              onChange={(e) => setChapter(e.target.value)}
            >
              <option value="">—</option>
              {groups.map((g) => (
                <option value={g.category.id} key={g.category.id}>
                  {caption(g)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {heads[1]}
            <textarea name="description" required />
          </label>
          <label>
            {heads[2]}{" "}
            <select
              required
              aria-label={t("وحدة البند اليدوي", "Manual item unit")}
              value={manualUnit}
              onChange={(e) => setManualUnit(e.target.value as UnitId)}
            >
              <option value="">
                {t("وحدة البند اليدوي", "Manual item unit")}
              </option>
              {Object.entries(units)
                .sort(
                  ([, a], [, b]) =>
                    Number(b.kind === "contractual") -
                    Number(a.kind === "contractual"),
                )
                .map(([id, u]) => (
                  <option key={id} value={id}>
                    {u.symbol[lang]} · {u.name[lang]}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {heads[6]}
            <input name="quantity" required type="number" min="0" step="any" />
          </label>
          <div className="btools">
            <button data-variant="primary">{t("إضافة", "Add")}</button>
            <button type="button" onClick={() => dialog.current?.close()}>
              {t("إلغاء", "Cancel")}
            </button>
          </div>
        </form>
      </dialog>
      <details className="card screen setup">
        <summary>
          {t(
            "بيانات المشروع والتسويات التعاقدية",
            "Project information and contractual adjustments",
          )}{" "}
          · {meta.project || "—"}
        </summary>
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
        <small>
          {t(
            "أدخل مبالغ التسويات بالدينار العراقي وفق سند العقد.",
            "Enter adjustments as IQD amounts per contract.",
          )}
        </small>
      </details>
      <div className="btools summaryLine screen">
        <strong>{meta.project || t("خلاصة المشروع", "Project summary")}</strong>
        <span>
          {total.priced} {t("مسعّرة", "priced")} · {total.unpriced} {money(null)}
        </span>
        <b>
          {financial.at(-1)![0]}　<bdi>{currency(finalAmount)}</bdi>
        </b>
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
        <button
          aria-pressed={engineering}
          onClick={() => showEngineering(!engineering)}
        >
          {t("تفاصيل الحصر", "Takeoff columns")}
        </button>
        <input
          placeholder={t("بحث", "Search")}
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        <select
          value={filter}
          onChange={(e) => {
            select(e.target.value);
            if (e.target.value) toggle(false);
          }}
        >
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
        <button
          aria-pressed={used}
          onClick={() => {
            toggle(!used);
            select("");
          }}
        >
          {used ? "✓ " : ""}
          {t("المستخدمة فقط", "Used only")}
        </button>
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
      </div>
      {engineering && (
        <small className="screen">
          {t(
            "تعديل الكميات أو الهدر يستلزم إعادة ترحيل المواد من الحاسبة. التسويات مبالغ بالدينار.",
            "Quantity or waste changes require a fresh material transfer. Adjustments are IQD amounts.",
          )}
        </small>
      )}
      {used && !filter && !all.length && (
        <div className="emptyBoq screen">
          {t(
            "أضف فقرة أو رحّل الكميات من الحاسبات لبدء الجدول.",
            "Add an item or transfer a calculator result to start.",
          )}
        </div>
      )}
      <div className="bscroll screen ledger" data-wide={engineering}>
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
              {columns.map((i) => (
                <th key={i}>{heads[i]}</th>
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
              (used && !filter && !items.length) ||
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
                  <th colSpan={columns.length}>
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
                    {closed && <bdi>{currency(subtotal(items))}</bdi>}
                  </th>
                  <td className="screen">
                    <button onClick={() => openAdd(c.id)}>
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
                      {engineering && (
                        <>
                          <td>{cell(x, "net", heads[3]!)}</td>
                          <td>{cell(x, "waste", heads[4]!)}</td>
                          <td>{x.supply}</td>
                        </>
                      )}
                      <td>
                        {cell(
                          x,
                          !engineering && !x.calculatorId && x.payable === null
                            ? "net"
                            : "payment",
                          heads[6]!,
                        )}
                      </td>
                      <td>{cell(x, "price", heads[7]!)}</td>
                      <td className="amount">
                        <bdi>{money(x.amount)}</bdi>
                      </td>
                      <td className="screen operations">
                        <button
                          aria-label={t("نقل لأعلى", "Move up")}
                          onClick={() => boq.move(x.id, -1)}
                        >
                          ↑
                        </button>
                        <button
                          aria-label={t("نقل لأسفل", "Move down")}
                          onClick={() => boq.move(x.id, 1)}
                        >
                          ↓
                        </button>
                        <button
                          disabled={x.calculatorId === "drawing"}
                          onClick={() => boq.duplicateBOQItem(x.id)}
                        >
                          {t("تكرار", "Copy")}
                        </button>
                        <button onClick={() => boq.removeBOQItem(x.id)}>
                          {t("حذف", "Delete")}
                        </button>
                      </td>
                    </tr>
                  ))}
                {!closed && list.length > 0 && (
                  <tr className="subtotal">
                    <th colSpan={columns.length - 1}>
                      {summaryLabel(
                        list.filter((x) => x.amount === null).length,
                      )}{" "}
                      {search && t("· نتائج البحث", "· filtered")}
                    </th>
                    <td className="amount">
                      <bdi>{money(subtotal(list))}</bdi>
                    </td>
                    <td />
                  </tr>
                )}
              </tbody>
            );
          })}
        </table>
      </div>
      <div className="printReport priced">
        <h2>{t("جدول الكميات", "Bill of quantities")} · IQD</h2>
        {reportInfo}
        <table>
          <thead>
            <tr>
              {mainHeads.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {reportRows.map((r, i) => (
              <tr key={i} className={r[2] ? "" : "subtotal"}>
                {r.map((v, j) => (
                  <td key={j}>{j >= 3 ? money(v) : v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="settlement">
        {charges.length > 0 && (
          <small>
            {t("سند التسويات", "Adjustment clause")} · {meta.contract}
          </small>
        )}
        {financial.map(([l, v]) => (
          <div key={l}>
            <span>{l}</span>
            <bdi>{currency(v)}</bdi>
          </div>
        ))}
      </div>
      {(printMode === "takeoff" || printMode === "all") &&
        printTable(takeoffTitle, takeoffHeads, takeoffRows)}
      {(printMode === "materials" || printMode === "all") &&
        printTable(materialsTitle, matHeads, materialRows, true)}
      <details className="screen card">
        <summary>
          {t("حصر المواد", "Material takeoff")} ({mats.length})
        </summary>
        {materialTable(mats)}
        <p>
          {t("دون تفاصيل مواد", "Missing materials")} · {missing || "—"}
        </p>
        {groups
          .filter((g) => g.items.length)
          .map((g) => (
            <details className="screen" key={g.category.id}>
              <summary>
                {g.category.name[lang]} · {currency(subtotal(g.items))}
              </summary>
              {materialTable(materialTotals(g.items))}
            </details>
          ))}
      </details>
      <details className="screen card">
        <summary>{t("سجل التعديلات", "Audit log")}</summary>
        {boq.log.map((l, i) => (
          <p key={i}>
            {l.at} {l.event}
          </p>
        ))}
      </details>
      <details className="screen card">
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
