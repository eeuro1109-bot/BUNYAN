import { useState } from "react";
import { Button, Card } from "@bunyan/ui";
import {
  approve,
  scopes,
  resolveScope,
  type Source,
  type Scope,
  type Line,
  type DocumentRule,
} from "@bunyan/clearing";
import {
  attempt,
  blank,
  docs,
  workNames,
  unitNames,
  set,
  useSheet,
  type Summary,
  type T,
} from "./state.ts";
import { Field, Table, tick } from "./controls.tsx";

export function Project({ t }: { t: T }) {
  const s = useSheet(),
    names = workNames(t);
  const options: Partial<Record<Source, string>> = docs(t);
  if (!s.road) delete options.roads;
  const decisions = {
    included: t("مشمول", "Included"),
    separate: t("مستقل", "Separate"),
  };
  return (
    <>
      <div className="scFields">
        <Field
          label={t("نوع المشروع", "Project type")}
          value={s.road ? "roads" : "civil"}
          options={{
            civil: t("مبانٍ وأعمال مدنية", "Buildings and civil works"),
            roads: t("طرق وجسور", "Roads and bridges"),
          }}
          change={(v) => set({ road: v === "roads", ref: "special", doc: "" })}
        />
        <Field
          label={t("المرجع المختار", "Applicable document")}
          options={options}
          value={s.ref}
          change={(v) => set({ ref: v as Source, doc: "" })}
        />
        <Field
          label={t(
            "الإصدار والفقرة / رقم الوثيقة",
            "Edition and clause / document ID",
          )}
          value={s.doc}
          change={(doc) => set({ doc })}
        />
      </div>
      <p>
        {t(
          "م.ب.ع 300 والفقـرات R2-01 إلى R2-05 مراجع مقترحة تحتاج مراجعة النص الرسمي. لا تُطبّق R2 على المباني.",
          "Civil 300 and R2-01 to R2-05 require source review. R2 does not apply to buildings.",
        )}
      </p>
      <h3>
        {t(
          "الأعمال المشمولة في السعر الأصلي",
          "Included in the clearing price",
        )}
      </h3>
      <div className="scFields">
        {scopes.map((k) => {
          const result = attempt(
            () =>
              resolveScope(
                s.road,
                k,
                s.rules.filter((r) => s.road || r.source !== "roads"),
              ),
            t,
          );
          return (
            <div key={k}>
              {result.error ? (
                <strong>{result.error}</strong>
              ) : result.value ? (
                <p>
                  {names[k]} · {decisions[result.value.decision]} ·{" "}
                  {result.value.clause}
                </p>
              ) : (
                tick(names[k], s.included.includes(k), (v) =>
                  set({
                    included: v
                      ? [...s.included, k]
                      : s.included.filter((x) => x !== k),
                  }),
                )
              )}
            </div>
          );
        })}
      </div>
      <h3>
        {t("أولوية مستندات العقد عند التعارض", "Contract document precedence")}
      </h3>
      <p>
        {t(
          "أدخل ترتيب العقد لكل عمل. الرقم 1 أعلى أولوية. القرار الراجح يتقدم على الاختيار اليدوي، والتعارض المتساوي يوقف نقل البند.",
          "Enter the contractual rank per work. 1 is highest. Ranked decisions override checkboxes. Ties in conflict block transfer.",
        )}
      </p>
      {s.rules.map((r, i) => {
        if (!s.road && r.source === "roads") return null;
        const change = (p: Partial<DocumentRule>) =>
          set({ rules: s.rules.map((a, j) => (i === j ? { ...a, ...p } : a)) });
        return (
          <div className="scFields" key={i}>
            <Field
              label={t("العمل", "Work")}
              value={r.scope}
              options={Object.fromEntries(scopes.map((k) => [k, names[k]]))}
              change={(v) => change({ scope: v as Scope })}
            />
            <Field
              label={t("المصدر", "Source")}
              value={r.source}
              options={options}
              change={(v) => change({ source: v as Source })}
            />
            <Field
              label={t("الفقرة", "Clause")}
              value={r.clause}
              change={(clause) => change({ clause })}
            />
            <Field
              label={t("الأولوية", "Rank")}
              value={r.priority}
              change={(priority) => change({ priority })}
            />
            <Field
              label={t("الكيل", "Billing")}
              value={r.decision}
              options={decisions}
              change={(v) =>
                change({ decision: v as DocumentRule["decision"] })
              }
            />
            <Button
              variant="quiet"
              onClick={() => set({ rules: s.rules.filter((_, j) => i !== j) })}
            >
              {t("حذف", "Remove")}
            </Button>
          </div>
        );
      })}
      <Button
        variant="outline"
        onClick={() =>
          set({
            rules: [
              ...s.rules,
              {
                source: s.ref,
                scope: "plants",
                clause: s.doc,
                priority: "",
                decision: "included",
              },
            ],
          })
        }
      >
        {t("إضافة حكم من وثيقة", "Add document decision")}
      </Button>
      <Field
        label={t(
          "معرّفات بنود مرتبطة مستقلة (التربة السطحية، الحفر، الهدم، الردم) · خارج الكمية",
          "Related IDs (topsoil, excavation, demolition, backfill) · excluded from quantity",
        )}
        value={s.links}
        change={(links) => set({ links })}
      />
    </>
  );
}
export function Payment({ t, summary }: { t: T; summary: Summary }) {
  const s = useSheet(),
    l = s.line,
    work = l.work;
  const [message, msg] = useState("");
  function change(p: Partial<Line>) {
    set({ line: { ...l, ...p } });
    msg("");
  }
  const decision = attempt(
    () =>
      work === "clearing"
        ? null
        : resolveScope(
            s.road,
            work,
            s.rules.filter((r) => s.road || r.source !== "roads"),
          ),
    t,
  );
  const included =
    work !== "clearing" &&
    (decision.value
      ? decision.value.decision === "included"
      : s.included.includes(work));
  const wasteWork = ["load", "haul", "disposal", "clearing"].includes(work);
  const auto = (
    {
      m2: work === "clearing" ? summary.net : undefined,
      m3:
        work === "haul"
          ? summary.loose
          : wasteWork
            ? summary.volume
            : undefined,
      kg: wasteWork ? summary.kg : undefined,
      t: wasteWork ? summary.kg?.div(1000) : undefined,
      each: work === "plants" ? summary.count : undefined,
      trip: work === "haul" ? summary.trips : undefined,
    } as Record<string, Summary["net"]>
  )[l.unit];
  function submit() {
    const result = attempt(
      () =>
        approve(
          l,
          s.lines,
          included,
          [
            ...s.soilLines,
            ...s.footingLines,
            ...s.stripLines,
            ...s.raftLines,
            ...s.trenchLines,
            ...s.bulkLines,
            ...s.fillLines,
            ...s.compactionLines,
          ].map((x) => x.id),
        ),
      t,
    );
    if (!result.value) return msg(result.error);
    const { lines, line, ...snapshot } = s;
    set({
      lines: [...lines, { ...result.value, audit: JSON.stringify(snapshot) }],
      line: blank,
    });
    msg(t("نُقل المقبول إلى جدول الكميات", "Accepted quantity transferred"));
  }
  return (
    <>
      <p>
        {t(
          "الكميات الهندسية ليست استحقاقاً. انقل القيمة المقبولة فقط بسند الكيل وقبول المشرف. الاعتماد هنا تسجيل يدوي وليس توقيعاً إلكترونياً.",
          "Engineering values are not entitlements. Transfer only with contract and supervisor evidence. Approval is manually recorded, not digitally signed.",
        )}
      </p>
      <div className="scFields">
        <Field
          label={t("العمل", "Work")}
          value={work}
          options={workNames(t)}
          change={(v) => change({ ...blank, work: v as Line["work"] })}
        />
        <Field label="Item ID" value={l.id} change={(id) => change({ id })} />
        <Field
          label={t("وحدة العقد", "Contract unit")}
          options={Object.fromEntries(
            Object.entries(unitNames(t)).filter(
              ([k]) => k !== "trip" || work === "haul",
            ),
          )}
          value={l.unit}
          change={(unit) =>
            change({ unit, actual: "", planned: "", accepted: "" })
          }
        />
      </div>
      {decision.error && <strong role="alert">{decision.error}</strong>}
      {included && (
        <Field
          label={t(
            "مشمول بالسعر · سند الاستثناء التعاقدي الموثّق إلزامي",
            "Included · documented contractual exception required",
          )}
          value={l.exception}
          change={(exception) => change({ exception })}
        />
      )}
      {auto && (
        <div className="scFlex">
          {work === "haul" &&
            l.unit === "m3" &&
            t("الحجم المفكك", "Loose volume")}
          <bdi>
            {auto.toString()}{" "}
            {unitNames(t)[l.unit as keyof ReturnType<typeof unitNames>]}
          </bdi>
          <Button
            variant="outline"
            onClick={() => change({ planned: auto.toFixed() })}
          >
            {t("نسخ للمخطط", "Use as planned")}
          </Button>
          <Button
            variant="outline"
            onClick={() => change({ actual: auto.toFixed() })}
          >
            {t("نسخ للمنفذ", "Use as executed")}
          </Button>
        </div>
      )}
      <div className="scFields">
        {(
          [
            ["planned", t("المخطط", "Planned")],
            ["actual", t("المنفذ", "Executed")],
            ["accepted", t("المقبول", "Accepted")],
            [
              "contract",
              t(
                "سند بند الدفع المستقل في العقد / BOQ",
                "Independent contract / BOQ line reference",
              ),
            ],
            ["approval", t("رقم وثيقة قبول المشرف", "Supervisor approval ID")],
          ] as const
        ).map(([key, label]) => (
          <Field
            key={key}
            label={label}
            value={l[key]}
            change={(v) => change({ [key]: v })}
          />
        ))}
      </div>
      <div className="scFlex">
        <Button disabled={!!decision.error} onClick={submit}>
          {t("نقل المقبول إلى BOQ", "Transfer accepted to BOQ")}
        </Button>
        <a href="#/boq">{t("فتح جدول الكميات", "View BOQ")}</a>
      </div>
      <p role="status">{message}</p>
    </>
  );
}
export function Boq({ t }: { t: T }) {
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
