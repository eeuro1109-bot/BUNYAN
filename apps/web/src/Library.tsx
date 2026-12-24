import { earthRoutes } from "./earth-routes.ts";
import { useState, useRef, useLayoutEffect } from "react";
import {
  earthworksDivision,
  concreteWorks,
  masonryWorks,
  type Category,
  type Item,
} from "@bunyan/boq-library";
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
import { foundationCategory, library, type Editor } from "./library/catalog.ts";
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
            "تُحفظ إضافات المكتبة محلياً في نطاق العمل الحالي.",
            "Additions are saved locally in the active workspace.",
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
          {current?.id === earthworksDivision.id &&
            earthRoutes.map((r) => (
              <a href={"#" + r.path} key={r.path} className="card">
                <Layers /> {t(r.label[0], r.label[1])} <ChevronRight />
              </a>
            ))}
          {current?.id === earthworksDivision.id && (
            <a href="#/takeoff" className="card">
              <Layers />{" "}
              {t(
                "تنظيف الموقع وإزالة المخلفات والغطاء النباتي",
                "Site Clearing & Grubbing",
              )}{" "}
              <ChevronRight />
            </a>
          )}
          {current?.id === masonryWorks.categoryId && (
            <a className="card" href="#/takeoff/masonry">
              <Layers />
              {t(
                "حاسبة الطابوق والكتل البنائية · " +
                  masonryWorks.items.length +
                  " بنود",
                "Masonry calculator · " + masonryWorks.items.length + " items",
              )}
              <ChevronRight />
            </a>
          )}
          {current?.id === foundationCategory.id && (
            <a className="card" href="#/takeoff/ancillary">
              <Layers />
              {t("أعمال الأسس التكميلية والفحوصات", "Foundation works and tests")}
              <ChevronRight />
            </a>
          )}
          {current?.id === foundationCategory.id && (
            <a className="card" href="#/takeoff/piles">
              <Layers />
              {t("الأسس العميقة والركائز", "Deep foundations and piles")}
              <ChevronRight />
            </a>
          )}
          {current?.id === foundationCategory.id && (
            <a className="card" href="#/takeoff/foundations">
              <Layers />
              {t("حصر الأسس السطحية", "Shallow foundation takeoff")}
              <ChevronRight />
            </a>
          )}
          {current?.id === concreteWorks.categoryId && (
            <a className="card" href="#/takeoff/concrete">
              <Layers />{" "}
              {t(
                "حاسبة الأعمال الخرسانية · " +
                  concreteWorks.items.length +
                  " بنداً",
                "Concrete calculator · " +
                  concreteWorks.items.length +
                  " items",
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
            (![concreteWorks.categoryId, masonryWorks.categoryId].some(
              (id) => id === current.id,
            ) ||
              items.length > 0) && (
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
