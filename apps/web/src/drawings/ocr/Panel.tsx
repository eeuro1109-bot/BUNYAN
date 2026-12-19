import { useState } from "react";
import type { Translate } from "../../preferences.tsx";
import type { Analysis, Box, Position, OCRWord } from "../schema.ts";
import { envelope, type Options } from "./engine.ts";
import type { Point } from "./image.ts";

export default function OCRPanel({
  data,
  page,
  point,
  locate,
  start,
  save,
  t,
  status,
  area,
}: {
  data: Analysis;
  page: number;
  point: Position;
  locate: (b: Box) => void;
  start: (options?: Options) => void;
  save: (decisions: Map<number, OCRWord["review"]>) => void;
  t: Translate;
  status: string;
  area: Box | undefined;
}) {
  const [angle, rotate] = useState(""),
    [enhance, toggle] = useState(true),
    [points, set] = useState<Point[]>([]),
    [query, search] = useState(""),
    [offset, move] = useState(0),
    [changes, update] = useState(new Map<number, OCRWord["review"]>());
  const ocr = data.sheets?.find((s) => s.page === page)?.ocr,
    words = ocr?.words ?? [];
  const options = {
    rotation: angle === "" ? null : Number(angle),
    enhance,
    corners: [],
  };
  const rect = points.length ? envelope(points) : area;
  const list = words
    .map((w, i) => ({ w, i }))
    .filter(
      ({ w }) =>
        [w.raw, w.normalized].some((x) =>
          x?.toLowerCase().includes(query.toLowerCase()),
        ) || !query,
    );
  const invalid =
    !Number.isFinite(options.rotation ?? 0) ||
    Math.abs(options.rotation ?? 0) > 360;
  return (
    <details className="card" open={!!ocr}>
      <summary>
        {t("التعرّف الضوئي المحلي", "Local OCR")} · Tesseract · {status}
      </summary>
      <p>
        {t(
          "عربي وإنجليزي على جهازك. القراءة النصية لا تثبت الأبعاد أو الكميات. راجع كل كلمات السطر قبل ربطه، ثم راجع العناصر قبل الاعتماد.",
          "Arabic and English on this device. OCR does not verify dimensions or quantities. Review all words in a line before linking, then review elements separately.",
        )}
      </p>
      <div className="planBar">
        <button onClick={() => start()}>
          {t("فحص توفر المحرك", "Check engine")}
        </button>
        <label>
          {t("تدوير °", "Rotate °")}{" "}
          <input
            type="number"
            min="-360"
            max="360"
            step="any"
            placeholder={t("ميل تلقائي", "Auto deskew")}
            value={angle}
            onChange={(e) => rotate(e.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={enhance}
            onChange={(e) => toggle(e.target.checked)}
          />
          {t("تحسين التباين والإضاءة", "Enhance contrast and lighting")}
        </label>
        <button
          disabled={invalid || !!changes.size}
          onClick={() => start(options)}
        >
          {t("فحص ذكي لكل الصفحات / استئناف", "Smart scan all / resume")}
        </button>
        <button
          disabled={invalid || !!changes.size}
          onClick={() => start({ ...options, page })}
        >
          {t("إعادة قراءة الصفحة", "Reread page")}
        </button>
      </div>
      <details>
        <summary>
          {t(
            "قراءة منطقة أو تصحيح المنظور",
            "Region or perspective correction",
          )}
        </summary>
        <p>
          {t(
            "حدّد منطقة من التحليل البصري، أو انقر على اللوحة ثم سجّل المؤشر لكل زاوية. استخدم زاويتين متقابلتين للقص، أو أربعاً بدءاً من أعلى اليسار باتجاه الساعة لتصحيح المنظور. للنص العمودي اختر دوران 90 أو ‎−90 درجة.",
            "Use a vision region or click the sheet and record each corner. Use two opposite corners for a crop, or four clockwise from top left for perspective. Rotate ±90° for vertical text.",
          )}
        </p>
        <div className="planBar">
          <button
            disabled={points.length >= 4}
            onClick={() => set([...points, { x: point.x, y: point.y }])}
          >
            {t("تسجيل المؤشر", "Record corner")} · {points.length}/4
          </button>
          {points.map((p, i) => (
            <bdi key={i}>
              {(100 * p.x).toFixed(1)}%, {(100 * p.y).toFixed(1)}%
            </bdi>
          ))}
          <button onClick={() => set([])}>
            {t("إعادة التحديد", "Reset selection")}
          </button>
          {rect &&
            rect.w > 0.0001 &&
            rect.h > 0.0001 &&
            [0, 2, 4].includes(points.length) && (
              <>
                <button onClick={() => locate(rect)}>
                  {t("عرض الحدود", "Show bounds")}
                </button>
                <button
                  disabled={invalid || !!changes.size}
                  onClick={() =>
                    start({
                      ...options,
                      page,
                      region: rect,
                      corners: points.length === 4 ? points : [],
                    })
                  }
                >
                  {t("إعادة قراءة المنطقة", "Reread region")}
                </button>
              </>
            )}
        </div>
      </details>
      {ocr && (
        <>
          <div className="planBar">
            <b>
              {t("نصوص الصفحة", "Page tokens")} · {words.length}
            </b>
            {!words.length && (
              <span>
                {ocr.regions.every((r) => r.state === "skipped")
                  ? t(
                      "تخطّى الفحص المناطق المقروءة أو الفارغة",
                      "Readable or blank regions skipped",
                    )
                  : t("لم يتعرف المحرك على نص", "No text recognized")}
              </span>
            )}
            <input
              aria-label={t("بحث OCR", "OCR search")}
              placeholder="Ø ± × ° ² ³"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                move(0);
              }}
            />
            <button disabled={!offset} onClick={() => move(offset - 50)}>
              ‹
            </button>
            <bdi>
              {Math.min(list.length, offset + 50)} / {list.length}
            </bdi>
            <button
              disabled={offset + 50 >= list.length}
              onClick={() => move(offset + 50)}
            >
              ›
            </button>
            <button
              onClick={() => {
                const next = new Map(changes);
                for (const { w, i } of list.slice(offset, offset + 50))
                  if (
                    w.normalized &&
                    (w.confidence ?? 0) >= 0.8 &&
                    !w.conflict &&
                    (next.get(i) ?? w.review) === "pending"
                  )
                    next.set(i, "confirmed");
                update(next);
              }}
            >
              {t(
                "تأكيد الظاهر بعد المراجعة (≥ 80% بلا تعارض)",
                "Confirm reviewed visible words (≥ 80%, no conflict)",
              )}
            </button>
            <button disabled={!changes.size} onClick={() => save(changes)}>
              {t(
                "حفظ المراجعة وربط النصوص المؤكدة",
                "Save review and link confirmed text",
              )}{" "}
              ({changes.size})
            </button>
            <button disabled={!changes.size} onClick={() => update(new Map())}>
              {t("إلغاء التغييرات", "Discard changes")}
            </button>
          </div>
          <div style={{ maxHeight: "18rem", overflow: "auto" }}>
            {list.slice(offset, offset + 50).map(({ w, i }) => {
              const state = changes.get(i) ?? w.review;
              return (
                <div key={i} className="planBar">
                  <button onClick={() => locate(w.box)}>
                    <bdi dir={w.direction}>{w.raw ?? "—"}</bdi> ↗{" "}
                    {w.raw !== w.normalized && <bdi>{w.normalized}</bdi>}
                  </button>
                  <small>
                    {w.region_id.startsWith("R")
                      ? t("تحديد يدوي", "Selection")
                      : w.region_id}{" "}
                    · {t("سطر", "Line")} {w.line} · {w.angle}° ·{" "}
                    {w.confidence === null
                      ? "—"
                      : Math.round(w.confidence * 100) + "%"}{" "}
                    {(w.confidence ?? 0) < 0.8 &&
                      t(
                        "⚠ ثقة منخفضة أو مجهولة",
                        "⚠ Low or unknown confidence",
                      )}
                  </small>
                  {w.conflict && (
                    <strong>
                      {t("تعارض", "Conflict")} · <bdi>{w.conflict}</bdi>
                    </strong>
                  )}
                  <label>
                    {t("مراجعة النص", "Transcription")}{" "}
                    <select
                      value={state}
                      onChange={(e) =>
                        update(
                          new Map(changes).set(
                            i,
                            e.target.value as OCRWord["review"],
                          ),
                        )
                      }
                    >
                      <option value="pending">
                        {t("بانتظار المراجعة", "Pending")}
                      </option>
                      <option value="confirmed" disabled={!w.normalized}>
                        {t("تأكيد النص", "Confirmed")}
                      </option>
                      <option value="rejected">{t("مرفوض", "Rejected")}</option>
                    </select>
                  </label>
                </div>
              );
            })}
          </div>
        </>
      )}
    </details>
  );
}
