import { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import type { Translate } from "../../preferences.tsx";
import type { RecordSet } from "../archive.ts";
import { label } from "../labels.ts";
import {
  evidence,
  kinds,
  type Kind,
  type Spatial,
  type ElementOccurrence as Occ,
  type DrawingView,
  type Relationship,
} from "./model.ts";
import { indexes } from "./engine.ts";
import { revise, title, state } from "./review.ts";
type Props = {
  rows: RecordSet[];
  page: number;
  file: string;
  t: Translate;
  host: HTMLElement | null;
  s: Spatial | undefined;
  stale: boolean;
  start: (tol: number, m: number) => void;
  save: (fn: () => Spatial) => void;
  go: (v: DrawingView, o: Occ) => void;
};
export function SpatialPanel(props: Props) {
  const { s, t, start, stale } = props;
  const [tol, setTol] = useState(String(s?.tolerance ?? 1)),
    [m, setM] = useState(String(s?.metres ?? 0)),
    [open, toggle] = useState(false);
  useEffect(() => {
    if (s) {
      setTol(String(s.tolerance));
      setM(String(s.metres));
    }
  }, [s?.tolerance, s?.metres]);
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        {t("العلاقات المكانية", "Spatial relationships")} ·{" "}
        {s?.links.length ?? "—"}
      </summary>
      <p>
        {t(
          "مرشحات للمراجعة فقط. القرب والاتصال الظاهر لا يثبتان الهوية أو انتقال الأحمال أو السلامة.",
          "Candidates only. Proximity and contact do not establish identity, load paths or safety.",
        )}
      </p>
      <div className="planBar">
        <label>
          {t("سماحية الورق", "Paper tolerance")} (pt){" "}
          <input
            type="number"
            min=".01"
            max="10"
            step=".1"
            value={tol}
            onChange={(e) => setTol(e.target.value)}
          />
        </label>
        <label>
          {t(
            "سماحية بعد المعايرة (صفر لتعطيلها)",
            "Calibrated tolerance (0 disables)",
          )}{" "}
          (m){" "}
          <input
            type="number"
            min="0"
            max="10"
            step=".001"
            value={m}
            onChange={(e) => setM(e.target.value)}
          />
        </label>
        <button
          disabled={!m || !(+tol >= 0.01 && +tol <= 10 && +m >= 0 && +m <= 10)}
          onClick={() => start(+tol, +m)}
        >
          {t("تحليل علاقات الجلسة", "Analyse session links")}
        </button>
      </div>
      {stale && (
        <p role="alert">
          {t(
            "تغيّرت بيانات الجلسة. أعد تحليل الروابط.",
            "Session changed. Rebuild links.",
          )}
        </p>
      )}
      {s?.limited && (
        <p role="alert">
          {t(
            "نتائج جزئية بسبب حدود كثافة البيانات.",
            "Partial results due to density limits.",
          )}
        </p>
      )}
      {open && s && <Review {...props} s={s} />}
    </details>
  );
}
function Review({
  s,
  rows,
  page,
  file,
  t,
  host,
  go,
  save,
}: Props & { s: Spatial }) {
  const { views, instances, occurrences } = useMemo(() => indexes(s), [s]);
  const [focus, pick] = useState(""),
    [to, target] = useState(""),
    [kind, choose] = useState<Kind>("connected"),
    [note, edit] = useState(""),
    [show, layer] = useState(true),
    [query, search] = useState(""),
    [filter, find] = useState(""),
    [offset, skip] = useState(0),
    [conflicts, only] = useState(false);
  const local = (o: Occ) => {
    const v = views.get(o.view)!;
    return v.file === file && v.page === page;
  };
  const points = s.occurrences.filter(local);
  useEffect(() => {
    skip(0);
    target("");
    edit("");
    find("");
  }, [page, file]);
  const types = useMemo(() => new Map(s.types.map((x) => [x.id, x.name])), [s]);
  const describe = (o: Occ) => {
    const v = views.get(o.view)!,
      e = instances.get(o.instance)!;
    return [
      e.tag ?? types.get(e.type) ?? "•",
      v.number ??
        rows.find((r) => r.data.drawing.id === v.file)?.data.drawing.file_name,
      "p." + v.page,
      v.kind,
      v.revision,
      v.floor,
      Math.round(o.x * 1000) + "," + Math.round(o.y * 1000) + "‰",
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const options = (items: Occ[], q: string) =>
    items
      .filter((o) => !q || describe(o).toLowerCase().includes(q.toLowerCase()))
      .slice(0, 300);
  const choices = options(points, query);
  const selected = occurrences.get(focus);
  if (!query && selected && local(selected) && !choices.includes(selected))
    choices.unshift(selected);
  const o = choices.find((x) => x.id === focus) ?? choices[0];
  const sheet = s.views.find((x) => x.file === file && x.page === page);
  const locate = (x: Occ) => {
    pick(x.id);
    search("");
    target("");
    edit("");
    skip(0);
    go(views.get(x.view)!, x);
  };
  const sources = sheet?.sources ?? [];
  const status = (
    <p>
      {["PDF", "CAD", "OCR", "Vector", "Vision"]
        .map(
          (x) =>
            x + " " + (sources.includes(x) ? "✓" : t("بلا بيانات", "no data")),
        )
        .join(" · ")}{" "}
      · {points.length} {t("ظهور", "occurrences")}
    </p>
  );
  const selector = (
    <div className="planBar">
      <input
        placeholder={t("بحث في مواضع الصفحة", "Find page location")}
        value={query}
        onChange={(e) => {
          search(e.target.value);
          skip(0);
        }}
      />
      <select
        aria-label={t("الموضع", "Location")}
        value={o?.id ?? ""}
        onChange={(e) => locate(occurrences.get(e.target.value)!)}
      >
        {choices.map((x) => (
          <option key={x.id} value={x.id}>
            {describe(x)}
          </option>
        ))}
      </select>
    </div>
  );
  if (!o)
    return (
      <>
        {status}
        {selector}
        {t("لا توجد مواضع مطابقة.", "No matching locations.")}
      </>
    );
  const instance = instances.get(o.instance)!;
  const related = s.links.filter(
    (r) =>
      (r.from === o.id || r.to === o.id) &&
      (!conflicts || r.conflict) &&
      r.review !== "rejected",
  );
  const shown = related.slice(offset, offset + 20);
  const peers = options(
    s.occurrences.filter((x) => x.id !== o.id),
    filter,
  );
  const b = peers.find((p) => p.id === to);
  const apply = (r: Relationship) => {
    save(() => revise(s, r));
    edit("");
    target("");
  };
  return (
    <>
      {status}
      {selector}
      {choices.length >= 300 && (
        <small>
          {t(
            "أول ٣٠٠ موضع. ضيّق البحث بالرمز أو الإحداثيات.",
            "First 300 locations. Search by tag or coordinates.",
          )}
        </small>
      )}
      <div className="planBar">
        <button onClick={() => locate(o)}>{t("تحديد الموقع", "Locate")}</button>
        <label>
          <input
            type="checkbox"
            checked={show}
            onChange={(e) => layer(e.target.checked)}
          />
          {t("طبقة الروابط", "Links layer")}
        </label>
        <label>
          <input
            type="checkbox"
            checked={conflicts}
            onChange={(e) => {
              only(e.target.checked);
              skip(0);
            }}
          />
          {t("التعارضات فقط", "Conflicts only")}
        </label>
        <b>
          {instance.tag} · {related.length}
        </b>
        {Object.entries(instance.dimensions)
          .filter(([, v]) => v != null)
          .map(([k, v]) => (
            <span key={k}>
              {label(k, t)} {v} m
            </span>
          ))}
      </div>
      {host &&
        show &&
        createPortal(
          <svg
            aria-hidden="true"
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              pointerEvents: "none",
              zIndex: 3,
            }}
          >
            {shown.map((r) => {
              const other = occurrences.get(
                (r.from === o.id ? r.to : r.from) ?? "",
              );
              const p =
                other && local(other)
                  ? other
                  : views.get(r.proof.view)?.sheet === views.get(o.view)?.sheet
                    ? r.proof
                    : null;
              return (
                <g
                  key={r.id}
                  stroke={
                    r.conflict
                      ? "var(--danger, #be3120)"
                      : r.review === "approved"
                        ? "var(--success, green)"
                        : "#097ebd"
                  }
                  strokeWidth="2"
                  strokeDasharray={r.review === "pending" ? "5 3" : undefined}
                >
                  {p && (
                    <>
                      <line
                        x1={o.x * 1000}
                        y1={o.y * 1000}
                        x2={p.x * 1000}
                        y2={p.y * 1000}
                      />
                      <circle
                        cx={p.x * 1000}
                        cy={p.y * 1000}
                        r="5"
                        fill="none"
                      />
                    </>
                  )}
                  {local(occurrences.get(r.from)!) &&
                    r.proof.lines.map((l) => (
                      <line
                        key={l.id}
                        x1={l.start.x * 1000}
                        y1={l.start.y * 1000}
                        x2={l.end.x * 1000}
                        y2={l.end.y * 1000}
                      />
                    ))}
                </g>
              );
            })}
            <circle
              cx={o.x * 1000}
              cy={o.y * 1000}
              r="8"
              fill="none"
              stroke="#e78200"
              strokeWidth="3"
            />
          </svg>,
          host,
        )}
      <div className="planBar">
        <input
          maxLength={1500}
          value={note}
          placeholder={t(
            "دليل الرابط أو سبب المراجعة",
            "Link evidence or review reason",
          )}
          onChange={(e) => edit(e.target.value)}
        />
        <input
          placeholder={t("بحث في لوحات الجلسة", "Find across sheets")}
          value={filter}
          onChange={(e) => find(e.target.value)}
        />
        <select
          aria-label={t("الطرف الآخر", "Other endpoint")}
          value={b?.id ?? ""}
          onChange={(e) => target(e.target.value)}
        >
          <option value="">{t("اختر موضعاً", "Select location")}</option>
          {peers.map((x) => (
            <option value={x.id} key={x.id}>
              {describe(x)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("نوع العلاقة", "Link type")}
          value={kind}
          onChange={(e) => choose(e.target.value as Kind)}
        >
          {kinds.map((k) => (
            <option value={k} key={k}>
              {title(k, t)}
            </option>
          ))}
        </select>
        <button
          disabled={!b || !note.trim()}
          onClick={() =>
            b &&
            apply({
              id: "",
              from: o.id,
              to: b.id,
              kind,
              proof: evidence(o, "Manual", note),
              review: "pending",
              note,
              updated: null,
              conflict: false,
              confidence: null,
            })
          }
        >
          {t("إضافة رابط", "Add link")}
        </button>
      </div>
      {shown.map((r) => {
        const peer = occurrences.get((r.from === o.id ? r.to : r.from) ?? ""),
          p = r.proof;
        return (
          <div className="planBar" key={r.id}>
            <strong>
              {r.conflict ? "⚠ " : ""}
              {title(r.kind, t)} · {state(r, t)}
            </strong>
            {["possibleDuplicate", "sameInstance"].includes(r.kind) && (
              <small>
                {t(
                  "تأكيد التطابق يمنع ترحيل الموضع الثاني.",
                  "Confirming identity blocks the second record.",
                )}
              </small>
            )}
            {peer && (
              <button onClick={() => locate(peer)}>{describe(peer)}</button>
            )}
            <span>
              {p.source} · {p.text} {p.field && label(p.field, t)}{" "}
              {p.scope &&
                t(
                  {
                    overall: "كلي",
                    chain: "متسلسل",
                    partial: "جزئي",
                    single: "مفرد",
                  }[p.scope],
                  p.scope,
                )}{" "}
              {p.written}{" "}
              {r.kind === "count" &&
                p.measured !== null &&
                t("مكتوب ↔ مواقع مرشحة", "written ↔ candidate sites")}
              {p.measured !== null
                ? " ↔ " + Number(p.measured.toPrecision(6))
                : ""}{" "}
              {r.kind === "dimension" && p.written != null ? "m" : ""}{" "}
              {r.confidence != null
                ? "≈ " + Math.round(r.confidence * 100) + "%"
                : ""}{" "}
              {r.note}
            </span>
            <button
              disabled={
                r.review === "approved" ||
                ((r.conflict ||
                  ["near", "possibleDuplicate"].includes(r.kind)) &&
                  !note.trim())
              }
              onClick={() =>
                apply({ ...r, review: "approved", note: note.trim() || r.note })
              }
            >
              {t("تأكيد الرابط", "Confirm link")}
            </button>
            <button
              disabled={!note.trim()}
              onClick={() =>
                save(() => {
                  const changed = revise(s, { ...r, note, review: "pending" });
                  if (!b) return changed;
                  return revise(revise(changed, { ...r, review: "rejected" }), {
                    ...r,
                    id: "",
                    from: o.id,
                    to: b.id,
                    kind,
                    proof: evidence(o, "Manual", note),
                    note,
                    review: "pending",
                    conflict: false,
                    confidence: null,
                  });
                })
              }
            >
              {t(
                "تعديل بالدليل والموضع المحدد",
                "Edit using evidence and selected location",
              )}
            </button>
            <button
              onClick={() =>
                apply({ ...r, review: "rejected", note: note.trim() || r.note })
              }
            >
              {t("إزالة الرابط", "Remove link")}
            </button>
          </div>
        );
      })}
      <div className="planBar">
        <button disabled={!offset} onClick={() => skip(offset - 20)}>
          ‹
        </button>
        {offset + shown.length} / {related.length}
        <button
          disabled={offset + 20 >= related.length}
          onClick={() => skip(offset + 20)}
        >
          ›
        </button>
      </div>
    </>
  );
}
