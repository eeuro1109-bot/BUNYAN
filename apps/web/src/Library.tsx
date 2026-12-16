import { useState, useRef, useLayoutEffect } from "react";
import type { Category, Item } from "@bunyan/boq-library";
import { units } from "@bunyan/units";
import {
  Button,
  Card,
  ChevronRight,
  Plus,
  LibraryBig,
  FolderOpen,
  Layers,
} from "@bunyan/ui";
import type { Translate } from "./preferences.tsx";
import { library, type Editor } from "./library/catalog.ts";
import LibraryEditor, { modeLabel, statusLabel } from "./library/Editor.tsx";
import "./library/library.css";

type Props = { t: Translate; locale: "ar" | "en" };
function Entry({
  latest,
  t,
  locale,
  revise,
}: Props & { latest: Item; revise: () => void }) {
  const [version, setVersion] = useState(latest.version);
  const item = library.getItem(latest.id, version)!;
  const { measurement, calculation, reference } = item;
  const unknown = t("غير محدد", "Unspecified");
  return (
    <details className="card libItem">
      <summary>
        <bdi>{latest.code}</bdi> · {latest.name[locale]} ·{" "}
        {units[latest.unit].symbol[locale]} · v{latest.version}
      </summary>
      <div className="libActions">
        <label>
          {t("الإصدار", "Version")}
          <select
            value={version}
            onChange={(e) => setVersion(Number(e.target.value))}
          >
            {Array.from({ length: latest.version }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
        {version === latest.version && (
          <Button variant="outline" onClick={revise}>
            {t("إضافة إصدار", "New revision")}
          </Button>
        )}
      </div>
      <dl>
        {[
          [t("المعرّف", "ID"), item.id],
          [
            t("المصدر", "Origin"),
            item.origin === "custom"
              ? t("مخصص", "Custom")
              : t("المكتبة", "Library"),
          ],
          [t("الاسم", "Name"), item.name[locale]],
          [t("الوصف", "Description"), item.description[locale]],
          [
            t("الوحدة", "Unit"),
            units[item.unit].name[locale] + " · " + item.unit,
          ],
          [
            t("طريقة القياس", "Measurement"),
            measurement.method?.[locale] ?? unknown,
          ],
          [
            t("الاستقطاعات", "Deductions"),
            measurement.deductions?.[locale] ?? unknown,
          ],
          [
            t("مصدر القياس", "Measurement source"),
            measurement.source === "project"
              ? t("المشروع", "Project")
              : measurement.source === "reference"
                ? t("المرجع", "Reference")
                : unknown,
          ],
          [
            t("المرجع", "Reference"),
            [
              reference && t(reference.family, reference.id),
              reference?.number,
              reference?.edition,
              reference?.source,
              reference?.status === "verified" && reference.clause,
              statusLabel(item.referenceStatus, t),
            ]
              .filter(Boolean)
              .join(" · "),
          ],
          [t("الحساب", "Calculation"), modeLabel(calculation.mode, t)],
          [
            t("الربط", "Link"),
            calculation.link
              ? [
                  calculation.link.formulaId,
                  "v" + calculation.link.version,
                  calculation.link.output,
                  calculation.link.mapping,
                ].join(" · ")
              : "—",
          ],
        ].map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export default function Library({ t, locale }: Props) {
  const [path, setPath] = useState<Category[]>([]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const current = path.at(-1);
  const children = library.children(current?.id ?? null);
  const items = current ? library.items(current.id) : [];
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [path, editor]);
  return (
    <div className="lib">
      {current && (
        <div className="libPath">
          <Button
            variant="quiet"
            onClick={() => {
              setPath([]);
              setEditor(null);
            }}
          >
            {t("التصنيفات الرئيسية", "Main categories")}
          </Button>
          {path.slice(0, -1).map((p, i) => (
            <Button
              variant="quiet"
              key={p.id}
              onClick={() => {
                setPath(path.slice(0, i + 1));
                setEditor(null);
              }}
            >
              <ChevronRight />
              {p.name[locale]}
            </Button>
          ))}
        </div>
      )}
      <div className="libHead">
        <h2 ref={title} tabIndex={-1}>
          <LibraryBig />
          {current ? (
            <>
              <bdi>{current.code}</bdi>
              {current.name[locale]}
            </>
          ) : (
            t("التصنيفات الرئيسية", "Main categories")
          )}
          {!current && <span>{children.length}</span>}
        </h2>
        {current && !editor && (
          <div className="libActions">
            <Button
              variant="outline"
              onClick={() => setEditor({ kind: "category" })}
            >
              <Layers />
              {t("إضافة تصنيف فرعي", "Add subcategory")}
            </Button>
            <Button onClick={() => setEditor({ kind: "item" })}>
              <Plus />
              {t("إضافة بند مخصص", "Add custom item")}
            </Button>
          </div>
        )}
      </div>
      {current && (
        <p>
          {t(
            "الإضافات مؤقتة في هذه الصفحة وتُفقد عند إعادة تحميلها أو إغلاقها.",
            "Changes stay in memory and are lost when you reload or close this tab.",
          )}
        </p>
      )}
      {editor && current ? (
        <LibraryEditor
          editor={editor}
          parent={current}
          t={t}
          locale={locale}
          close={() => setEditor(null)}
        />
      ) : (
        <>
          {current?.code === "02" && (
            <>
              <a href="#/takeoff/compaction" className="card">
                <Layers />{" "}
                {t(
                  "حدل التربة والانتفاخ والانكماش",
                  "Soil compaction, swell & shrinkage",
                )}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/grading" className="card">
                <Layers />{" "}
                {t("تسوية الموقع والقطع والردم", "Site grading & cut and fill")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/subbase" className="card">
                <Layers />{" "}
                {t("الردم بالسبيس والحصى", "Subbase & gravel filling")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/imported" className="card">
                <Layers /> {t("الردم بالتربة المستوردة", "Imported fill")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/underfloor" className="card">
                <Layers /> {t("الردم تحت الأرضيات", "Underfloor backfilling")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/backfill" className="card">
                <Layers /> {t("الردم حول الأسس", "Foundation backfilling")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/rock" className="card">
                <Layers /> {t("الحفريات الصخرية", "Rock excavation")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/bulk" className="card">
                <Layers />{" "}
                {t("الحفريات العامة والكتلية", "General & bulk excavation")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/trench" className="card">
                <Layers />{" "}
                {t("حفريات الخنادق والأنابيب", "Trench & pipeline excavation")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/raft" className="card">
                <Layers />{" "}
                {t("حفريات الأسس الحصيرية", "Raft foundation excavation")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/strip" className="card">
                <Layers />{" "}
                {t("حفريات الأسس الشريطية", "Strip footing excavation")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/footings" className="card">
                <Layers />{" "}
                {t("حفريات الأسس المنفصلة", "Isolated footing excavation")}{" "}
                <ChevronRight />
              </a>
              <a href="#/takeoff/topsoil" className="card">
                <Layers /> {t("إزالة التربة السطحية", "Topsoil stripping")}{" "}
                <ChevronRight />
              </a>
            </>
          )}
          {current?.code === "02" && (
            <a href="#/takeoff" className="card">
              <Layers />{" "}
              {t(
                "تنظيف الموقع وإزالة المخلفات والغطاء النباتي",
                "Site Clearing & Grubbing",
              )}{" "}
              <ChevronRight />
            </a>
          )}
          {current?.code === "06" && (
            <a className="card" href="#/takeoff/masonry">
              <Layers />
              {t(
                "حاسبة الطابوق والكتل البنائية · 8 بنود",
                "Masonry calculator · 8 items",
              )}
              <ChevronRight />
            </a>
          )}
          {current?.code === "04" && (
            <a className="card" href="#/takeoff/concrete">
              <Layers />{" "}
              {t(
                "حاسبة الأعمال الخرسانية · 12 بنداً",
                "Concrete calculator · 12 items",
              )}{" "}
              <ChevronRight />
            </a>
          )}
          {current && children.length > 0 && (
            <h3>{t("التصنيفات الفرعية", "Subcategories")}</h3>
          )}
          <div className="libGrid">
            {children.map((c) => (
              <button
                key={c.id}
                data-code={c.code}
                onClick={() => setPath([...path, c])}
              >
                <bdi>{c.code}</bdi>
                {c.name[locale]}
                <ChevronRight />
              </button>
            ))}
          </div>
          {current &&
            (!["04", "06"].includes(current.code) || items.length > 0) && (
              <>
                <h3>
                  {t("البنود", "Items")} ({items.length})
                </h3>
                {items.length === 0 ? (
                  <Card className="card empty">
                    <FolderOpen />
                    <p>
                      {t(
                        "لا توجد بنود في هذا التصنيف بعد.",
                        "No items in this category yet.",
                      )}
                    </p>
                  </Card>
                ) : (
                  items.map((item) => (
                    <Entry
                      key={item.id + ":" + item.version}
                      latest={item}
                      t={t}
                      locale={locale}
                      revise={() => setEditor({ kind: "item", previous: item })}
                    />
                  ))
                )}
              </>
            )}
        </>
      )}
    </div>
  );
}
