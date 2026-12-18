import { statusText } from "./status.ts";
import { uncertain } from "./review.ts";
import { useEffect, useRef, useState } from "react";
import { units } from "@bunyan/units";
import type { Translate } from "../preferences.tsx";
import {
  empty,
  blank,
  fields,
  jsonSchema,
  validate,
  type Element,
  type Analysis,
  type Position,
} from "./schema.ts";
import {
  openFile,
  extract,
  titleBlock,
  pageIndex,
  type Reader,
  type Mark,
} from "./reader.ts";
import { fileFor, records, save, type RecordSet } from "./archive.ts";
import {
  missing,
  conflicts,
  calculate,
  transfer,
  checkLinks,
} from "./bridge.ts";
import Editor, { label } from "./Editor.tsx";
import { vision } from "./vision.ts";
import { D } from "../boq/store.ts";
import "./style.css";
function download(value: unknown, name: string) {
  const a = document.createElement("a");
  a.download = name + ".json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const center = { x: 0.5, y: 0.5, page: 1 };
export default function Drawings({ t }: { t: Translate }) {
  const [all, list] = useState<RecordSet[]>([]),
    [current, select] = useState<RecordSet>(),
    [reader, open] = useState<Reader>(),
    [page, go] = useState(1),
    [zoom, scale] = useState(100),
    [marks, show] = useState<Mark[]>([]),
    [point, pin] = useState(center),
    [edit, editor] = useState<Element>(),
    [ids, choose] = useState<string[]>([]),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [loading, rendering] = useState(false),
    [retry, reload] = useState(0),
    [query, search] = useState(""),
    [history, versions] = useState<RecordSet[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null),
    target = useRef<HTMLSpanElement>(null);
  const data = current?.data,
    d = data?.drawing,
    rows = data?.extracted_elements ?? [],
    docs = all.map((x) => x.data);
  const problem = t(
    "تعذرت العملية. تحقق من الملف والقيم والمعرفات ومساحة التخزين.",
    "Operation failed. Check file, values, identifiers and storage.",
  );
  async function run(fn: () => Promise<void>) {
    wait(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      const reason = e instanceof Error ? e.message : "";
      warn(
        reason === "OCR"
          ? t(
              "لا توجد نصوص قابلة للاستخراج. استخدم الإدخال اليدوي أو مزود الرؤية.",
              "No text layer. Use manual entry or vision.",
            )
          : reason === "Review"
            ? t(
                "راجع الحقول الناقصة والأدلة والتكرارات في سجل العناصر.",
                "Resolve missing fields, uncertain evidence and duplicates in the register.",
              )
            : reason === "429"
              ? t(
                  "بلغت حد الاستخدام. أعد المحاولة بعد دقيقة.",
                  "Usage limit reached. Retry in a minute.",
                )
              : ["503", "502", "403", "404", "405"].includes(reason)
                ? t(
                    "مزود التحليل البصري غير متاح. يمكنك متابعة المراجعة المحلية.",
                    "Vision provider unavailable. Local review remains available.",
                  )
                : problem +
                  " " +
                  (/^[\w /,.]{1,40}$/.test(reason) ? reason : ""),
      );
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void records()
      .then(list)
      .catch(() => warn(problem));
  }, []);
  useEffect(() => () => reader?.close(), [reader]);
  useEffect(() => {
    if (!reader) return;
    let stop = false;
    rendering(true);
    show([]);
    warn("");
    const temp = document.createElement("canvas");
    reader
      .render(temp, page)
      .then((items) => {
        if (stop || !canvas.current) return;
        const dest = canvas.current;
        dest.width = temp.width;
        dest.height = temp.height;
        dest.getContext("2d")!.drawImage(temp, 0, 0);
        show(items);
      })
      .catch(() => {
        if (!stop) {
          if (canvas.current) canvas.current.width = 0;
          warn(problem);
        }
      })
      .finally(() => {
        if (!stop) rendering(false);
      });
    return () => {
      stop = true;
    };
  }, [reader, page, retry]);
  useEffect(() => {
    if (!loading && reader)
      target.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [point, loading]);
  function jump(p: Position) {
    go(p.page);
    pin({ page: p.page, x: p.x, y: p.y });
  }
  function activate(record: RecordSet, r: Reader) {
    open(r);
    select(record);
    jump(center);
    scale(100);
    choose([]);
    editor(undefined);
    versions([]);
    search("");
  }
  async function upload(file: File) {
    const r = await openFile(file);
    try {
      const entry = await save(empty(file.name), r.pages, "Upload", 0, file);
      list([entry, ...all]);
      activate(entry, r);
    } catch (e) {
      r.close();
      throw e;
    }
  }
  async function commit(next: Analysis, event: string) {
    checkLinks(next);
    next = structuredClone(next);
    for (const e of next.extracted_elements) e.missing_fields = missing(e);
    const drawingEvidence = next.drawing_evidence ?? [];
    for (const k of [
      "sheet_number",
      "revision",
      "original_unit",
      "scale",
      "drawing_type",
      "floor_level",
    ] as const) {
      if (next.drawing[k] === d?.[k]) continue;
      const from = marks.find((m) => titleBlock([m])[k] === next.drawing[k]);
      drawingEvidence.push({
        ...point,
        x: from?.x ?? point.x,
        y: from?.y ?? point.y,
        field: k,
        quote: from?.text ?? next.drawing[k],
        method: from
          ? "written"
          : event.startsWith("AI")
            ? "inferred"
            : "manual",
      });
    }
    next.drawing_evidence = drawingEvidence;
    const updated = [
      next,
      ...docs.filter((v) => v.drawing.id !== next.drawing.id),
    ];
    next.project_report.dimension_conflicts = [
      ...next.project_report.dimension_conflicts.filter(
        (x) => !x.startsWith("↔ "),
      ),
      ...next.extracted_elements.flatMap((e) =>
        conflicts(next, e, updated).map(
          (x) => "↔ " + e.tag_or_name + " · " + x,
        ),
      ),
    ].slice(0, 500);
    next.project_report.missing_data_alerts = [
      ...next.project_report.missing_data_alerts.filter(
        (x) => !x.startsWith("⊘ "),
      ),
      ...next.extracted_elements
        .filter((e) => e.missing_fields.length)
        .map(
          (e) =>
            "⊘ " +
            (e.tag_or_name ?? e.element_id) +
            " · " +
            e.missing_fields.join(", "),
        ),
    ].slice(0, 500);
    if (marks.length)
      next.page_index = [
        ...(next.page_index ?? []).filter((p) => p.page !== page),
        { page, marks, table_candidates: pageIndex(marks) },
      ];
    const entry = await save(next, current!.pages, event, current!.version);
    select(entry);
    list([
      entry,
      ...all.filter((x) => x.data.drawing.id !== entry.data.drawing.id),
    ]);
    choose([]);
    editor(undefined);
    versions([]);
  }
  function put(e: Element) {
    const next = {
      ...data!,
      extracted_elements: [
        ...rows.filter((x) => x.element_id !== e.element_id),
        {
          ...e,
          review_status: "pending" as const,
          calculation_status: "pending" as const,
        },
      ],
    };
    void run(() =>
      commit(validate(next, current!.pages), "Edit · " + e.element_id),
    );
  }
  function review(selected: string[], accept: boolean) {
    void run(async () => {
      const next = structuredClone(data!);
      for (const e of next.extracted_elements.filter((x) =>
        selected.includes(x.element_id),
      )) {
        if (e.calculation_status === "transferred") throw Error("BOQ");
        e.review_status = accept ? "approved" : "rejected";
        e.calculation_status = "pending";
        if (accept) {
          if (
            conflicts(next, e, docs).length ||
            missing(e).length ||
            uncertain(e).length
          )
            throw Error("Review");
          e.calculation_status = calculate(next, e)
            ? "calculated"
            : "awaiting_calculator";
        }
      }
      await commit(
        next,
        (accept ? "Approved" : "Rejected") + " · " + selected.join(", "),
      );
    });
  }
  async function scan() {
    if (!reader || !data || !canvas.current?.width) throw Error("PDF");
    const next = structuredClone(data),
      index = [];
    const temp = document.createElement("canvas");
    for (let n = 1; n <= reader.pages; n++) {
      const tokens = n === page ? marks : await reader.render(temp, n);
      index.push({
        page: n,
        marks: tokens,
        table_candidates: pageIndex(tokens),
      });
      for (const mark of tokens) {
        const e = extract(mark);
        if (
          e.field_evidence.length < 2 ||
          !e.tag_or_name ||
          e.tag_or_name === mark.text ||
          next.extracted_elements.some((v) =>
            v.field_evidence.some(
              (f) => f.page === n && f.x === mark.x && f.y === mark.y,
            ),
          )
        )
          continue;
        next.extracted_elements.push(e);
      }
    }
    next.page_index = index;
    if (!index.some((v) => v.marks.length)) throw Error("OCR");
    await commit(next, "PDF · " + reader.pages);
  }
  async function analyze() {
    if (!canvas.current?.width) throw Error();
    const a = await vision(canvas.current, page);
    const next = structuredClone(data!);
    for (const e of a.extracted_elements) {
      e.element_id = crypto.randomUUID();
      e.review_status = "pending";
      e.calculation_status = "pending";
      e.category_id = e.library_item_id = null;
      for (const k of [
        ...fields,
        "count" as const,
        "material_spec" as const,
        "tag_or_name" as const,
      ]) {
        if (
          (k in e.dimensions_m
            ? e.dimensions_m[k as keyof Element["dimensions_m"]]
            : e[k as "count"]) != null &&
          !e.field_evidence.some((f) => f.field === k)
        )
          e.field_evidence.push({
            ...e.source_references[0]!,
            field: k,
            method: "unknown",
            quote: null,
          });
      }
      next.extracted_elements.push(e);
    }
    for (const k of [
      "sheet_number",
      "drawing_type",
      "floor_level",
      "scale",
      "original_unit",
      "revision",
    ] as const)
      if (
        !(
          k === "floor_level" &&
          rows.some((e) => e.review_status === "approved")
        ) &&
        !next.drawing[k] &&
        a.drawing[k]
      )
        Object.assign(next.drawing, { [k]: a.drawing[k] });
    const report = next.project_report;
    report.executive_summary ??= a.project_report.executive_summary;
    for (const k of [
      "technical_observations",
      "dimension_conflicts",
      "missing_data_alerts",
    ] as const)
      report[k].push(...a.project_report[k]);
    await commit(next, "AI · " + page);
  }
  const selected = rows.filter((e) => ids.includes(e.element_id));
  const locate = (p: Position) => ({
    left: p.x * 100 + "%",
    top: p.y * 100 + "%",
  });
  return (
    <div className="plans">
      <section className="card planBar">
        <label>
          {t("فتح مخطط محلي", "Open local drawing")}
          <input
            type="file"
            accept=".pdf,.png,.jpeg,.jpg"
            disabled={busy}
            onChange={(ev) => {
              const f = ev.target.files?.[0];
              ev.target.value = "";
              if (f) void run(() => upload(f));
            }}
          />
        </label>
        <label>
          {t("أرشيف المخططات", "Drawing archive")}
          <select
            disabled={busy}
            value={d?.id ?? ""}
            onChange={(ev) => {
              const row = all.find(
                (r) => r.data.drawing.id === ev.target.value,
              );
              if (row)
                void run(async () =>
                  activate(
                    row,
                    await openFile(await fileFor(row.data.drawing.id)),
                  ),
                );
            }}
          >
            <option value="" disabled>
              —
            </option>
            {all.map((x) => (
              <option key={x.data.drawing.id} value={x.data.drawing.id}>
                {x.data.drawing.file_name} · {x.data.drawing.revision ?? "—"} ·
                v{x.version}
              </option>
            ))}
          </select>
        </label>
        <a href="#/reports">
          {t("التقارير الهندسية", "Engineering reports")} ↗
        </a>
        <small>
          PDF · PNG · JPEG · 30 MB · 300{" "}
          {t(
            "صفحة. لا يتوفر قارئ DWG أو DXF.",
            "pages. DWG and DXF readers unavailable.",
          )}
        </small>
      </section>
      {(busy || loading) && (
        <p role="status">{t("جارٍ المعالجة…", "Processing…")}</p>
      )}
      {error && <p role="alert">{error}</p>}
      {!current && (
        <section className="card planEmpty">
          <h2>{t("مراجعة المخططات", "Drawing review")}</h2>
          <p>
            {t(
              "افتح لوحة أو اختر نسخة محفوظة في هذا المتصفح. استخرج النصوص المكتوبة وحدّد مصدر كل بُعد قبل اعتماده.",
              "Open a sheet or select one saved in this browser. Inspect written dimensions and locate their sources before approval.",
            )}
          </p>
        </section>
      )}
      {data && reader && d && (
        <fieldset disabled={busy} className="planShell">
          <div className="planBar card">
            <button
              disabled={page === 1}
              onClick={() => jump({ ...center, page: page - 1 })}
            >
              −
            </button>
            <bdi>
              {page} / {reader.pages}
            </bdi>
            <button
              disabled={page === reader.pages}
              onClick={() => jump({ ...center, page: page + 1 })}
            >
              +
            </button>
            <label>
              {t("تكبير", "Zoom")} {zoom}%
              <input
                type="range"
                min="50"
                max="500"
                step="25"
                value={zoom}
                onChange={(ev) => scale(+ev.target.value)}
              />
            </label>
            <button onClick={() => reload(retry + 1)}>
              {t("إعادة تحميل الصفحة", "Retry page")}
            </button>
            {d.file_name.toLowerCase().endsWith(".pdf") && (
              <button disabled={loading} onClick={() => void run(scan)}>
                {t(
                  "فهرسة كل الصفحات واستخراج الأبعاد المكتوبة",
                  "Index pages and extract labelled dimensions",
                )}
              </button>
            )}
            <button
              disabled={loading}
              onClick={() => {
                if (
                  confirm(
                    t(
                      "إرسال صورة الصفحة الحالية لخادم التحليل المهيأ؟",
                      "Send this page image to the configured analysis server?",
                    ),
                  )
                )
                  void run(analyze);
              }}
            >
              {t("تحليل بصري", "Vision analysis")}
            </button>
            <small>
              {t(
                "يتطلب خادماً مهيأً · ٦ طلبات بالدقيقة",
                "Configured server required · 6 requests/min",
              )}
            </small>
            <button data-variant="primary" onClick={() => editor(blank(point))}>
              + {t("عنصر عند المؤشر", "Element at pin")}
            </button>
          </div>
          <div className="planColumns">
            <section className="planViewport" dir="ltr">
              <div style={{ width: zoom + "%" }}>
                <canvas
                  ref={canvas}
                  style={{ visibility: loading ? "hidden" : "visible" }}
                  onClick={(ev) => {
                    const rect = ev.currentTarget.getBoundingClientRect();
                    pin({
                      page,
                      x: (ev.clientX - rect.left) / rect.width,
                      y: (ev.clientY - rect.top) / rect.height,
                    });
                  }}
                />
                <span className="planPin" ref={target} style={locate(point)} />
                {rows.map((e, i) => {
                  const p = e.source_references.find((x) => x.page === page);
                  return (
                    p && (
                      <button
                        key={e.element_id}
                        className="planMarker"
                        style={locate(p)}
                        title={e.tag_or_name ?? ""}
                        onClick={() => {
                          jump(p);
                          document
                            .getElementById("row-" + e.element_id)
                            ?.scrollIntoView({ block: "nearest" });
                        }}
                      >
                        {i + 1}
                      </button>
                    )
                  );
                })}
              </div>
            </section>
            <section className="card planTools">
              {edit ? (
                <Editor
                  key={edit.element_id}
                  t={t}
                  initial={edit}
                  point={point}
                  jump={jump}
                  commit={put}
                  cancel={() => editor(undefined)}
                />
              ) : (
                <>
                  <h3>
                    {t("بيانات اللوحة", "Sheet details")} · v{current.version}
                  </h3>
                  <form
                    key={d.id + current.version}
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      const next = structuredClone(data);
                      for (const [k, v] of new FormData(ev.currentTarget))
                        Object.assign(next.drawing, {
                          [k]: String(v).trim() || null,
                        });
                      if (
                        next.drawing.floor_level !== d.floor_level &&
                        rows.some((e) => e.review_status === "approved")
                      )
                        return warn(
                          t(
                            "راجع العناصر المعتمدة قبل تغيير الطابق",
                            "Review approved elements before changing floor",
                          ),
                        );
                      void run(() => commit(next, "Sheet · " + page));
                    }}
                  >
                    <div className="planGrid">
                      {(
                        [
                          "sheet_number",
                          "drawing_type",
                          "revision",
                          "floor_level",
                          "scale",
                          "original_unit",
                        ] as const
                      ).map((k, i) => (
                        <label key={k}>
                          {t(
                            [
                              "رقم اللوحة",
                              "التخصص",
                              "الإصدار",
                              "الطابق",
                              "المقياس",
                              "الوحدة الأصلية",
                            ][i]!,
                            k.replaceAll("_", " "),
                          )}
                          {k === "original_unit" ? (
                            <select name={k} defaultValue={d[k] ?? ""}>
                              <option value="">—</option>
                              {["m", "mm", "cm", "ft", "in"].map((x) => (
                                <option key={x}>{x}</option>
                              ))}
                            </select>
                          ) : (
                            <input name={k} defaultValue={d[k] ?? ""} />
                          )}
                        </label>
                      ))}
                    </div>
                    <button>{t("حفظ البيانات", "Save metadata")}</button>
                  </form>
                  <details>
                    <summary>
                      {t("مصادر بيانات اللوحة", "Sheet evidence")}
                    </summary>
                    {data.drawing_evidence?.map((v, i) => (
                      <button key={i} onClick={() => jump(v)}>
                        {v.field} · {statusText(v.method, t)} · {v.quote} ↗{" "}
                        {v.page}
                      </button>
                    ))}
                  </details>
                  <button
                    disabled={!Object.keys(titleBlock(marks)).length}
                    onClick={() =>
                      void run(() =>
                        commit(
                          {
                            ...data,
                            drawing: {
                              ...d,
                              ...Object.fromEntries(
                                Object.entries(titleBlock(marks)).filter(
                                  ([k]) =>
                                    !d[k as keyof typeof d] &&
                                    !(
                                      k === "floor_level" &&
                                      rows.some(
                                        (e) => e.review_status === "approved",
                                      )
                                    ),
                                ),
                              ),
                            },
                          },
                          "Text · " + page,
                        ),
                      )
                    }
                  >
                    {t(
                      "تعبئة الحقول الفارغة من نص اللوحة",
                      "Fill blank fields from sheet text",
                    )}
                  </button>
                  <details>
                    <summary>
                      {t("صفوف جداول محتملة", "Candidate table rows")} ·{" "}
                      {pageIndex(marks).length}
                    </summary>
                    {pageIndex(marks)
                      .slice(0, 200)
                      .map((x, i) => (
                        <p key={i}>{x}</p>
                      ))}
                  </details>
                  <h3>
                    {t("نصوص الصفحة", "Page text")} · {marks.length}
                  </h3>
                  <input
                    aria-label={t("بحث", "Search")}
                    placeholder={t(
                      "بحث في الأبعاد والرموز",
                      "Search dimensions and symbols",
                    )}
                    value={query}
                    onChange={(ev) => search(ev.target.value)}
                  />
                  {!loading && !marks.length && (
                    <p>
                      {t(
                        "لا توجد طبقة نصية. استخدم الإدخال اليدوي أو مزود الرؤية.",
                        "No text layer. Use manual entry or vision.",
                      )}
                    </p>
                  )}
                  {marks
                    .filter((x) =>
                      x.text.toLowerCase().includes(query.toLowerCase()),
                    )
                    .slice(0, 200)
                    .map((x, i) => (
                      <div key={i} className="planBar">
                        <button title={x.kind} onClick={() => jump(x)}>
                          {x.text}
                        </button>
                        <button
                          onClick={() => {
                            jump(x);
                            editor(extract(x));
                          }}
                        >
                          + {t("عنصر", "Element")}
                        </button>
                      </div>
                    ))}
                </>
              )}
            </section>
          </div>
          <section className="card">
            <div className="planBar">
              <h3>
                {t("سجل العناصر", "Element register")} · {rows.length}
              </h3>
              <button
                disabled={!selected.length}
                onClick={() => review(ids, true)}
              >
                {t("اعتماد المحدد", "Approve selection")}
              </button>
              <button
                disabled={!selected.length}
                onClick={() => review(ids, false)}
              >
                {t("رفض المحدد", "Reject selection")}
              </button>
              <button onClick={() => download(data, "drawing")}>JSON</button>
              <button onClick={() => download(jsonSchema, "schema")}>
                JSON Schema
              </button>
            </div>
            <div className="planScroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "#",
                      t("الوسم", "Tag"),
                      t("الأبعاد بالمتر", "Dimensions in m"),
                      t("العدد", "Count"),
                      t("المواصفة", "Specification"),
                      t("المراجعة", "Review"),
                      t("نتيجة الحصر", "Takeoff"),
                      t("الإجراء", "Action"),
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e, i) => {
                    const id = e.element_id,
                      locked = e.calculation_status === "transferred",
                      issues = conflicts(data, e, docs);
                    let result = null;
                    try {
                      if (!issues.length && e.review_status === "approved")
                        result = calculate(data, e);
                    } catch {}
                    return (
                      <tr key={id} id={"row-" + id}>
                        <td>
                          <label>
                            {i + 1}
                            <input
                              type="checkbox"
                              checked={ids.includes(id)}
                              disabled={locked}
                              onChange={() =>
                                choose(
                                  ids.includes(id)
                                    ? ids.filter((k) => k !== id)
                                    : [...ids, id],
                                )
                              }
                            />
                          </label>
                        </td>
                        <td>
                          <button onClick={() => jump(e.source_references[0]!)}>
                            {e.tag_or_name ?? "—"} ↗{" "}
                            {e.source_references[0]!.page}
                          </button>
                          <br />
                          {e.floor_level ?? d.floor_level} · {e.library_item_id}
                        </td>
                        <td>
                          {fields
                            .filter((k) => e.dimensions_m[k] != null)
                            .map((k) => (
                              <div key={k}>
                                {label(k, t)} {e.dimensions_m[k]}
                              </div>
                            ))}
                        </td>
                        <td>{e.count ?? "—"}</td>
                        <td>{e.material_spec}</td>
                        <td>
                          {statusText(e.review_status, t)} ·{" "}
                          {statusText(e.calculation_status, t)}
                          <br />
                          {statusText(e.extraction_method ?? "unknown", t)}{" "}
                          {e.confidence}
                          {uncertain(e).length > 0 && (
                            <p role="alert">
                              {t("دليل غير مؤكد", "Unconfirmed evidence")} ·{" "}
                              {uncertain(e).join(", ")}
                            </p>
                          )}
                          {e.missing_fields.length > 0 && (
                            <p>
                              {t("ناقص", "Missing")} ·{" "}
                              {e.missing_fields
                                .map((k) => label(k, t))
                                .join(", ")}
                            </p>
                          )}
                          {issues.map((x, j) => (
                            <p key={j} role="alert">
                              {t("تعارض أو تكرار", "Conflict or duplicate")} ·{" "}
                              {x}
                            </p>
                          ))}
                          <details>
                            <summary>{t("الأدلة", "Evidence")}</summary>
                            {e.field_evidence.map((x, j) => (
                              <button key={j} onClick={() => jump(x)}>
                                {label(x.field, t)} · {statusText(x.method, t)}{" "}
                                · {x.quote} ↗ {x.page}
                              </button>
                            ))}
                          </details>
                        </td>
                        <td>
                          {result && (
                            <>
                              <bdi>
                                {new D(result.gross)
                                  .minus(result.deductions ?? 0)
                                  .toFixed()}{" "}
                                {
                                  units[result.unit].symbol[
                                    t("ar", "en") as "ar" | "en"
                                  ]
                                }
                              </bdi>
                              <p>{result.formula}</p>
                            </>
                          )}
                        </td>
                        <td>
                          {locked ? (
                            <a href="#/boq">BOQ ↗</a>
                          ) : (
                            <div className="planBar">
                              <button
                                onClick={() => {
                                  jump(e.source_references[0]!);
                                  editor(e);
                                }}
                              >
                                {t("تعديل", "Edit")}
                              </button>
                              <button onClick={() => review([id], true)}>
                                {t("اعتماد وحساب", "Approve and calculate")}
                              </button>
                              <button onClick={() => review([id], false)}>
                                {t("رفض", "Reject")}
                              </button>
                              {result && (
                                <button
                                  disabled={!!issues.length}
                                  data-variant="primary"
                                  onClick={() =>
                                    void run(async () => {
                                      transfer(data, e, docs);
                                      const next = structuredClone(data);
                                      next.extracted_elements[
                                        i
                                      ]!.calculation_status = "transferred";
                                      await commit(next, "BOQ · " + id);
                                    })
                                  }
                                >
                                  {t("إضافة إلى جدول الكميات", "Add to BOQ")}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button
              onClick={() =>
                void run(async () =>
                  versions(
                    (await records(true)).filter(
                      (r) => r.data.drawing.id === d.id,
                    ),
                  ),
                )
              }
            >
              {t("عرض الإصدارات", "Version history")}
            </button>
            {history.map((h) => (
              <button
                key={h.version}
                onClick={() => download(h.data, "v" + h.version)}
              >
                v{h.version} · {h.at} · {h.event}
              </button>
            ))}
          </section>
        </fieldset>
      )}
    </div>
  );
}
