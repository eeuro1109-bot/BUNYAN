import { spatialFor } from "../drawings/archive.ts";
import type { Spatial } from "../drawings/spatial/model.ts";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { boq } from "../boq/store.ts";
import { download, workbook } from "../boq/export.ts";
import type { Translate } from "../preferences.tsx";
import {
  records,
  sessions,
  activeKey,
  notesKey,
  signalKey,
  type Session,
  type RecordSet,
} from "../drawings/archive.ts";
import { registry } from "../drawings/validation/registry.ts";
import { report, type ReportMode } from "./engine.ts";
import "../drawings/style.css";
export default function Reports({ t }: { t: Translate }) {
  const rules = useSyncExternalStore(registry.subscribe, registry.revision);
  const revision = useSyncExternalStore(boq.subscribe, boq.revision);
  const [kind, setKind] = useState<ReportMode>("executive");
  const [hidden, hide] = useState<string[]>([]);
  const names = {
    executive: t("التقرير التنفيذي المختصر", "Executive summary"),
    detailed: t("التقرير الهندسي التفصيلي", "Detailed engineering report"),
    audit: t("تقرير التدقيق الفني الكامل", "Full technical audit"),
  };
  const [archive, set] = useState<RecordSet[]>(),
    [error, warn] = useState(false),
    [options, setOptions] = useState<Session[]>([]),
    [session, pick] = useState(""),
    [selected, include] = useState<string[]>([]),
    [mode, scope] = useState<"project" | "selection">("project"),
    [notes, edit] = useState("");
  useEffect(() => {
    let ticket = 0;
    async function load() {
      const n = ++ticket;
      try {
        const sessionsList = await sessions(),
          versions = await records(true);
        if (n !== ticket) return;
        setOptions(sessionsList);
        const active = localStorage.getItem(activeKey);
        pick(
          (old) =>
            sessionsList.find((x) => x.id === (old || active))?.id ??
            sessionsList[0]?.id ??
            "",
        );
        set(versions);
      } catch {
        warn(true);
      }
    }
    const sync = (event: StorageEvent) => {
      if (event.key === signalKey) void load();
    };
    window.addEventListener("storage", sync);
    void load();
    return () => {
      ticket++;
      window.removeEventListener("storage", sync);
    };
  }, []);
  const files = [
    ...new Map(
      archive
        ?.filter((r) => r.session === session)
        .map((r) => [r.data.drawing.id, r.data.drawing.file_name]),
    ).entries(),
  ];
  const filtered = useMemo(
    () =>
      archive?.filter(
        (r) =>
          r.session === session &&
          (mode === "project" || selected.includes(r.data.drawing.id)),
      ),
    [archive, session, mode, selected],
  );
  const key = notesKey(session);
  useEffect(() => {
    edit(localStorage.getItem(key) ?? "");
  }, [key, archive]);
  const [spatial, setSpatial] = useState<Spatial>();
  useEffect(() => {
    let live = true;
    if (session)
      void spatialFor(session)
        .then((v) => {
          if (live) setSpatial(v);
        })
        .catch(() => warn(true));
    return () => {
      live = false;
    };
  }, [session, archive]);
  const ready = !!archive && (mode === "project" || !!filtered?.length);
  const available = useMemo(
    () =>
      ready
        ? report(
            t,
            filtered!,
            mode === "project" ? notes : "",
            mode === "project",
            session,
            archive!.filter((r) => r.session === session),
            spatial,
            kind,
          )
        : [],
    [
      ready,
      t,
      filtered,
      mode,
      notes,
      archive,
      session,
      spatial,
      kind,
      revision,
      rules,
    ],
  );
  const sheets = available.filter((x) => !hidden.includes(x.name));
  const signatures = t("التوقيعات", "Signatures");
  return (
    <div className="plans engineeringReport">
      <div className="card planBar noPrint">
        <a href="#/">{t("الرئيسية", "Home")}</a>
        <a href="#/drawings">{t("المخططات", "Drawings")}</a>
        <a href="#/boq">{t("جدول الكميات", "BOQ")}</a>
        <button
          data-variant="primary"
          disabled={!ready || !sheets.length}
          onClick={() => window.print()}
        >
          {t("طباعة أو حفظ PDF", "Print or save PDF")}
        </button>
        <button
          disabled={!ready || !sheets.length}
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
      <section className="card noPrint">
        <div className="planBar">
          <label>
            {t("نوع التقرير", "Report format")}
            <select
              value={kind}
              onChange={(ev) => {
                setKind(ev.target.value as ReportMode);
                hide([]);
              }}
            >
              {Object.entries(names).map(([value, name]) => (
                <option value={value} key={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("جلسة التحليل", "Analysis session")}
            <select
              value={session}
              onChange={(ev) => {
                pick(ev.target.value);
                include([]);
              }}
            >
              {options.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · {new Date(x.created).toLocaleString()}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("نطاق التقرير", "Report scope")}
            <select
              value={mode}
              onChange={(ev) => scope(ev.target.value as typeof mode)}
            >
              <option value="project">
                {t(
                  "المشروع مع الجلسة المختارة",
                  "Project with selected session",
                )}
              </option>
              <option value="selection">
                {t("مخططات محددة فقط", "Selected drawings only")}
              </option>
            </select>
          </label>
          {mode === "selection" &&
            files.map(([id, name]) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={selected.includes(id)}
                  onChange={(ev) =>
                    include(
                      ev.target.checked
                        ? [...selected, id]
                        : selected.filter((x) => x !== id),
                    )
                  }
                />
                {name}
              </label>
            ))}
        </div>
        {ready && (
          <details>
            <summary>
              {t(
                "أقسام المعاينة والطباعة والتصدير",
                "Preview, print and export sections",
              )}{" "}
              ({sheets.length}/{available.length})
            </summary>
            <div className="planBar">
              <button onClick={() => hide([])}>
                {t("تحديد الكل", "Select all")}
              </button>
              <button onClick={() => hide(available.map((s) => s.name))}>
                {t("إلغاء التحديد", "Deselect all")}
              </button>
              {available.map(({ name }) => (
                <label key={name}>
                  <input
                    type="checkbox"
                    checked={!hidden.includes(name)}
                    onChange={(ev) =>
                      hide(
                        ev.target.checked
                          ? hidden.filter((v) => v !== name)
                          : [...hidden, name],
                      )
                    }
                  />
                  {name}
                </label>
              ))}
            </div>
          </details>
        )}
      </section>
      <header className="reportTitle">
        <strong>BUNYAN | بنيان</strong>
        <span>
          {names[kind]} · {boq.settings.project} · {boq.settings.report} ·{" "}
          {boq.settings.date}
        </span>
      </header>
      <details key={key + notes} className="card noPrint">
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
              localStorage.setItem(key, String(notes));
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
      {!ready && archive && (
        <p>{t("اختر مخططاً لعرض التقرير", "Choose at least one drawing")}</p>
      )}
      {sheets
        .filter((s) => s.name !== signatures)
        .map(({ name, rows }) => (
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
                      <tr
                        key={j}
                        className={
                          r.some((c) => typeof c === "string" && c.length > 450)
                            ? "longRow"
                            : undefined
                        }
                      >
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
      {sheets.some((s) => s.name === signatures) && (
        <footer className="signatures">
          <span>{t("إعداد", "Prepared by")} ....................</span>
          <span>{t("مراجعة", "Checked by")} ....................</span>
          <span>
            {t("التوقيع والتاريخ", "Signature and date")} ....................
          </span>
        </footer>
      )}
    </div>
  );
}
