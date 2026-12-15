import { useState, useLayoutEffect, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Mark, usePreferences } from "./preferences.tsx";
import {
  Button,
  Card,
  Status,
  Field,
  DataTable,
  Palette,
  Type,
  LayoutGrid,
  Blocks,
  Shapes,
  Globe,
  Moon,
  Sun,
  ArrowUpLeft,
  ArrowUpRight,
  Search,
  Download,
  Copy,
  Layers,
  Ruler,
  Box,
  Compass,
  PenTool,
  Building2,
  Grid3X3,
  FileText,
  Calculator,
  SquareStack,
  Move,
  Table2,
  Check,
  Plus,
} from "@bunyan/ui";
import "@bunyan/ui/style.css";
import "./page.css";
import { Blueprint } from "./Blueprint.tsx";

const symbols = {
  Layers,
  Ruler,
  Box,
  Compass,
  PenTool,
  Building2,
  Grid3X3,
  FileText,
  Calculator,
  SquareStack,
  Move,
  Table2,
  Search,
  Download,
  Copy,
  Plus,
};
const tones = ["success", "warning", "error", "info"] as const;
const families = ["teal", "navy", "slate"];
const navigation = [LayoutGrid, Palette, Type, Blocks, Shapes];
const tokens = getComputedStyle(document.documentElement);
function App() {
  const { locale, setLocale, ar, t, dark, setDark, themeLabel } =
    usePreferences();
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(id);
  }, [notice]);
  const title = t("نظام التصميم", "Design system");
  const tabs = tabsFor(ar);
  const Arrow = ar ? ArrowUpLeft : ArrowUpRight;
  const states = ar
    ? ["معتمد", "قيد المراجعة", "مرفوض", "مسودة"]
    : ["Approved", "In review", "Rejected", "Draft"];
  useLayoutEffect(() => {
    document.title = t("بنيان", "BUNYAN") + " | " + title;
  }, [title]);
  function go(index: number) {
    setPage(index);
    setNotice("");
    document.getElementById("nav-" + index)?.focus({ preventScroll: true });
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(t("تم النسخ ", "Copied ") + value);
    } catch {
      setNotice(t("انسخ يدوياً ", "Copy manually ") + value);
    }
  }
  function heading(index: number, label: string) {
    const Icon = navigation[index]!;
    return (
      <div className="row heading">
        <span className="tile">
          <Icon />
        </span>
        <h2>{label}</h2>
        {page === 0 && (
          <button
            className="link"
            onClick={() => go(index)}
            aria-label={t("عرض", "View") + " " + label}
          >
            {t("عرض الكل", "View all")}
            <Arrow />
          </button>
        )}
      </div>
    );
  }
  const data = [
    ["BOQ-001", t("خرسانة القواعد", "Footing concrete"), "m³", "1,250.00"],
    ["BOQ-002", t("حديد التسليح", "Reinforcement steel"), "kg", "8,420.50"],
    ["BOQ-003", t("أعمال المباني", "Masonry"), "m²", "345.25"],
    ["BOQ-004", t("العزل المائي", "Waterproofing"), "m²", "975.00"],
  ].filter((row) =>
    row.join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <header>
        <div className="wrap row">
          <div className="brand row">
            <Mark />
            {t("بنيان", "BUNYAN")}
          </div>
          <span className="separator" />
          <span className="context">
            {t("دليل الهوية البصرية", "Visual identity guide")}
          </span>
          <Button
            variant="quiet"
            className="lang"
            onClick={() => {
              setLocale(ar ? "en" : "ar");
              setNotice("");
              setQuery("");
            }}
          >
            <Globe />
            <span lang={ar ? "en" : "ar"}>{t("English", "العربية")}</span>
          </Button>
          <Button
            variant="quiet"
            className="mode"
            aria-label={themeLabel}
            title={themeLabel}
            onClick={() => setDark(!dark)}
          >
            {dark ? <Sun /> : <Moon />}
          </Button>
        </div>
      </header>
      <main className="wrap">
        <div className="hero">
          <Blueprint />
          <div className="intro">
            <div className="eyebrow row">
              <span /> <bdi>BUNYAN DESIGN SYSTEM</bdi>
            </div>
            <h1>{title}</h1>
            <p>
              {t(
                "المرجع الموحّد للألوان والخطوط ومكوّنات واجهات بنيان.",
                "A shared guide to BUNYAN colors, typography and interface components.",
              )}
            </p>
          </div>
        </div>
        <nav aria-label={title}>
          {navigation.map((Icon, i) => (
            <button
              id={"nav-" + i}
              key={i}
              aria-current={page === i ? "page" : undefined}
              onClick={() => go(i)}
            >
              <Icon />
              {tabs[i]}
            </button>
          ))}
        </nav>
        <div className={page ? "stack" : "overview"}>
          {(page === 0 || page === 1) && (
            <Card>
              {heading(1, t("لوحة الألوان", "Color palette"))}
              <div className="colors">
                {families.map((name, i) => {
                  const value = tokens
                    .getPropertyValue("--" + name)
                    .trim()
                    .toUpperCase();
                  const shades = tokens
                    .getPropertyValue("--" + name + "-scale")
                    .split(",");
                  return (
                    <div key={name}>
                      <button
                        className="swatch"
                        style={{ background: value }}
                        title={t("نسخ", "Copy") + " " + value}
                        onClick={() => copy(value)}
                      >
                        <Copy />
                        <span>
                          {
                            (ar
                              ? ["الأساسي", "الثانوي", "المحايد"]
                              : ["Primary", "Secondary", "Neutral"])[i]
                          }
                        </span>
                        <bdi>{value}</bdi>
                      </button>
                      <div className="scale" dir="ltr">
                        {shades.map((shade) => (
                          <button
                            key={shade}
                            aria-label={t("نسخ اللون ", "Copy color ") + shade}
                            style={{ background: shade }}
                            onClick={() => copy(shade.trim().toUpperCase())}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              {page === 1 && (
                <>
                  <h3>{t("ألوان الحالات", "Status colors")}</h3>
                  <div className="row flow">
                    {tones.map((tone, i) => (
                      <Status key={tone} tone={tone}>
                        {states[i]}
                      </Status>
                    ))}
                  </div>
                </>
              )}
            </Card>
          )}
          {(page === 0 || page === 2) && (
            <Card>
              {heading(2, t("الخطوط", "Typography"))}
              <div className="samples">
                <div lang="ar">
                  <b>أبج</b>
                  <span>IBM Plex Sans Arabic</span>
                </div>
                <div lang="en">
                  <b>Aa</b>
                  <span>Inter</span>
                </div>
              </div>
              <div className="numbers row">
                <span>{t("الأرقام", "Numerals")}</span>
                <bdi>0123456789</bdi>
              </div>
              {page === 2 &&
                ["display", "xl", "lg", "base", "sm", "xs"].map((size) => (
                  <p
                    key={size}
                    className="example"
                    style={{ fontSize: "var(--" + size + ")" }}
                  >
                    {t("مخطط الأساسات", "Foundation plan")} <bdi>1:250</bdi> ·{" "}
                    {size}
                  </p>
                ))}
            </Card>
          )}
          {(page === 0 || page === 3) && (
            <Card className="card wide">
              {heading(3, t("جدول الكميات", "Bill of quantities"))}
              <Field
                label={t("بحث في البنود", "Search items")}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("رمز البند أو وصفه", "Item code or description")}
              />
              <DataTable title={t("بنود تجريبية", "Sample items")}>
                <thead>
                  <tr>
                    {(ar
                      ? ["الرمز", "وصف البند", "الوحدة", "الكمية", "الحالة"]
                      : ["Code", "Description", "Unit", "Quantity", "Status"]
                    ).map((s, i) => (
                      <th
                        scope="col"
                        key={s}
                        className={i === 3 ? "numeric" : ""}
                      >
                        {s}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.map((row) => {
                    const i = Number(row[0]?.slice(-1)) - 1;
                    return (
                      <tr key={row[0]}>
                        {row.map((cell, j) => (
                          <td key={j} className={j === 3 ? "numeric" : ""}>
                            <bdi>{cell}</bdi>
                          </td>
                        ))}
                        <td>
                          <Status tone={tones[i]!}>{states[i]}</Status>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </DataTable>
              {!data.length && (
                <p role="status">{t("لا توجد نتائج", "No results")}</p>
              )}
              {page === 3 && (
                <>
                  <h3>{t("حالات الأزرار", "Button states")}</h3>
                  <div className="row flow">
                    <Button
                      busy={busy}
                      onClick={() => {
                        setBusy(true);
                        setTimeout(() => setBusy(false), 1800);
                      }}
                    >
                      {busy
                        ? t("جارٍ التحميل", "Loading")
                        : t("تجربة التحميل", "Simulate loading")}
                    </Button>
                    <Button variant="outline" onClick={() => setQuery("")}>
                      {t("مسح البحث", "Clear search")}
                    </Button>
                    <Button disabled>{t("معطّل", "Disabled")}</Button>
                  </div>
                </>
              )}
            </Card>
          )}
          {(page === 0 || page === 4) && (
            <Card className="card wide">
              {heading(4, t("مكتبة الأيقونات", "Icon library"))}
              <div className="icons">
                {Object.entries(symbols)
                  .slice(0, page ? 16 : 8)
                  .map(([name, Icon]) => (
                    <button
                      key={name}
                      onClick={() => copy(name)}
                      title={t("نسخ الاسم", "Copy name")}
                    >
                      <Icon />
                      {name}
                    </button>
                  ))}
              </div>
            </Card>
          )}
        </div>
        <div role="status" className="notice">
          {notice && (
            <>
              <Check />
              <bdi>{notice}</bdi>
              <button
                onClick={() => setNotice("")}
                aria-label={t("إغلاق", "Close")}
              >
                ×
              </button>
            </>
          )}
        </div>
      </main>
    </>
  );
}
function tabsFor(ar: boolean) {
  return ar
    ? ["نظرة عامة", "الألوان", "الخطوط", "المكوّنات", "الأيقونات"]
    : ["Overview", "Colors", "Typography", "Components", "Icons"];
}
createRoot(document.getElementById("root")!).render(<App />);
