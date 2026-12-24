import {
  useRef,
  useState,
  useSyncExternalStore,
  useLayoutEffect,
  lazy,
  Suspense,
  Component,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  Button,
  Card,
  Globe,
  Sun,
  Moon,
  Bell,
  UserRound,
  Search,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
  Home,
  Construction,
  LoaderCircle,
  AlertCircle,
} from "@bunyan/ui";
import "@bunyan/ui/style.css";
import "./workspace.css";
import { Mark, usePreferences, type Translate } from "./preferences.tsx";
import { routes, currentRoute, subscribe, type Route } from "./routes.ts";
import type { MasonryEntry } from "./masonry/model.ts";
import type { ConcreteEntry } from "./concrete/model.ts";
const Ancillary = lazy(() => import("./foundations/Ancillary.tsx"));
const Piles = lazy(() => import("./piles/Piles.tsx"));
const Foundations = lazy(() => import("./foundations/Foundations.tsx"));
const Masonry = lazy(() => import("./masonry/Masonry.tsx"));
const Concrete = lazy(() => import("./concrete/Concrete.tsx"));
const Compaction = lazy(() => import("./clearing/Compaction.tsx"));
const Site = lazy(() => import("./clearing/Site.tsx"));
const Backfill = lazy(() => import("./clearing/Backfill.tsx"));
const Bulk = lazy(() => import("./clearing/Bulk.tsx"));
const Footings = lazy(() => import("./clearing/Footings.tsx"));
const Soil = lazy(() => import("./clearing/Topsoil.tsx"));
const Clearing = lazy(() => import("./clearing/Calculator.tsx"));
import { construction } from "./boq/adapters.ts";
import { boq, openWorkspace } from "./boq/store.ts";
const Drawings = lazy(() => import("./drawings/Drawings.tsx"));
const Reports = lazy(() => import("./reports/Reports.tsx"));
const Boq = lazy(() => import("./boq/Boq.tsx"));
const Library = lazy(() => import("./Library.tsx"));
const Dashboard = lazy(() => import("./Dashboard.tsx"));
class Boundary extends Component<{ children: ReactNode; t: Translate }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    const { t } = this.props;
    return this.state.failed ? (
      <Card>
        <p role="alert">
          <AlertCircle /> {t("تعذّر تحميل الصفحة", "Page unavailable")}
        </p>
        <Button onClick={() => location.reload()}>
          {t("إعادة المحاولة", "Retry")}
        </Button>
      </Card>
    ) : (
      this.props.children
    );
  }
}
type ShellProps = { t: Translate; route: Route | undefined };
function Sidebar({
  t,
  route,
  compact,
  toggle,
  mobile = false,
}: { compact: boolean; toggle: () => void; mobile?: boolean } & ShellProps) {
  const Fold = mobile ? X : compact ? PanelLeftOpen : PanelLeftClose;
  const label = mobile
    ? t("إغلاق القائمة", "Close menu")
    : compact
      ? t("توسيع القائمة", "Expand sidebar")
      : t("طي القائمة", "Collapse sidebar");
  const pending = t("قيد التطوير", "In development");
  return (
    <div className="rail">
      <div className="railHead">
        <a
          className="logo"
          href="#/"
          aria-label={t("بنيان", "BUNYAN")}
          onClick={() => mobile && toggle()}
        >
          <Mark />
          <span>{t("بنيان", "BUNYAN")}</span>
        </a>
        <Button
          variant="quiet"
          title={label}
          aria-label={label}
          aria-expanded={!compact}
          onClick={toggle}
        >
          <Fold />
        </Button>
      </div>
      <nav aria-label={t("الأقسام", "Sections")}>
        {routes.map(({ path, label, icon: Icon }) => {
          if (path === "/projects/new" || path.startsWith("/takeoff/"))
            return null;
          const name = t(label[0], label[1]),
            full = [
              "/",
              "/library",
              "/takeoff",
              "/boq",
              "/drawings",
              "/reports",
            ].includes(path)
              ? name
              : name + " · " + pending;
          return (
            <div
              key={path}
              className={"navItem " + (path === "/settings" ? "settings" : "")}
            >
              {path === "/projects" && (
                <small>{t("مساحة العمل", "Workspace")}</small>
              )}
              <a
                href={"#" + path}
                aria-label={full}
                title={full}
                aria-current={
                  route?.path === path ||
                  (path === "/takeoff" && route?.path.startsWith("/takeoff/"))
                    ? "page"
                    : undefined
                }
                onClick={() => mobile && toggle()}
              >
                <Icon />
                <span>{name}</span>
                {full !== name && (
                  <small title={pending}>
                    <Construction aria-hidden="true" />
                  </small>
                )}
              </a>
            </div>
          );
        })}
      </nav>
    </div>
  );
}
function TopBar({
  prefs,
  route,
  open,
}: {
  prefs: ReturnType<typeof usePreferences>;
  route: Route | undefined;
  open: () => void;
}) {
  const { t, ar, setLocale, dark, setDark, themeLabel } = prefs;
  const placeholder = (s: string) =>
    s + " · " + t("قيد التطوير", "In development");
  return (
    <header className="bar">
      <Button
        className="menu"
        variant="quiet"
        aria-label={t("فتح القائمة", "Open menu")}
        onClick={open}
      >
        <Menu />
      </Button>
      <nav aria-label={t("مسار التنقل", "Breadcrumb")}>
        <a href="#/">
          <Home />
          {t("الرئيسية", "Home")}
        </a>
        <ChevronRight />
        {route?.path === "/projects/new" && (
          <>
            <a href="#/projects">{t("المشاريع", "Projects")}</a>
            <ChevronRight />
          </>
        )}
        <h1 aria-current="page">
          {route
            ? t(route.label[0], route.label[1])
            : t("صفحة غير موجودة", "Page not found")}
        </h1>
      </nav>
      <div className="tools">
        <button
          disabled
          className="futureSearch"
          title={placeholder(t("البحث", "Search"))}
        >
          <Search />
          {t("البحث في بنيان…", "Search BUNYAN…")}
        </button>
        <Button
          variant="quiet"
          className="lang"
          onClick={() => setLocale(ar ? "en" : "ar")}
        >
          <Globe />
          <span lang={ar ? "en" : "ar"}>{t("English", "العربية")}</span>
        </Button>
        <Button
          variant="quiet"
          className="mode"
          title={themeLabel}
          aria-label={themeLabel}
          onClick={() => setDark(!dark)}
        >
          {dark ? <Sun /> : <Moon />}
        </Button>
        <button disabled title={placeholder(t("الإشعارات", "Notifications"))}>
          <Bell />
        </button>
        <button
          className="account"
          title={boq.user + " · " + boq.projectId}
          aria-label={t("تبديل نطاق العمل", "Switch workspace")}
          onClick={() => {
            if (boq.user !== "local" || backend) {
              if (confirm(t("إنهاء الجلسة؟", "End session?")))
                location.reload();
              return;
            }
            const name = prompt(
              t(
                "معرف المشروع المحلي · اتركه فارغاً لمساحة العمل الأصلية. احفظ التعديلات قبل التبديل.",
                "Local project ID · blank for original workspace. Save edits before switching.",
              ),
              boq.projectId,
            );
            if (name === null || name.length > 128) return;
            sessionStorage.setItem(
              "bunyan.local.project",
              name.trim() || "workspace",
            );
            location.reload();
          }}
        >
          <UserRound />
        </button>
      </div>
    </header>
  );
}
function Workspace() {
  const [masonry, setMasonry] = useState<MasonryEntry[]>([]);
  const [concrete, setConcrete] = useState<ConcreteEntry[]>([]);
  const prefs = usePreferences(),
    { t } = prefs;
  const route = useSyncExternalStore(subscribe, currentRoute);
  const [compact, setCompact] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null),
    main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    document.title =
      t("بنيان", "BUNYAN") +
      " | " +
      (route ? t(route.label[0], route.label[1]) : "404");
  }, [route, prefs.locale]);
  useLayoutEffect(() => {
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [route]);
  return (
    <div className={"workspace" + (compact ? " compact" : "")}>
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        {t("انتقل للمحتوى", "Skip to content")}
      </a>
      <aside>
        <Sidebar
          route={route}
          t={t}
          compact={compact}
          toggle={() => setCompact(!compact)}
        />
      </aside>
      <dialog
        ref={drawer}
        aria-label={t("الأقسام", "Sections")}
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current.close();
        }}
      >
        <Sidebar
          mobile
          route={route}
          t={t}
          compact={false}
          toggle={() => drawer.current?.close()}
        />
      </dialog>
      <div className="desk">
        <TopBar
          prefs={prefs}
          route={route}
          open={() => drawer.current?.showModal()}
        />
        <main id="content" tabIndex={-1} ref={main}>
          {route &&
          [
            "/",
            "/library",
            "/takeoff",
            "/boq",
            "/drawings",
            "/reports",
            "/takeoff/topsoil",
            "/takeoff/footings",
            "/takeoff/strip",
            "/takeoff/raft",
            "/takeoff/trench",
            "/takeoff/ancillary",
            "/takeoff/piles",
            "/takeoff/foundations",
            "/takeoff/masonry",
            "/takeoff/concrete",
            "/takeoff/compaction",
            "/takeoff/grading",
            "/takeoff/subbase",
            "/takeoff/imported",
            "/takeoff/underfloor",
            "/takeoff/backfill",
            "/takeoff/rock",
            "/takeoff/bulk",
          ].includes(route.path) ? (
            <Boundary key={route.path} t={t}>
              <Suspense
                fallback={
                  <p role="status">
                    <LoaderCircle className="spin" />{" "}
                    {t("جارٍ التحميل", "Loading")}
                  </p>
                }
              >
                {route.path === "/drawings" ? (
                  <Drawings t={t} accessPass={accessPass} />
                ) : route.path === "/reports" ? (
                  <Reports t={t} />
                ) : route.path === "/takeoff/ancillary" ? (
                  <Ancillary />
                ) : route.path === "/takeoff/piles" ? (
                  <Piles t={t} />
                ) : route.path === "/takeoff/foundations" ? (
                  <Foundations t={t} />
                ) : route.path === "/takeoff/masonry" ? (
                  <Masonry
                    entries={masonry}
                    onAddItem={(entry) => {
                      boq.addBOQItem(construction(entry));
                      setMasonry((prev) =>
                        prev.some((x) => x.id === entry.id)
                          ? prev.map((x) => (x.id === entry.id ? entry : x))
                          : [...prev, entry],
                      );
                    }}
                    onRemove={(id) =>
                      setMasonry((prev) => prev.filter((x) => x.id !== id))
                    }
                  />
                ) : route.path === "/takeoff/concrete" ? (
                  <Concrete
                    entries={concrete}
                    onAddItem={(entry) => {
                      boq.addBOQItem(construction(entry));
                      setConcrete((prev) =>
                        prev.some((x) => x.id === entry.id)
                          ? prev.map((x) => (x.id === entry.id ? entry : x))
                          : [...prev, entry],
                      );
                    }}
                    onRemove={(id) =>
                      setConcrete((prev) => prev.filter((x) => x.id !== id))
                    }
                  />
                ) : route.path === "/takeoff/compaction" ? (
                  <Compaction t={t} />
                ) : route.path === "/takeoff/grading" ? (
                  <Site t={t} />
                ) : route.path === "/takeoff/subbase" ? (
                  <Backfill key="subbase" t={t} floor imported subbase />
                ) : route.path === "/takeoff/imported" ? (
                  <Backfill key="imported" t={t} floor imported />
                ) : route.path === "/takeoff/underfloor" ? (
                  <Backfill key="floor" t={t} floor />
                ) : route.path === "/takeoff/backfill" ? (
                  <Backfill t={t} />
                ) : route.path === "/takeoff/rock" ? (
                  <Bulk key="rock" t={t} rock />
                ) : route.path === "/takeoff/bulk" ? (
                  <Bulk t={t} />
                ) : route.path === "/takeoff/trench" ? (
                  <Footings key="trench" t={t} trench />
                ) : route.path === "/takeoff/raft" ? (
                  <Footings key="raft" t={t} raft />
                ) : route.path === "/takeoff/strip" ? (
                  <Footings key="strip" t={t} strip />
                ) : route.path === "/takeoff/footings" ? (
                  <Footings t={t} />
                ) : route.path === "/takeoff/topsoil" ? (
                  <Soil t={t} />
                ) : route.path === "/takeoff" ? (
                  <Clearing t={t} />
                ) : route.path === "/boq" ? (
                  <Boq t={t} constructionRows={[...concrete, ...masonry]} />
                ) : route.path === "/library" ? (
                  <Library t={t} locale={prefs.locale} />
                ) : (
                  <Dashboard t={t} ar={prefs.ar} />
                )}
              </Suspense>
            </Boundary>
          ) : (
            <Card className="card pending">
              <Construction />
              <h2>
                {route
                  ? t("قيد التطوير", "In development")
                  : t("الصفحة غير موجودة", "Page not found")}
              </h2>
              <p>
                {route &&
                  t(
                    "هذه الميزة غير متاحة بعد.",
                    "This feature is not available yet.",
                  )}
              </p>
              <a href="#/">
                {t("العودة إلى لوحة التحكم", "Back to dashboard")}
              </a>
            </Card>
          )}
        </main>
      </div>
    </div>
  );
}
declare const __DRAWING_API_ORIGIN__: string;
const backend = __DRAWING_API_ORIGIN__;
let accessPass = "";
function Start() {
  const [ready, setReady] = useState(false),
    [failed, fail] = useState(false),
    [busy, wait] = useState(false);
  useLayoutEffect(() => {
    if (backend) return;
    try {
      const project =
        sessionStorage.getItem("bunyan.local.project") || "workspace";
      openWorkspace(
        project,
        "local",
        project === "workspace" ? project : JSON.stringify(["local", project]),
      );
      setReady(true);
    } catch {
      fail(true);
    }
  }, []);
  if (ready) return <Workspace />;
  return (
    <main dir="rtl">
      <Card>
        <h2>BUNYAN</h2>
        {backend && (
          <form
            onSubmit={async (ev) => {
              ev.preventDefault();
              const pass = String(
                new FormData(ev.currentTarget).get("pass") ?? "",
              ).trim();
              wait(true);
              try {
                if (
                  !window.isSecureContext ||
                  (!backend.startsWith("https://") && !import.meta.env.DEV)
                )
                  throw Error();
                const response = await fetch(
                  backend + "/api/drawings/identity",
                  {
                    method: "POST",
                    credentials: "omit",
                    redirect: "error",
                    headers: { Authorization: "Bearer " + pass },
                    signal: AbortSignal.timeout(10000),
                  },
                );
                if (!response.ok) throw Error();
                const { project, user, expires } = await response.json();
                if (
                  typeof project !== "string" ||
                  !project ||
                  typeof user !== "string" ||
                  !user ||
                  !Number.isSafeInteger(expires) ||
                  expires <= Date.now()
                )
                  throw Error();
                openWorkspace(
                  project,
                  user,
                  JSON.stringify([backend, user, project]),
                );
                accessPass = pass;
                setTimeout(
                  () => location.reload(),
                  Math.min(expires - Date.now(), 2147483647),
                );
                setReady(true);
              } catch {
                fail(true);
              } finally {
                wait(false);
              }
            }}
          >
            <label>
              تصريح المشروع · Project pass{" "}
              <input type="password" name="pass" required autoComplete="off" />
            </label>
            <Button disabled={busy} type="submit">
              دخول · Open
            </Button>
          </form>
        )}
        {failed && (
          <p role="alert">تعذّر فتح مساحة العمل · Workspace unavailable</p>
        )}
      </Card>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Start />);
