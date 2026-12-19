import { useState } from "react";
import type { Translate } from "../../preferences.tsx";
import type { Element, Position } from "../schema.ts";
import type { Sheet } from "../vector/model.ts";
import { categories, choices } from "../bridge.ts";
import { label } from "../labels.ts";
import { readAliases, writeAliases } from "./catalog.ts";
import { caption, targetName } from "./labels.ts";
import type { Alias } from "./model.ts";
export function ClassificationPanel({
  project,
  sheet,
  t,
  refresh,
}: {
  project: string;
  sheet: Sheet;
  t: Translate;
  refresh: () => void;
}) {
  const [list, update] = useState(() => readAliases(project)),
    [cat, choose] = useState(""),
    [error, warn] = useState(false);
  const totals = new Map<string, number>();
  for (const k of [
    ...(sheet.information?.pdf ?? []),
    ...(sheet.information?.ocr ?? []),
  ])
    totals.set(k, (totals.get(k) ?? 0) + 1);
  function save(next: Alias[]) {
    try {
      writeAliases(project, next);
      update(next);
      warn(false);
      refresh();
    } catch {
      warn(true);
    }
  }
  return (
    <details className="card">
      <summary>
        {t(
          "تصنيف المعلومات وقاموس المشروع",
          "Information and project dictionary",
        )}{" "}
        · {list.length}
      </summary>
      <p>
        {t(
          "سجلات نصية في الصفحة، وليست كميات تنفيذ.",
          "Text records on this page, not measured quantities.",
        )}
      </p>
      <div className="planBar">
        {[...totals].map(([k, n]) => (
          <span key={k}>
            {caption(k, t)} · {n}
          </span>
        ))}
      </div>
      <p>
        {t(
          "اربط رمزاً أو مصطلحاً بباب أو بند. اترك السياق فارغاً لتطبيقه على المشروع الحالي كله. تُراجع الاقتراحات في الملف المفتوح فقط ولا تتغير الاعتمادات.",
          "Map a code or term to a division or item. Blank scope applies across this project. Refresh updates pending suggestions in the open drawing only.",
        )}
      </p>
      <form
        className="planBar"
        onSubmit={(ev) => {
          ev.preventDefault();
          const f = new FormData(ev.currentTarget);
          const alias = {
            term: String(f.get("term")).trim(),
            scope: String(f.get("scope")).trim(),
            category_id: cat,
            library_item_id: String(f.get("item") || "") || null,
          };
          if (!list.some((v) => JSON.stringify(v) === JSON.stringify(alias)))
            save([...list, alias]);
        }}
      >
        <label>
          {t("الرمز أو المصطلح", "Code or term")}
          <input name="term" maxLength={100} required />
        </label>
        <label>
          {t("سياق اللوحة أو الطابق", "Sheet context or floor")}
          <input name="scope" maxLength={100} />
        </label>
        <label>
          {t("باب القاموس", "Dictionary division")}
          <select value={cat} required onChange={(e) => choose(e.target.value)}>
            <option value="">—</option>
            {categories().map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {t(c.name.ar, c.name.en)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("بند القاموس", "Dictionary item")}
          <select name="item" key={cat}>
            <option value="">—</option>
            {cat &&
              choices(cat).map((i) => (
                <option key={i.id} value={i.id}>
                  {t(i.ar, i.en)}
                </option>
              ))}
          </select>
        </label>
        <button type="submit">{t("حفظ الربط", "Save mapping")}</button>
      </form>
      {error && (
        <p role="alert">
          {t(
            "تعذّر حفظ القاموس. تحقق من المدخلات والتخزين.",
            "Check mapping and browser storage.",
          )}
        </p>
      )}
      {list.map((v, i) => (
        <div className="planBar" key={i}>
          <bdi>
            {v.term} · {v.scope} → {targetName(v, t)}
          </bdi>
          <button onClick={() => save(list.filter((_, j) => j !== i))}>
            {t("إزالة الربط", "Remove mapping")}
          </button>
        </div>
      ))}
      <button onClick={refresh}>
        {t("إعادة تصنيف السجلات المعلّقة", "Reclassify pending records")}
      </button>
    </details>
  );
}
export function Decision({
  e,
  t,
  jump,
  edit,
}: {
  e: Element;
  t: Translate;
  jump: (p: Position) => void;
  edit: (e: Element) => void;
}) {
  const c = e.classification;
  if (!c) return null;
  return (
    <details>
      <summary>
        {caption(c.status, t)}{" "}
        {c.score !== null && " · " + Math.round(100 * c.score) + "%"}
      </summary>
      <small>
        {t("درجة ترجيح تقريبية للمراجعة", "Heuristic review score")} ·{" "}
        {c.reasons.map((r) => caption(r, t)).join(" · ")}
      </small>
      <p>{[c.discipline, c.type, c.subtype].filter(Boolean).join(" / ")}</p>
      {c.required_geometry.length > 0 && (
        <p>
          {t("متطلبات الحصر", "Required inputs")} ·{" "}
          {c.required_geometry.map((k) => label(k, t)).join(" · ")}
        </p>
      )}
      {c.calculation_settings.length > 0 && (
        <p>
          {t("إعدادات الحاسبة", "Calculator settings")} ·{" "}
          {c.calculation_settings.map((k) => label(k, t)).join(" · ")}
        </p>
      )}
      {c.alternatives.map((v, i) => (
        <div key={i}>
          <button
            disabled={e.calculation_status === "transferred"}
            onClick={() => {
              const p = e.source_references[0]!;
              jump(p);
              edit({
                ...e,
                category_id: v.category_id,
                library_item_id: v.library_item_id,
                field_evidence: [
                  ...e.field_evidence.slice(-498),
                  ...["category_id", "library_item_id"].map((field) => ({
                    ...p,
                    field,
                    origin: "manual" as const,
                    method: "manual" as const,
                    quote: targetName(v, t).slice(0, 3000),
                  })),
                ],
              });
            }}
          >
            {targetName(v, t)} · {v.term} · {Math.round(100 * v.score)}%
          </button>
        </div>
      ))}
      {c.evidence.map((p, i) => (
        <div key={i}>
          <button onClick={() => jump(p)}>
            {caption(p.source, t)} · {caption(p.role, t)} · {p.quote} ↗ {p.page}
          </button>
        </div>
      ))}
    </details>
  );
}
