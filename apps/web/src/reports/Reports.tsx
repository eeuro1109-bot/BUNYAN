import { useEffect, useState, useSyncExternalStore } from "react";
import { boq } from "../boq/store.ts";
import { download, workbook } from "../boq/export.ts";
import type { Translate } from "../preferences.tsx";
import { records, type RecordSet } from "../drawings/archive.ts";
import { report } from "./engine.ts";
import "../drawings/style.css";
export default function Reports({ t }: { t: Translate }) {
  useSyncExternalStore(boq.subscribe, boq.revision);
  const [archive, set] = useState<RecordSet[]>(),
    [error, warn] = useState(false),
    [notes, edit] = useState(
      () => localStorage.getItem("bunyan.engineering.notes") ?? "",
    );
  useEffect(() => {
    void records(true)
      .then(set)
      .catch(() => warn(true));
  }, []);
  const sheets = archive ? report(t, archive, notes) : [];
  return (
    <div className="plans engineeringReport">
      <div className="card planBar noPrint">
        <a href="#/">{t("الرئيسية", "Home")}</a>
        <a href="#/drawings">{t("المخططات", "Drawings")}</a>
        <a href="#/boq">{t("جدول الكميات", "BOQ")}</a>
        <button
          data-variant="primary"
          disabled={!archive}
          onClick={() => window.print()}
        >
          {t("طباعة أو حفظ PDF", "Print or save PDF")}
        </button>
        <button
          disabled={!archive}
          onClick={() =>
            download(
              "xlsx",
              workbook(sheets, t("ar", "en") === "ar"),
              "BUNYAN-Report",
            )
          }
        >
          Excel
        </button>
      </div>
      <details className="card noPrint">
        <summary>
          {t("تحرير بيانات التقرير والملخص", "Edit report details and notes")}
        </summary>
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            const { notes, ...meta } = Object.fromEntries(
              new FormData(ev.currentTarget),
            );
            try {
              boq.configure(meta);
              localStorage.setItem("bunyan.engineering.notes", String(notes));
              edit(String(notes));
              warn(false);
            } catch {
              warn(true);
            }
          }}
        >
          <div className="planGrid">
            {(["project", "client", "date", "report"] as const).map((k, i) => (
              <label key={k}>
                {t(["المشروع", "الجهة", "التاريخ", "رقم التقرير"][i]!, k)}
                <input name={k} defaultValue={boq.settings[k]} />
              </label>
            ))}
          </div>
          <label>
            {t("ملخص المهندس", "Engineer notes")}
            <textarea name="notes" defaultValue={notes} />
          </label>
          <button>{t("حفظ", "Save")}</button>
        </form>
      </details>
      {error ? (
        <p role="alert">
          {t("تعذر الوصول إلى التخزين المحلي", "Local storage error")}
        </p>
      ) : (
        !archive && <p role="status">{t("جارٍ التحميل", "Loading")}</p>
      )}
      {sheets.map(({ name, rows }) => (
        <section className="card" key={name}>
          <h2>{name}</h2>
          {rows.length < 2 ? (
            <p>{t("لا توجد سجلات", "No records")}</p>
          ) : (
            <div className="planScroll">
              <table>
                <thead>
                  <tr>
                    {rows[0]?.map((c, i) => (
                      <th key={i}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(1).map((r, j) => (
                    <tr key={j}>
                      {r.map((c, i) => (
                        <td dir="auto" key={i}>
                          {c == null || c === "" ? "—" : c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
