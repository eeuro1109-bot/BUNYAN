import {
  Card,
  Plus,
  ArrowUpLeft,
  ArrowUpRight,
  FolderOpen,
  ChartPie,
  History,
  Clock3,
  type LucideIcon,
} from "@bunyan/ui";
import { Blueprint } from "./Blueprint.tsx";
import type { Translate } from "./preferences.tsx";
import { routes, type Route } from "./routes.ts";
const shortcuts: Route["path"][] = [
  "/takeoff",
  "/boq",
  "/drawings",
  "/reports",
];
function Heading({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <h2>
      <Icon />
      {text}
    </h2>
  );
}
function Folder() {
  return (
    <svg
      className="folder"
      aria-hidden="true"
      viewBox="0 0 160 100"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      stroke="currentColor"
    >
      <ellipse
        cx="80"
        cy="89"
        rx="60"
        ry="5"
        fill="var(--canvas)"
        stroke="none"
      />
      <path
        d="M12 88H148M30 82V22Q30 17 35 17H61L72 28H124Q128 28 128 33V82Z"
        fill="var(--soft)"
      />
      <g transform="rotate(-9 80 45)">
        <rect
          x="50"
          y="13"
          width="64"
          height="62"
          rx="3"
          fill="var(--surface)"
        />
        <path d="M60 23h20v11H60zM87 23h16M87 29h12M60 40h43M68 34v-5h12" />
      </g>
      <path
        d="M30 84L41 48Q42 44 47 44H136Q141 44 139 50L129 83Q128 87 123 87H35Q30 87 30 84Z"
        fill="var(--soft)"
      />
      <path d="M55 56h18M15 41h10m-5-5v10m108-30h8m-4-4v8M7 65h12m117 10h12" />
    </svg>
  );
}
function Recent({ t }: { t: Translate }) {
  return (
    <Card>
      <Heading
        icon={FolderOpen}
        text={t("المشاريع الأخيرة", "Recent projects")}
      />
      <div className="empty">
        <Folder />
        <h3>{t("لا توجد مشاريع بعد", "No projects yet")}</h3>
        <p>
          {t(
            "ستظهر هنا آخر المشاريع التي عملت عليها.",
            "Recently opened projects will appear here.",
          )}
        </p>
      </div>
    </Card>
  );
}
function Summary({ t }: { t: Translate }) {
  return (
    <Card>
      <Heading icon={ChartPie} text={t("ملخص المشاريع", "Project overview")} />
      <div className="summary">
        <div className="ring">
          <strong>—</strong>
          {t("إجمالي المشاريع", "Total projects")}
        </div>
        <dl>
          {[
            t("نشطة", "Active"),
            t("مكتملة", "Completed"),
            t("معلّقة", "On hold"),
          ].map((name) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>—</dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}
export default function Dashboard({ t, ar }: { t: Translate; ar: boolean }) {
  const Arrow = ar ? ArrowUpLeft : ArrowUpRight;
  return (
    <>
      <section className="welcome">
        <Blueprint />
        <div>
          <h2>{t("مرحباً بك في بنيان", "Welcome to BUNYAN")}</h2>
          <p>
            {t(
              "مساحة عملك لإدارة المشاريع وحصر الكميات الهندسية.",
              "Your workspace for projects and quantity takeoffs.",
            )}
          </p>
          <a href="#/projects/new">
            <Plus />
            {t("إنشاء مشروع جديد", "New project")}
          </a>
        </div>
      </section>
      <section className="quick">
        <h2>{t("الوصول السريع", "Quick access")}</h2>
        <div>
          {shortcuts.map((path) => {
            const { label, icon: Icon } = routes.find((r) => r.path === path)!;
            return (
              <a
                key={path}
                href={"#" + path}
                title={
                  [
                    "/takeoff",
                    "/boq",
                    "/library",
                    "/drawings",
                    "/reports",
                  ].includes(path)
                    ? undefined
                    : t("قيد التطوير", "In development")
                }
              >
                <span>
                  <Icon />
                </span>
                {t(label[0], label[1])}
                <Arrow />
              </a>
            );
          })}
        </div>
      </section>
      <div className="panels">
        <Recent t={t} />
        <Summary t={t} />
      </div>
      <Card>
        <Heading
          icon={History}
          text={t("النشاطات الأخيرة", "Recent activity")}
        />
        <div className="activity">
          <Clock3 />
          <p>
            {t("لا توجد نشاطات لعرضها حالياً.", "No recent activity to show.")}
          </p>
        </div>
      </Card>
    </>
  );
}
