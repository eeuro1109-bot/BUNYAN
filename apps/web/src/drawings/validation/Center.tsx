import { useEffect, useState } from "react";
import type { Translate } from "../../preferences.tsx";
import type { Position } from "../schema.ts";
import type { Context, Severity } from "./registry.ts";
import { registry, severities, levels } from "./registry.ts";
import { evaluate, type Assessment, type Phase } from "./engine.ts";
import { label } from "../labels.ts";
import type { RecordSet } from "../archive.ts";

const names: Record<Severity, string> = {
  Critical: "حرج",
  Error: "خطأ مانع",
  Warning: "تحذير",
  Information: "معلومة",
  NotApplicable: "غير منطبق",
  NotEvaluated: "تعذّر التقييم",
  Passed: "اجتاز القاعدة",
};
const phases: Record<Phase, string> = {
  Extracted: "مستخرج",
  Classified: "مصنّف",
  ValidationPending: "بانتظار التحقق",
  NeedsReview: "للمراجعة",
  Blocked: "موقوف",
  AwaitingCalculator: "بانتظار حاسبة",
  Approved: "معتمد",
  Calculated: "محسوب",
  BOQReady: "جاهز للترحيل",
  Transferred: "مرحّل",
};
export const severity = (s: Severity, t: Translate) => t(names[s], s);
export const phase = (s: Phase, t: Translate) => t(phases[s], s);
export const ruleName = (id: string, t: Translate) => t(...registry.label(id));
type Props = {
  rows: RecordSet[];
  contexts: Map<string, Context>;
  t: Translate;
  locate: (file: string, p: Position) => void;
};
type Review = { c: Context; assessment: Assessment };
export function Center(props: Props) {
  const [open, toggle] = useState(false);
  return (
    <details
      className="validationCenter"
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>
        {props.t("مركز التحقق الهندسي", "Engineering validation center")} ·{" "}
        {props.contexts.size}
      </summary>
      {open && <Results {...props} />}
    </details>
  );
}
function Results({ rows, contexts, t, locate }: Props) {
  const [batch, set] = useState<{
      input: Map<string, Context>;
      values: Review[];
    }>(),
    [q, search] = useState(""),
    [file, pick] = useState(""),
    [disc, narrow] = useState(""),
    [level, group] = useState(""),
    [issue, filter] = useState(""),
    [limit, more] = useState(20);
  useEffect(() => {
    const it = contexts.values(),
      values: Review[] = [];
    let timer: number;
    const step = () => {
      for (let i = 0; i < 40; i++) {
        const x = it.next();
        if (x.done) break;
        values.push({ c: x.value, assessment: evaluate(x.value) });
      }
      set({ input: contexts, values: values.slice() });
      if (values.length < contexts.size) timer = window.setTimeout(step, 0);
    };
    step();
    return () => clearTimeout(timer);
  }, [contexts]);
  const all = batch?.input === contexts ? batch.values : [];
  const matches = all.filter(
    ({ c }) =>
      (!file || c.a.drawing.id === file) &&
      (!disc || c.e.classification?.discipline === disc) &&
      [
        c.e.tag_or_name,
        c.e.element_type,
        c.a.drawing.file_name,
        c.a.drawing.sheet_number,
        c.e.floor_level,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const selected = matches.filter((x) =>
    x.assessment.findings.some(
      (f) => (!level || level === f.level) && (!issue || issue === f.status),
    ),
  );
  const counts = [
    [t("عناصر", "Elements"), matches.length],
    [
      t(
        "اجتازت فحوص البيانات · لا تثبت المطابقة",
        "Data checks passed · not compliance",
      ),
      matches.filter((x) => x.assessment.passed).length,
    ],
    ...severities
      .slice(0, 4)
      .concat("NotEvaluated")
      .map((k) => [
        severity(k, t),
        matches.reduce(
          (n, x) =>
            n + x.assessment.findings.filter((f) => f.status === k).length,
          0,
        ),
      ]),
    [
      t("تعارضات اللوحات", "Drawing conflicts"),
      matches.filter((x) =>
        x.assessment.findings.some(
          (f) => f.level === "CrossDrawing" && f.blocking,
        ),
      ).length,
    ],
    [
      t("جاهز للحساب", "Ready for calculation"),
      matches.filter((x) => x.assessment.ready).length,
    ],
    [
      t("بانتظار حاسبة", "Awaiting calculator"),
      matches.filter((x) => x.assessment.phase === "AwaitingCalculator").length,
    ],
    [
      t("معتمد", "Approved"),
      matches.filter((x) => x.c.e.review_status === "approved").length,
    ],
    [
      t("مرحّل", "Transferred"),
      matches.filter((x) => x.assessment.phase === "Transferred").length,
    ],
  ];
  return (
    <>
      <p>
        {t("المشروع الحالي", "Active project")} · {rows[0]?.project} ·{" "}
        {t(
          "التحقق من البيانات لا يثبت المطابقة أو السلامة الإنشائية.",
          "Data validation does not certify compliance or structural safety.",
        )}
      </p>
      {all.length < contexts.size && (
        <progress value={all.length} max={contexts.size} />
      )}
      <div className="planBar">
        <input
          type="search"
          placeholder={t("العنصر أو اللوحة", "Element or sheet")}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label={t("الملف", "File")}
          value={file}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">{t("كل المخططات", "All drawings")}</option>
          {rows.map((r) => (
            <option key={r.data.drawing.id} value={r.data.drawing.id}>
              {r.data.drawing.file_name} · {r.data.drawing.revision}
            </option>
          ))}
        </select>
        <select
          aria-label={t("التخصص", "Discipline")}
          value={disc}
          onChange={(e) => narrow(e.target.value)}
        >
          <option value="">{t("كل التخصصات", "All disciplines")}</option>
          {Array.from(
            new Set(all.map((x) => x.c.e.classification?.discipline)),
          ).map((d) => d && <option key={d}>{d}</option>)}
        </select>
        <select
          aria-label={t("المستوى", "Level")}
          value={level}
          onChange={(e) => group(e.target.value)}
        >
          <option value="">{t("كل المستويات", "All levels")}</option>
          {levels.map((l, i) => (
            <option value={l} key={l}>
              {t(
                [
                  "البيانات",
                  "الهندسة",
                  "التصنيف",
                  "العلاقات",
                  "بين اللوحات",
                  "المواصفات",
                  "جاهزية الحساب",
                  "جدول الكميات",
                ][i]!,
                l,
              )}
            </option>
          ))}
        </select>
        <select
          aria-label={t("الخطورة", "Severity")}
          value={issue}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">{t("كل النتائج", "All results")}</option>
          {severities.map((k) => (
            <option key={k} value={k}>
              {severity(k, t)}
            </option>
          ))}
        </select>
      </div>
      <div className="planGrid">
        {counts.map(([k, n]) => (
          <span key={k}>
            {k} · <strong>{n}</strong>
          </span>
        ))}
      </div>
      {selected.slice(0, limit).map(({ c: { a, e }, assessment: v }) => (
        <details key={a.drawing.id + e.element_id}>
          <summary>
            {e.tag_or_name ?? "—"} · {a.drawing.file_name} · {phase(v.phase, t)}{" "}
            {v.findings.some((x) => x.blocking) ? "⚠" : ""}
          </summary>
          <p>{v.path.map((x) => phase(x, t)).join(" ← ")}</p>
          {v.findings
            .filter(
              (f) =>
                (!level || f.level === level) && (!issue || f.status === issue),
            )
            .map((f) => {
              const p =
                f.point ??
                e.field_evidence.find((x) => f.detail.includes(x.field)) ??
                e.source_references[0]!;
              return (
                <div key={f.id} className="planBar">
                  <button
                    onClick={() => locate(f.relatedFile ?? a.drawing.id, p)}
                  >
                    ↗ {p.page}
                  </button>
                  <strong>{severity(f.status, t)}</strong>
                  <bdi>
                    {f.id} v{f.version}
                  </bdi>
                  {ruleName(f.id, t)} · {f.detail} · {f.source}
                </div>
              );
            })}
          {e.field_evidence.map((f, i) => (
            <button key={i} onClick={() => locate(a.drawing.id, f)}>
              {label(f.field, t)} · {f.quote ?? f.method} ↗ {f.page}
            </button>
          ))}
        </details>
      ))}
      {selected.length > limit && (
        <button onClick={() => more(limit + 20)}>
          {t("عرض المزيد", "More")}
        </button>
      )}
    </>
  );
}
