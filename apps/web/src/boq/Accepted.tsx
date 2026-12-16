import { Card } from "@bunyan/ui";
import { useSheet, workNames, unitNames, type T } from "../clearing/state.ts";
import { Table } from "../clearing/controls.tsx";
export function Accepted({ t }: { t: T }) {
  const {
    lines,
    soilLines,
    footingLines,
    stripLines,
    raftLines,
    trenchLines,
    bulkLines,
    fillLines,
    compactionLines,
  } = useSheet();
  return (
    <Card className="card scBody">
      <h2>{t("الأعمال الترابية", "Earthworks")}</h2>
      <p>
        {t(
          "جدول مؤقت لهذه الجلسة. يزول عند إعادة التحميل.",
          "In-memory schedule. Reloading clears it.",
        )}
      </p>
      {[
        [compactionLines, t("حدل التربة", "Soil compaction")],
        [
          fillLines.filter((l) => l.grading),
          t("التسوية · الردم", "Grading · fill"),
        ],
        [
          bulkLines.filter((l) => l.grading),
          t("التسوية · القطع", "Grading · cut"),
        ],
        [
          fillLines.filter((l) => l.subbase),
          t("الردم بالسبيس والحصى", "Subbase & gravel filling"),
        ],
        [
          fillLines.filter((l) => l.imported),
          t("الردم بالتربة المستوردة", "Imported fill"),
        ],
        [
          fillLines.filter((l) => l.floor && !l.imported && !l.subbase),
          t("الردم تحت الأرضيات", "Underfloor backfilling"),
        ],
        [
          fillLines.filter((l) => !l.floor && !l.grading),
          t("الردم حول الأسس", "Foundation backfilling"),
        ],
        [
          bulkLines.filter((l) => l.rock),
          t("الحفريات الصخرية", "Rock excavation"),
        ],
        [
          bulkLines.filter((l) => !l.rock && !l.grading),
          t("الحفريات العامة والكتلية", "General & bulk excavation"),
        ],
        [
          trenchLines,
          t("حفريات الخنادق والأنابيب", "Trench & pipeline excavation"),
        ],
        [raftLines, t("حفريات الأسس الحصيرية", "Raft foundation excavation")],
        [stripLines, t("حفريات الأسس الشريطية", "Strip footing excavation")],
        [soilLines, t("إزالة التربة السطحية", "Topsoil stripping")],
        [
          footingLines,
          t("حفريات الأسس المنفصلة", "Isolated footing excavation"),
        ],
      ].map(
        ([items, title]) =>
          Array.isArray(items) &&
          items.length > 0 && (
            <div key={String(title)}>
              <h3>{String(title)}</h3>
              <Table
                heads={[
                  "Item ID",
                  "Zone ID",
                  t("الأساس", "Basis"),
                  t("المخطط", "Planned"),
                  t("المنفذ", "Actual"),
                  t("المقبول", "Accepted"),
                  t("العقد", "Contract"),
                  t("الاعتماد", "Approval"),
                ]}
                rows={items.map((l) => [
                  l.id,
                  l.zones.join(", "),
                  l.basis,
                  l.planned,
                  l.actual,
                  l.accepted,
                  l.contract,
                  l.approval,
                ])}
              />
            </div>
          ),
      )}
      <a href="#/takeoff/compaction">
        {t(
          "حدل التربة والانتفاخ والانكماش",
          "Soil compaction, swell & shrinkage",
        )}
      </a>
      <a href="#/takeoff/grading">
        {t("تسوية الموقع والقطع والردم", "Site grading & cut and fill")}
      </a>
      <a href="#/takeoff/subbase">
        {t("الردم بالسبيس والحصى", "Subbase & gravel filling")}
      </a>
      <a href="#/takeoff/imported">
        {t("الردم بالتربة المستوردة", "Imported fill")}
      </a>
      <a href="#/takeoff/underfloor">
        {t("الردم تحت الأرضيات", "Underfloor backfilling")}
      </a>
      <a href="#/takeoff/backfill">
        {t("الردم حول الأسس", "Foundation backfilling")}
      </a>
      <a href="#/takeoff/rock">{t("الحفريات الصخرية", "Rock excavation")}</a>
      <a href="#/takeoff/bulk">
        {t("الحفريات العامة والكتلية", "General & bulk excavation")}
      </a>
      <a href="#/takeoff/trench">
        {t("حفريات الخنادق والأنابيب", "Trench & pipeline excavation")}
      </a>
      <a href="#/takeoff/raft">
        {t("حفريات الأسس الحصيرية", "Raft foundation excavation")}
      </a>
      <a href="#/takeoff/strip">
        {t("حفريات الأسس الشريطية", "Strip footing excavation")}
      </a>
      <a href="#/takeoff/footings">
        {t("حفريات الأسس المنفصلة", "Isolated footing excavation")}
      </a>
      <a href="#/takeoff/topsoil">
        {t("إزالة التربة السطحية", "Topsoil stripping")}
      </a>
      {lines.length ? (
        <Table
          heads={[
            "Item ID",
            t("العمل", "Work"),
            t("الوحدة", "Unit"),
            t("المخطط", "Planned"),
            t("المنفذ", "Actual"),
            t("المقبول", "Accepted"),
            t("العقد", "Contract"),
            t("القبول", "Approval"),
            t("الاستثناء", "Exception"),
          ]}
          rows={lines.map((l) => [
            l.id,
            workNames(t)[l.work],
            unitNames(t)[l.unit as keyof ReturnType<typeof unitNames>],
            l.planned,
            l.actual,
            l.accepted,
            l.contract,
            l.approval,
            l.exception || "—",
          ])}
        />
      ) : (
        !soilLines.length &&
        !footingLines.length &&
        !stripLines.length &&
        !raftLines.length &&
        !trenchLines.length &&
        !bulkLines.length &&
        !fillLines.length &&
        !compactionLines.length && (
          <p>
            {t(
              "لا توجد كميات مقبولة منقولة بعد",
              "No accepted quantities transferred yet",
            )}
          </p>
        )
      )}
      <a href="#/takeoff">
        {t("حاسبة تنظيف الموقع", "Site clearing calculator")}
      </a>
    </Card>
  );
}
