import { useEffect, useMemo, useState } from "react";
import type { Translate } from "../../preferences.tsx";
import type { RecordSet } from "../archive.ts";
import {
  type VectorPage,
  type Sheet,
  type Profile,
  type Reference,
  type Pin,
  type Area,
  normalized,
} from "./model.ts";
import { loadPage } from "./engine.ts";
import { connections, measure, inspect } from "./geometry.ts";
import {
  boxOf,
  calibrate,
  describe,
  full,
  scales,
  sources,
  span,
  validScale,
  writtenLength,
} from "./evidence.ts";
import { Overlay, paths, pick } from "./Overlay.tsx";
export function vectorStatus(v: Profile | undefined, t: Translate) {
  if (!v) return t("لم يُفحص", "Not scanned");
  return (
    {
      ready: t("مسارات أصلية", "Native paths"),
      partial: t("قراءة جزئية", "Partial"),
      empty: t("لا مسارات ظاهرة", "No visible paths"),
      raster: t("صفحة مصوّرة", "Raster page"),
      limit: t("تجاوز حد التعقيد", "Complexity limit"),
      failed: t("تعذّرت القراءة", "Read failed"),
    }[v.state] +
    " · " +
    v.count
  );
}
type Props = {
  row: RecordSet;
  sheet: Sheet;
  t: Translate;
  start: (all: boolean) => void;
  save: (meta: Profile) => void;
  host: HTMLElement | null;
  point: Pin;
  locate: (p: Pin) => void;
  region: Area | undefined;
};
export default function VectorPanel(props: Props) {
  const { row, sheet, t, start } = props;
  const [v, show] = useState<VectorPage>(),
    [missing, miss] = useState(false);
  const meta = sheet.vector;
  useEffect(() => {
    const ctrl = new AbortController();
    if (meta?.key && meta.count)
      void loadPage(row, sheet, ctrl.signal)
        .then((result) => {
          if (!ctrl.signal.aborted) {
            show(result);
            miss(!result);
          }
        })
        .catch(() => {
          if (!ctrl.signal.aborted) miss(true);
        });
    return () => ctrl.abort();
  }, [row, sheet, meta]);
  return (
    <details className="card" open={!!meta}>
      <summary>
        {t("متجهات PDF والمعايرة", "PDF vectors and calibration")} ·{" "}
        {vectorStatus(meta, t)}
      </summary>
      <div className="planBar">
        <button onClick={() => start(false)}>
          {t("استخراج الصفحة الحالية مجدداً", "Extract current page")}
        </button>
        <button onClick={() => start(true)}>
          {t("استخراج كل الصفحات", "Extract all pages")}
        </button>
        {missing && (
          <span role="alert">
            {t(
              "أعد استخراج الصفحة لاستعادة الطبقة",
              "Re-extract to restore layer",
            )}
          </span>
        )}
      </div>
      {meta && !meta.count && (
        <p>
          {t(
            "استخدم OCR المحلي أو التحليل البصري بإذنك عند الحاجة.",
            "Use local OCR or opt in to vision if needed.",
          )}
        </p>
      )}
      {v && meta && <Inspection {...props} v={v} meta={meta} />}
    </details>
  );
}
const fmt = (n: number) => Number(n.toPrecision(7)).toString();
function Inspection({
  v,
  meta,
  sheet,
  row,
  t,
  host,
  point,
  locate,
  region,
  save,
}: Props & { v: VectorPage; meta: Profile }) {
  const [on, toggle] = useState(true),
    [index, select] = useState(0),
    [a, setA] = useState<Pin>(),
    [b, setB] = useState<Pin>(),
    [custom, scope] = useState<Area>(),
    [ref, setRef] = useState<Reference>(),
    [value, input] = useState(""),
    [label, name] = useState(""),
    [verified, verify] = useState(false),
    [tol, tolerance] = useState(String(meta.tolerance)),
    [problem, warn] = useState("");
  const area = custom ?? full;
  const d = useMemo(() => paths(v), [v]),
    links = useMemo(() => sources(row.data, sheet), [row, sheet]),
    notes = useMemo(() => scales(links), [links]);
  const current = useMemo(
    () =>
      meta.calibrations.map((c) => {
        const updated = calibrate(
          v,
          c.area,
          c.reference,
          c.check,
          notes,
          c.nts,
          meta.tolerance,
        );
        if (
          meta.comparisons.some((x) => x.calibration === c.id && x.conflict)
        ) {
          updated.scale = null;
          updated.conflicts.push("AB");
        }
        return { ...updated, id: c.id };
      }),
    [meta, v, notes],
  );
  const s = v.shapes[index]!,
    item = d.items[index]!,
    info = inspect(s, item);
  const desc = describe(
    v,
    { ...sheet, vector: { ...meta, calibrations: current } },
    s,
    links,
    item,
  );
  const nearby = desc.nearby;
  const factor = desc.calibration?.scale;
  const result = useMemo(
    () => (factor ? measure(v, s, item, factor) : undefined),
    [v, s, item, factor],
  );
  const valid =
    tol.trim() !== "" && Number.isFinite(+tol) && +tol >= 0 && +tol <= 5;
  const related = useMemo(
    () => connections(v, s, valid ? +tol : 0, d.items),
    [v, s, valid, tol, d],
  );
  const ab = a && b ? boxOf(a, b) : null;
  const line = ab && validScale(current, ab);
  const reading = line?.scale && a && b ? span(v, { a, b }) * line.scale : null;
  const known =
    a &&
    b &&
    span(v, { a, b }) > 0.01 &&
    label.trim() &&
    Number.isFinite(+value) &&
    +value > 0
      ? { a, b, metres: +value, source: label.trim() }
      : null;
  const names: Record<string, string> = {
    line: "خط",
    path: "مسار",
    compound: "مسار مركب",
    curve: "منحنى",
    circle: "دائرة مرشحة",
    arc: "قوس مرشح",
    rectangle: "مستطيل",
    polygon: "مضلع",
    connected: "اتصال",
    intersection: "تقاطع",
    gap: "فجوة",
    parallel: "توازٍ",
    duplicate: "تكرار",
    overlap: "تداخل",
    axis: "محور",
    dimension: "خط بُعد",
    symbol: "رمز",
    pattern: "تهشير",
    pending: "بانتظار المراجعة",
    rejected: "مرفوض",
    reviewed: "تمت المراجعة",
  };
  const term = (key: string) => t(names[key] ?? key, key);
  function update(changes: Partial<Profile>) {
    save({ ...meta, ...changes });
  }
  function calibrateArea() {
    if (!known || !valid || !verified) return;
    try {
      const c = calibrate(
        v,
        area,
        ref ?? known,
        ref ? known : null,
        notes,
        false,
        +tol,
      );
      const prior = meta.calibrations.filter(
        (r) =>
          r.area.x !== area.x ||
          r.area.y !== area.y ||
          r.area.w !== area.w ||
          r.area.h !== area.h,
      );
      update({ calibrations: [...prior, c], tolerance: +tol });
    } catch {
      warn(
        t(
          "اختر نقطتين مختلفتين داخل النطاق لكل مرجع",
          "Use distinct points inside the area for each reference",
        ),
      );
    }
  }
  function find() {
    const i = pick(v, d, point);
    if (i < 0) {
      warn(t("لا مسار عند المؤشر", "No path at pin"));
      return;
    }
    warn("");
    select(i);
    toggle(true);
  }
  function choose(i: number) {
    if (i < 0 || i >= v.shapes.length || !Number.isInteger(i)) return;
    select(i);
    toggle(true);
    const box = d.items[i]!.bounds;
    const p = normalized(v, [
      (box.x + box.right) / 2,
      (box.y + box.bottom) / 2,
    ]);
    locate({
      x: Math.min(1, Math.max(0, p.x)),
      y: Math.min(1, Math.max(0, p.y)),
    });
  }
  return (
    <>
      <p>
        {t(
          "مسارات أولية للمراجعة فقط. انقر على اللوحة ثم اختر المسار عند المؤشر. لا تُرحّل هذه القياسات إلى جدول الكميات.",
          "Preliminary paths only. Click the drawing then pick the path at the pin. These measurements cannot transfer to BOQ.",
        )}
      </p>
      <div className="planBar">
        <label>
          <input
            type="checkbox"
            checked={on}
            onChange={(e) => toggle(e.target.checked)}
          />
          {t("إظهار الطبقة", "Show overlay")}
        </label>
        <button onClick={find}>{t("المسار عند المؤشر", "Pick at pin")}</button>
        <label>
          {t("مسار", "Path")} / {v.shapes.length}
          <input
            type="number"
            min={1}
            max={v.shapes.length}
            value={index + 1}
            onChange={(e) => choose(+e.target.value - 1)}
          />
        </label>
        <strong>
          {term(info.kind)} · {term(desc.review)}
        </strong>
        <bdi>
          {s.stroke ?? "—"} · {s.width} · {s.fill ?? "—"} ·{" "}
          {s.dash.length ? "┄ " + s.dash.join(" ") : "─"}
        </bdi>
        <span>
          {t("مرشحات", "Candidates")} ·{" "}
          {desc.candidates.map(term).join(" / ") || "—"}
        </span>
        {["reviewed", "rejected", "pending"].map((k) => (
          <button
            key={k}
            onClick={() => {
              const reviews = { ...meta.reviews };
              if (k === "pending") delete reviews[s.id];
              else reviews[s.id] = k as "reviewed" | "rejected";
              update({ reviews });
            }}
          >
            {term(k)}
          </button>
        ))}
      </div>
      <details>
        <summary>
          {t("الاتصالات والأدلة القريبة", "Connections and nearby evidence")} ·{" "}
          {nearby.length}
        </summary>
        <div className="planBar">
          {Object.entries(related.counts).map(([key, n]) => (
            <span key={key}>
              {term(key)} {n}
            </span>
          ))}
          {related.loop && (
            <strong>{t("حلقة متصلة مرشحة", "Candidate loop")}</strong>
          )}
          {related.partial && t("فحص جزئي", "Partial inspection")}
          <span>
            {t("عمليات الرسم المتطابقة", "Identical paint operations")}{" "}
            {s.operators.length} · {desc.region}
          </span>
        </div>
        <div style={{ maxHeight: "10rem", overflow: "auto" }}>
          {nearby.slice(0, 100).map((m, i) => (
            <button key={i} onClick={() => locate(m)}>
              {m.origin} · {m.text} ↗
            </button>
          ))}
        </div>
      </details>
      <details open>
        <summary>
          {t("المعايرة والقياس الأولي", "Calibration and preliminary measures")}
        </summary>
        <p>
          {t(
            "سجّل النقطتين من المؤشر. لتخصيص النطاق اختر زاويتين متقابلتين أولاً ثم سجّل نقطتي مسافة معلومة. السماحية بنقاط PDF ولا تدمج الخطوط.",
            "Record pins A and B. For a region, first set opposite corners then record a known distance. Tolerance in PDF points never joins lines.",
          )}
        </p>
        <div className="planBar">
          <button
            onClick={() => {
              setA(point);
              verify(false);
            }}
          >
            {t("تسجيل", "Record")} A {a ? "✓" : ""}
          </button>
          <button
            onClick={() => {
              setB(point);
              verify(false);
            }}
          >
            {t("تسجيل", "Record")} B {b ? "✓" : ""}
          </button>
          <button
            disabled={!ab?.w || !ab.h}
            onClick={() => {
              if (ab) {
                scope(ab);
                setA(undefined);
                setB(undefined);
                setRef(undefined);
                verify(false);
              }
            }}
          >
            {t("تحديد النطاق من النقطتين", "Area from pins")}
          </button>
          {region && (
            <button
              onClick={() => {
                scope(region);
                setRef(undefined);
                verify(false);
              }}
            >
              {t("نطاق التحليل البصري", "Vision region")}
            </button>
          )}
          <button
            onClick={() => {
              scope(undefined);
              setRef(undefined);
              verify(false);
            }}
          >
            {t("كامل الصفحة", "Whole page")}
          </button>
          <strong>
            {custom
              ? t("نطاق مخصص", "Custom area")
              : t("كامل الصفحة", "Whole page")}
          </strong>
          <label>
            {t("السماحية pt", "Tolerance pt")}
            <input
              type="number"
              min="0"
              max="5"
              step="any"
              value={tol}
              onChange={(e) => tolerance(e.target.value)}
            />
          </label>
        </div>
        <div className="planBar">
          <label>
            {t("المسافة الموثقة (م)", "Known distance (m)")}
            <input
              type="number"
              min="0"
              step="any"
              value={value}
              onChange={(e) => {
                input(e.target.value);
                verify(false);
              }}
            />
          </label>
          <label>
            {t("مصدر البعد المكتوب", "Dimension source")}
            <input
              maxLength={1000}
              value={label}
              onChange={(e) => {
                name(e.target.value);
                verify(false);
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={verified}
              onChange={(e) => verify(e.target.checked)}
            />
            {t(
              "تحققت من المرجع والوحدة والنطاق",
              "Reference, unit and scope verified",
            )}
          </label>
          <button
            disabled={!known || !verified}
            onClick={() => {
              if (known) {
                setRef(known);
                setA(undefined);
                setB(undefined);
                input("");
                name("");
                verify(false);
              }
            }}
          >
            {t(
              "تثبيت المرجع وتحديد بُعد تحقق ثانٍ",
              "Keep reference and add second check",
            )}
          </button>
          {ref && (
            <span>
              {ref.metres} m · {ref.source}
            </span>
          )}
          <button
            disabled={!known || !verified || !valid}
            onClick={calibrateArea}
          >
            {t("حفظ معايرة النطاق", "Save area calibration")}
          </button>
        </div>
        <details>
          <summary>
            {t(
              "ربط بُعد مكتوب بمصدره بعد المراجعة",
              "Link a written dimension after review",
            )}
          </summary>
          <div style={{ maxHeight: "10rem", overflow: "auto" }}>
            {links
              .filter((l) => writtenLength(l.text))
              .map((l, i) => (
                <button
                  key={i}
                  onClick={() => {
                    input(String(writtenLength(l.text)));
                    name(
                      (
                        l.origin +
                        " · " +
                        l.region +
                        " · " +
                        l.x +
                        "," +
                        l.y +
                        " · " +
                        l.text
                      ).slice(0, 1000),
                    );
                    verify(false);
                    locate(l);
                  }}
                >
                  {l.origin} · {l.text} {l.trusted ? "" : " ⚠"} ↗
                </button>
              ))}
          </div>
        </details>
        {notes.map((m, i) => (
          <button key={i} onClick={() => locate(m)}>
            {m.origin} · {m.region} · {m.text} ↗
          </button>
        ))}
        {current.map((c, i) => (
          <div className="planBar" key={c.id}>
            <button
              onClick={() => {
                scope(c.area);
                verify(false);
                setRef(undefined);
                locate(c.reference.a);
              }}
            >
              {t("نطاق", "Area")} {i + 1}
            </button>
            <bdi>
              {c.reference.source} · {c.reference.metres} m ·{" "}
              {c.nts
                ? "NTS"
                : c.scale
                  ? fmt(c.scale) + " m/pt"
                  : t("تعارض", "Conflict")}{" "}
              {c.conflicts.join(" / ")}
            </bdi>
            <button
              onClick={() =>
                update({
                  calibrations: meta.calibrations.filter((r) => r.id !== c.id),
                })
              }
            >
              {t("إزالة المعايرة", "Remove calibration")}
            </button>
          </div>
        ))}
        {problem && <p role="alert">{problem}</p>}
        <div className="planBar">
          {reading != null && <bdi>AB ≈ {fmt(reading)} m</bdi>}
          {result && desc.review !== "rejected" ? (
            <>
              <strong>
                {result.closed
                  ? t("المحيط", "Perimeter")
                  : t("الطول", "Length")}{" "}
                ≈ {fmt(result.length)} m
              </strong>
              {result.area != null && (
                <span>
                  {t("المساحة", "Area")} ≈ {fmt(result.area)} m² ·{" "}
                  {t("فتحات", "Holes")} {result.holes}
                </span>
              )}
              {result.radius != null && <bdi>R ≈ {fmt(result.radius)} m</bdi>}
              <bdi>{result.angles.map((n) => fmt(n) + "°").join(" · ")}</bdi>
            </>
          ) : (
            t(
              "القياس محجوب حتى صلاحية الشكل ومعايرة نطاق واحد بلا تعارض أو قص غير محسوم.",
              "Measurement requires valid geometry, one verified scale and unambiguous clipping.",
            )
          )}
          {line && known && reading != null && verified && (
            <button
              onClick={() =>
                update({
                  comparisons: [
                    ...meta.comparisons,
                    {
                      shape: s.id,
                      calibration: line.id,
                      reference: known,
                      derived: reading,
                      conflict:
                        Math.abs(reading - known.metres) >
                        (meta.tolerance + 1e-8) * line.scale!,
                    },
                  ],
                })
              }
            >
              {t(
                "تسجيل مقارنة AB بالبعد المكتوب",
                "Log AB vs written dimension",
              )}
            </button>
          )}
        </div>
        {meta.comparisons.map((c, i) => (
          <p key={i}>
            {c.conflict ? t("تعارض", "Conflict") : t("توافق", "Match")} ·{" "}
            {c.reference.source} · {c.reference.metres} m ↔ {fmt(c.derived)} m
          </p>
        ))}
      </details>
      {on && host && (
        <Overlay
          host={host}
          v={v}
          d={d}
          index={index}
          area={area}
          points={[a, b].filter((p): p is Pin => !!p)}
        />
      )}
    </>
  );
}
