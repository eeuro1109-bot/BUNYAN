import { Estimate } from "./Estimate.tsx";
import { AggregateFields, AggregateSummary, statusLabel } from "./Subbase.tsx";
import { grading, compliance } from "@bunyan/clearing";
import {
  SourceFields,
  SourceResults,
  StationInputs,
  StationView,
  ScopeFields,
} from "./Imported.tsx";
import {
  importedBalance,
  importedGeometry,
  importScope,
  receipts,
  type ImportSection,
  type ImportedGeometry,
  type ImportedLot,
} from "@bunyan/clearing";
import { Floors, Tests, FloorResults, LiftTable } from "./Underfloor.tsx";
import { useId, useMemo, useState } from "react";
import { Button, Card } from "@bunyan/ui";
import {
  floorGeometry,
  floorBalance,
  floorChecks,
  floorZone,
  floorBand,
  type FloorTest,
  type FloorGeometry,
  fillGeometry,
  fillBalance,
  fillZone,
  fillMaterial,
  embedded,
  approve,
  num,
  sum,
  requireValue as check,
  type FillMaterial,
} from "@bunyan/clearing";
import { useSheet, set, blank, attempt, show as f, type T } from "./state.ts";
import { Field, Table, tick } from "./controls.tsx";
import { slice } from "./slice.ts";

const initialLine = { ...blank, unit: "m3" };
let foundationDraft = {
  profiles: [] as ImportSection[],
  parts: importScope(),
  floors: [
    { ...floorZone(), id: "UF01", bands: [{ ...floorBand(), material: "M1" }] },
  ],
  tests: [] as FloorTest[],
  zones: [{ ...fillZone(), id: "BF01", material: "M1" }],
  elements: [] as ReturnType<typeof embedded>[],
  materials: [{ ...fillMaterial(), id: "M1" }],
  line: initialLine,
  reference: "م.ب.ع 300",
  edition: "",
  clause: "",
  source: "",
  status: "review",
  report: "",
  scope: "",
  separate: false,
};
type Draft = typeof foundationDraft;
let floorDraft = foundationDraft;
let importedDraft: Draft = {
  ...foundationDraft,
  floors: [
    { ...floorZone(), id: "IF01", bands: [{ ...floorBand(), material: "M1" }] },
  ],
};
let subbaseDraft: Draft = {
  ...foundationDraft,
  floors: [
    { ...floorZone(), id: "SB01", bands: [{ ...floorBand(), material: "M1" }] },
  ],
};
type Geometry = ReturnType<typeof fillGeometry>;
type Result = ReturnType<typeof fillBalance>[number];
function fields<R extends object>(r: R, patch: (p: Partial<R>) => void) {
  return (key: keyof R, label: string, options?: Record<string, string>) => (
    <Field
      key={String(key)}
      label={label}
      value={String(r[key])}
      options={options}
      change={(v) => patch({ [key]: v } as Partial<R>)}
    />
  );
}
function Section({
  row,
  lift,
  t,
}: {
  row: Geometry["rows"][number];
  lift: string;
  t: T;
}) {
  const [at, move] = useState(50);
  const id = useId();
  if (!row.original.length) return null;
  let x = Infinity,
    y = Infinity,
    u = -Infinity,
    v = -Infinity;
  for (const cell of row.original)
    for (const face of cell)
      for (const [a, b] of face.points) {
        x = Math.min(x, a);
        u = Math.max(u, a);
        y = Math.min(y, b);
        v = Math.max(v, b);
      }
  const plane = y + ((v - y) * at) / 100,
    step = attempt(() => num(lift), t).value;
  const count = step ? row.h.div(step).ceil().toNumber() : 0;

  return (
    <fieldset>
      <legend>
        {row.z.id} ·{" "}
        {t(
          "الردم مخطط والعناصر المدفونة مظللة",
          "Striped fill and shaded occupied solids",
        )}
      </legend>
      <label dir="ltr">
        Y = {plane.toFixed(3)} m · Z [{f(row.low)}, {f(row.high)}] m
        <input
          type="range"
          min={0}
          max={100}
          step={0.1}
          value={at}
          onChange={(e) => move(+e.target.value)}
        />
      </label>
      <svg
        width="100%"
        height="220"
        viewBox={[x, -row.high.toNumber(), u - x, +row.h].join(" ")}
        role="img"
        aria-label={t("مقطع الردم", "Backfill cross section")}
      >
        <defs>
          <clipPath id={id}>
            {row.cells.map((c, i) => (
              <polygon key={i} points={slice(c, plane)} />
            ))}
          </clipPath>
        </defs>
        {row.original.map((c, i) => (
          <polygon
            key={i}
            points={slice(c, plane)}
            fill="currentColor"
            fillOpacity=".52"
            stroke="currentColor"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <g clipPath={"url(#" + id + ")"}>
          <rect
            x={x}
            y={-row.high.toNumber()}
            width={u - x}
            height={+row.h}
            fill="#d8ac6b"
          />
          {Array.from(
            { length: Math.min(300, Math.max(0, count - 1)) },
            (_, i) => {
              const z = -row.low.toNumber() - step!.toNumber() * (i + 1);
              return (
                <line
                  key={i}
                  x1={x}
                  x2={u}
                  y1={z}
                  y2={z}
                  stroke="#65431a"
                  vectorEffect="non-scaling-stroke"
                />
              );
            },
          )}
        </g>
      </svg>
      {count > 301 && t("يظهر أول 300 فاصل فقط", "First 300 interfaces shown")}
    </fieldset>
  );
}
function Material({
  subbase,
  imported,
  floor,
  m,
  edit,
  t,
}: {
  subbase: boolean;
  imported: boolean;
  floor: boolean;
  m: FillMaterial;
  edit: (p: Partial<FillMaterial>) => void;
  t: T;
}) {
  const input = fields(m, (p) =>
      edit(
        [
          "field",
          "max",
          "required",
          "kind",
          "report",
          "state",
          "optimum",
          "compacted",
          "fieldMoisture",
          "id",
        ].some((k) => k in p)
          ? { ...p, approval: "" }
          : p,
      ),
    ),
    truck = fields(m.truck, (p) => edit({ truck: { ...m.truck, ...p } }));
  return (
    <>
      <div className="scFields">
        {input("id", t("رمز المادة", "Material ID"))}
        {!imported &&
          input("kind", t("نوع المادة", "Material"), {
            "": "—",
            ...(floor
              ? {
                  subbase: t("سبيس", "Subbase"),
                  other: t("مادة معتمدة أخرى", "Other approved material"),
                }
              : {}),
            site: t("تربة الموقع", "Site soil"),
            import: t("تربة مستوردة", "Imported soil"),
            sand: t("رمل", "Sand"),
            gravel: t("حصى", "Gravel"),
            selected: t("مواد مختارة", "Selected"),
          })}
        {input(
          "bank",
          subbase
            ? t("الجافة الطبيعية اختيارية kg/m³", "Optional dry bank kg/m³")
            : t("الجافة الطبيعية kg/m³", "Dry bank kg/m³"),
        )}
        {input("loose", t("الجافة المفككة kg/m³", "Dry loose kg/m³"))}
        {imported
          ? input(
              "compacted",
              t(
                "الجافة المحدولة عند غياب الفحص الميداني kg/m³",
                "Dry compacted if no field reading kg/m³",
              ),
            )
          : input(
              "compacted",
              t(
                "الجافة المحدولة أو اتركها للهدف kg/m³",
                "Dry compacted or blank for target kg/m³",
              ),
            )}
        {input("lift", t("سماكة الطبقة المحدولة م", "Compacted lift m"))}
        {input(
          "approval",
          t("سند الفحوصات واعتماد المادة", "Test and material approval record"),
        )}
      </div>
      {subbase ? (
        <AggregateFields m={m} edit={edit} t={t} />
      ) : (
        imported && (
          <SourceFields
            value={m.supply}
            edit={(supply) =>
              edit({
                supply,
                ...(supply.source !== m.supply?.source ||
                supply.soil !== m.supply?.soil
                  ? { approval: "" }
                  : {}),
              })
            }
            t={t}
          />
        )
      )}
      <details open={imported || undefined}>
        <summary>
          {t("بروكتور والحدل الميداني", "Proctor and field compaction")}
        </summary>
        <div className="scFields">
          <Field
            label={t("نوع الفحص", "Proctor method")}
            value={m.proctor}
            options={{
              "": "—",
              standard: "Standard Proctor",
              modified: "Modified Proctor",
            }}
            change={(proctor) =>
              edit({
                proctor,
                max: "",
                required: "",
                optimum: "",
                field: "",
                report: "",
                approval: "",
              })
            }
          />
          {m.proctor && (
            <>
              {input(
                "report",
                t(
                  "مرجع الفحص والمحطة والطبقة",
                  "Test reference, station and lift",
                ),
              )}
              {input("max", t("الجافة القصوى kg/m³", "Maximum dry kg/m³"))}
              {input("optimum", t("الرطوبة المثلى %", "Optimum moisture %"))}
              {input("required", t("الحدل المطلوب %", "Required RC %"))}
              {input("state", t("أساس القياس الميداني", "Field basis"), {
                dry: t("جاف", "Dry"),
                wet: t("رطب", "Wet"),
              })}
              {imported &&
                m.state === "wet" &&
                input(
                  "fieldMoisture",
                  t("رطوبة عينة الفحص %", "Field sample moisture %"),
                )}
              {input(
                "field",
                t("الكثافة الميدانية kg/m³", "Field density kg/m³"),
              )}
            </>
          )}
        </div>
      </details>
      <div className="scFields">
        {input("moisture", t("الرطوبة الفعلية %", "Actual moisture %"))}
        {input("target", t("الرطوبة المستهدفة %", "Target moisture %"))}
        {m.target &&
          input("waterDensity", t("كثافة الماء kg/m³", "Water density kg/m³"))}
      </div>
      <details open={imported || undefined}>
        <summary>
          {t("موازنة المادة والنقل", "Material balance and haulage")}
        </summary>
        <div className="scFields">
          {!subbase &&
            input(
              "available",
              imported
                ? t("المحلي المعتمد الجاف كغ", "Approved local dry kg")
                : floor
                  ? t(
                      "المتاح المعتمد الجاف للدفعة كغ",
                      "Approved dry stock for this lot kg",
                    )
                  : t("المتاح الجاف كغ", "Available dry kg"),
            )}
          {!floor && input("reuse", t("الصالح للاستخدام %", "Reusable %"))}
          {imported
            ? input("haul", t("نقل المادة المورّدة", "Supply haulage"), {
                "": "—",
                supply: t("تخطيط النقل", "Plan haulage"),
              })
            : input("haul", t("حمولة المسار", "Transport lot"), {
                "": "—",
                all: t("كامل المطلوب", "All required"),
                reuse: t("المعاد استخدامه", "Reused"),
                import: t("المستورد", "Imported"),
                surplus: t("الفائض", "Surplus"),
              })}
          {m.haul && (
            <>
              {input(
                "haulMoisture",
                t("الرطوبة عند النقل %", "Haul moisture %"),
              )}
              {truck("capacity", t("سعة الشاحنة م³", "Truck capacity m³"))}
              {truck("eta", "η (0 < η ≤ 1)")}
              {truck("payload", t("الحمولة المسموحة طن", "Payload t"))}
              {truck("distance", t("المسافة كم", "Distance km"))}
            </>
          )}
        </div>
      </details>
    </>
  );
}
function Detail({
  r,
  t,
  imported,
  subbase,
}: {
  r: Result;
  t: T;
  imported: boolean;
  subbase: boolean;
}) {
  return (
    <fieldset>
      <legend>
        {r.m.id} · {r.m.proctor} {r.m.report}
      </legend>
      <Table
        heads={[
          "Zone",
          t("الطبقات", "Lifts"),
          t("محدولة م", "Compacted m"),
          t("الأخيرة م", "Last m"),
          t("مفككة م", "Loose m"),
          t("الأخيرة المفككة م", "Last loose m"),
        ]}
        rows={r.lifts.map((l) => [
          l.id,
          f(l.count),
          f(l.lift),
          f(l.last),
          f(l.loose),
          f(l.lastLoose),
        ])}
      />
      <Table
        heads={[
          ...(subbase
            ? []
            : [
                t("المتاح الصالح كغ", "Reusable kg"),
                t("المستخدم كغ", "Used kg"),
                t("المستورد كغ", "Imported kg"),
                t("الفائض كغ", "Surplus kg"),
              ]),
          t("الماء كغ", "Water kg"),
          t("ماء م³", "Water m³"),
          t("الرطب طن", "Wet t"),
          t("النقلات", "Trips"),
          "km",
        ]}
        rows={[
          [
            ...(subbase ? [] : [r.reusable, r.used, r.imported, r.surplus]),
            r.water,
            r.waterVolume,
            r.wet,
            r.trips?.trips,
            r.trips?.km,
          ].map(f),
        ]}
      />
      {(r.used?.gt(0) || r.m.kind === "site") && !r.m.approval.trim() && (
        <p>
          {t(
            "كميات تقديرية بانتظار فحوصات واعتماد المادة.",
            "Provisional quantities pending tests and approval.",
          )}
        </p>
      )}
      {r.drying && (
        <p>
          {t(
            "الرطوبة أعلى من الهدف. يلزم التجفيف.",
            "Above target moisture. Drying required.",
          )}
        </p>
      )}
      {!imported && r.imported && (
        <p className="scMath">
          V loose · {t("المستورد", "Imported")} = {f(r.imported)} / {r.m.loose}{" "}
          = {f(r.importedLoose)} m³ · {t("المعاد استخدامه", "Reused")} ={" "}
          {f(r.used)} / {r.m.loose} = {f(r.usedLoose)} m³
        </p>
      )}
      {r.trace.map((s, i) => (
        <p className="scMath" key={i}>
          {s}
        </p>
      ))}
    </fieldset>
  );
}
export default function Backfill({
  t,
  floor = false,
  imported = false,
  subbase = false,
}: {
  t: T;
  floor?: boolean;
  imported?: boolean;
  subbase?: boolean;
}) {
  const [s, render] = useState(
      subbase
        ? subbaseDraft
        : imported
          ? importedDraft
          : floor
            ? floorDraft
            : foundationDraft,
    ),
    [tab, select] = useState(0),
    [message, msg] = useState("");
  const sheet = useSheet(),
    { footingLines, stripLines, raftLines, fillLines } = sheet;
  const sources = useMemo(
    () => [
      ...footingLines.map((l) => ({ ...l, kind: "isolated" })),
      ...stripLines.map((l) => ({ ...l, kind: "strip" })),
      ...raftLines.map((l) => ({ ...l, kind: "raft" })),
    ],
    [footingLines, stripLines, raftLines],
  );
  function change(p: Partial<Draft>) {
    const draft = { ...s, ...p };
    if (
      p.profiles ||
      p.parts ||
      p.floors ||
      p.tests ||
      p.zones ||
      p.elements ||
      p.materials
    ) {
      draft.line = initialLine;
      draft.separate = false;
    }
    if (subbase) subbaseDraft = draft;
    else if (imported) importedDraft = draft;
    else if (floor) floorDraft = draft;
    else foundationDraft = draft;
    render(draft);
    msg("");
  }
  const calc = useMemo(
    () =>
      attempt(
        () =>
          imported
            ? importedGeometry(s.floors, s.elements, s.profiles)
            : floor
              ? floorGeometry(s.floors, s.elements)
              : fillGeometry(s.zones, s.elements, sources),
        t,
      ),
    [imported, s.profiles, floor, s.floors, s.zones, s.elements, sources, t],
  );
  const g = calc.value;
  const fg = floor ? (g as FloorGeometry | undefined) : undefined;
  const ig = imported ? (g as ImportedGeometry | undefined) : undefined;
  const records = attempt(() => (imported ? receipts(s.materials) : []), t);
  const tests = attempt(() => floorChecks(s.tests, s.materials), t);
  const balance = useMemo(
    () =>
      attempt(
        () =>
          ig
            ? importedBalance(ig, s.materials)
            : fg
              ? floorBalance(fg, s.materials)
              : g
                ? fillBalance(g, s.materials)
                : undefined,
        t,
      ),
    [ig, fg, g, s.materials, t],
  );
  const results = balance.value;
  const lots = imported ? (results as ImportedLot[] | undefined) : undefined;
  const states = subbase
    ? s.materials.map((m, i) => {
        const q = m.aggregate;
        const sieveResult = q ? attempt(() => grading(q), t).value : null;
        const rc = lots?.[i]?.passed;
        return compliance([
          sieveResult?.passed,
          q?.sample.trim() ? true : null,
          rc === false ? false : m.report.trim() ? rc : null,
          ...(tests.value
            ?.filter((test) => test.material.trim() === m.id.trim())
            .map((test) => test.passed) ?? [null]),
        ]);
      })
    : [];
  const line = fields(s.line, (p) => change({ line: { ...s.line, ...p } })),
    ref = fields(s, (p) =>
      change(
        ["reference", "edition", "source", "clause"].some((k) => k in p)
          ? { ...p, status: "review" }
          : p,
      ),
    );
  const types = {
    foundation: t("الأساس", "Footing"),
    blinding: t("خرسانة النظافة", "Blinding"),
    column: t("عمود", "Column"),
    beam: t("ميدة", "Ground beam"),
    pipe: t("أنبوب أفقي", "Horizontal pipe"),
    layer: t("طبقة مشغولة", "Occupied layer"),
    other: t("عنصر آخر", "Other"),
  };
  function submit() {
    const result = attempt(() => {
      check(
        g &&
          g.net.gt(0) &&
          results &&
          s.separate &&
          s.scope.trim() &&
          s.report.trim(),
        "أكمل الحصر وسند النطاق والتقرير وأكد الفصل",
        "Complete takeoff, scope, report and separation",
      );
      check(
        results.every(
          (r) =>
            r.m.approval.trim() &&
            r.passed !== false &&
            (!r.m.proctor || (r.passed && r.m.report.trim())),
        ),
        "يلزم اعتماد المواد ومطابقة الفحوصات المدخلة وتوثيقها",
        "Approve materials and document passing tests",
      );
      check(
        s.status !== "verified" ||
          [s.reference, s.edition, s.clause, s.source].every((x) => x.trim()),
        "أكمل بيانات المرجع",
        "Complete reference metadata",
      );
      if (floor)
        check(
          tests.value && tests.value.every((r) => r.passed),
          "أكمل سند الفحوصات وحدودها وتحقق من مطابقتها",
          "Document limits and resolve failed tests",
        );
      if (subbase) {
        check(
          states.every((v) => v === true) &&
            s.materials.every((m) => m.supply?.basis.trim()) &&
            Object.values(s.parts).every(Boolean),
          "يلزم توثيق الصنف والفاقد ونطاق العقد ومطابقة الفحوصات",
          "Document class, loss and scope and resolve all tests",
        );
        check(
          !fillLines.some(
            (l) =>
              l.subbase &&
              (JSON.parse(l.audit) as Draft).materials.some((b) =>
                s.materials.some((m) => m.id.trim() === b.id.trim()),
              ),
          ),
          "الدفعة مسجلة سابقاً",
          "Lot already booked",
        );
      } else if (imported) {
        check(
          lots?.some((r) => r.imported?.gt(0)),
          "لا توجد حاجة صافية لتربة مستوردة",
          "No net imported material requirement",
        );
        check(
          lots &&
            lots.every(
              (r) =>
                r.m.supply!.basis.trim() &&
                (!r.used?.gt(0) || r.m.supply!.localApproval.trim()),
            ) &&
            Object.values(s.parts).every(Boolean),
          "أكمل سند الفاقد واعتماد المحلي ونطاق كل عمل",
          "Document loss basis, local approval and work scopes",
        );
        const booked = fillLines
          .filter((l) => l.imported)
          .flatMap((l) => (JSON.parse(l.audit) as Draft).materials);
        receipts(
          s.materials,
          receipts(booked).map((r) => r.ticket),
        );
        check(
          s.materials.every(
            (m) => !booked.some((b) => b.id.trim() === m.id.trim()),
          ),
          "رمز دفعة منقول سابقاً",
          "Lot already booked",
        );
      }
      const zones = (
        imported ? [...s.floors, ...s.profiles] : floor ? s.floors : s.zones
      ).map((z) => z.id.trim());
      check(
        !fillLines.some((l) => l.zones.some((id) => zones.includes(id))),
        "منطقة منقولة سابقاً",
        "Zone already transferred",
      );
      if (
        sheet.compactionLines.some((l) =>
          l.zones.some((id) => zones.includes(id)),
        )
      )
        check(
          (imported && s.parts.compact === "separate") ||
            (s.line.exception.trim() &&
              s.line.exception.trim() !== s.line.contract.trim()),
          "الحدل منقول لهذه المنطقة. افصله عن السعر أو أرفق سند استثناء مستقل",
          "Compaction already billed here. Separate it from the rate or document an exception",
        );
      if (imported)
        importedGeometry(
          s.floors,
          s.elements,
          s.profiles,
          fillLines.flatMap((l) => JSON.parse(l.audit).cells),
        );
      else if (floor)
        floorGeometry(
          s.floors,
          s.elements,
          fillLines.flatMap((l) => JSON.parse(l.audit).cells),
        );
      else
        fillGeometry(
          s.zones,
          s.elements,
          sources,
          fillLines.flatMap((l) => JSON.parse(l.audit).cells),
        );
      const included =
        !floor &&
        s.zones.some(
          (z) =>
            z.source === "prior" &&
            sources.some(
              (l) =>
                l.id === z.item &&
                JSON.parse(l.audit).scope?.fill === "included",
            ),
        );
      const item = approve(
        s.line,
        [],
        included,
        [
          ...sheet.lines,
          ...sheet.soilLines,
          ...sources,
          ...sheet.trenchLines,
          ...sheet.bulkLines,
          ...fillLines,
          ...sheet.compactionLines,
        ].map((l) => l.id),
      );
      return {
        ...item,
        engineering:
          item.unit === "m3"
            ? (lots ? sum(lots.map((r) => r.placed)) : g.net).toFixed()
            : undefined,
        before: item.unit === "m3" && !lots ? g.gross.toFixed() : undefined,
        supplies: results?.map((r) => ({
          id: r.m.id,
          kind: r.m.kind,
          loose: r.loose.toFixed(),
        })),
        floor,
        imported: imported && !subbase,
        subbase,
        basis: item.unit,
        zones,
        audit: JSON.stringify({ ...s, cells: g.cells }),
      };
    }, t);
    if (!result.value) return msg(result.error);
    set({ fillLines: [...fillLines, result.value] });
    msg(t("نُقل المقبول إلى الجدول", "Accepted quantity transferred"));
  }
  const stats = [
    ...(lots
      ? [
          ...(subbase
            ? []
            : [
                [
                  t("المستورد الصافي كغ", "Net imported kg"),
                  f(sum(lots.map((r) => r.imported!))),
                ],
              ]),
          [t("التجهيز كغ", "Supply kg"), f(sum(lots.map((r) => r.supply)))],
          [t("الفاقد كغ", "Lost kg"), f(sum(lots.map((r) => r.lost)))],
          [
            t("النقلات المخططة", "Planned trips"),
            lots.every((r) => r.trips)
              ? f(sum(lots.map((r) => r.trips!.trips)))
              : "—",
          ],
          ...(subbase
            ? []
            : [
                [
                  t("ساعات متتابعة", "Sequential hours"),
                  lots.every((r) => r.hours)
                    ? f(sum(lots.map((r) => r.hours!)))
                    : "—",
                ],
              ]),
        ]
      : []),
    ...(floor ? [[t("الحفر المستقل م³", "Separate cut m³"), f(fg?.cut)]] : []),
    [
      floor
        ? t("الردم الإجمالي م³", "Gross fill m³")
        : t("حيز الحفر م³", "Excavation zone m³"),
      f(g?.gross),
    ],
    [t("المشغول م³", "Occupied m³"), f(g?.occupied)],
    [t("المحدول الصافي م³", "Net compacted m³"), f(g?.net)],
    [
      imported
        ? t("المفكك من المصدر م³", "Loose supply m³")
        : t("المفكك م³", "Loose m³"),
      f(results && sum(results.map((r) => r.loose))),
    ],
    [
      imported
        ? t("الطبيعي من المصدر م³", "Bank supply m³")
        : t("الطبيعي م³", "Bank m³"),
      f(
        results?.every((r) => r.bank) ? sum(results.map((r) => r.bank!)) : null,
      ),
    ],
    [
      t("الكتلة الجافة كغ", "Dry mass kg"),
      f(results && sum(results.map((r) => r.mass))),
    ],
    [t("المنفذ", "Executed") + " · " + s.line.unit, s.line.actual || "—"],
    [t("المقبول", "Accepted") + " · " + s.line.unit, s.line.accepted || "—"],
  ];
  return (
    <div className="sc">
      <div className="scTitle">
        <span>02 · {t("الأعمال الترابية", "Earthworks")}</span>
        <h2>
          {subbase
            ? t("الردم بالسبيس والحصى", "Subbase & gravel filling")
            : imported
              ? t("الردم بالتربة المستوردة", "Imported fill")
              : floor
                ? t("الردم تحت الأرضيات", "Underfloor backfilling")
                : t("الردم حول الأسس", "Foundation backfilling")}
        </h2>
        <p>
          {t(
            "الأبعاد والمناسيب بالمتر ضمن مرجع موحد. تُمسح الجلسة بإعادة التحميل.",
            "Use metres and one datum. Reload clears this session.",
          )}
        </p>
      </div>
      <div className="scLayout">
        <Card className="card scBody">
          <div className="scTabs">
            {[
              t("حدود الردم", "Fill zones"),
              t("العناصر المدفونة", "Embedded solids"),
              t("المواد والفحوصات", "Materials & tests"),
              t("المقطع والحصر", "Section & takeoff"),
              t("العقد والكيل", "Contract & BOQ"),
            ].map((label, i) => (
              <button
                key={label}
                aria-pressed={tab === i}
                onClick={() => select(i)}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 0 && floor && (
            <Floors
              subbase={subbase}
              imported={imported}
              zones={s.floors}
              edit={(floors) => change({ floors })}
              t={t}
            />
          )}
          {tab === 0 && imported && (
            <StationInputs
              rows={s.profiles}
              edit={(profiles) => change({ profiles })}
              t={t}
            />
          )}
          {tab === 0 && !floor && (
            <>
              <p>
                {t(
                  "حدّد منطقة لكل مادة أو نطاق مناسيب دون تداخل. إحداثيات المستطيل عند الركن الأدنى X وY.",
                  "Use separate zones or elevation bands per material. Enter the minimum X and Y corner of each rectangle.",
                )}
              </p>
              {s.zones.map((z, i) => {
                const edit = (p: Partial<typeof z>) =>
                  change({
                    zones: s.zones.map((v, j) =>
                      j === i
                        ? { ...v, ...p, confirmed: p.confirmed ?? false }
                        : v,
                    ),
                  });
                const input = fields(z, edit);
                return (
                  <fieldset key={i}>
                    <legend>{z.id}</legend>
                    <div className="scFields">
                      {input("id", "Zone ID")}
                      {input("material", t("رمز المادة", "Material ID"))}
                      <Field
                        label={t("الأساس", "Foundation")}
                        value={z.foundation}
                        options={{
                          isolated: t("منفصل", "Isolated"),
                          strip: t("شريطي", "Strip"),
                          raft: t("حصيري", "Raft"),
                          custom: t("مخصص", "Custom"),
                        }}
                        change={(foundation) =>
                          edit({ foundation, item: "", source: "box" })
                        }
                      />
                      {input("source", t("مصدر الحفر", "Excavation"), {
                        box: t("أبعاد مستطيلة", "Rectangle"),
                        manual: t("حصر يدوي", "Manual survey"),
                        ...(z.foundation === "custom"
                          ? {}
                          : {
                              prior: t(
                                "حفر موقّع من BOQ",
                                "Located cut from BOQ",
                              ),
                            }),
                      })}
                      {input("bottom", t("منسوب القاع", "Bottom elevation"))}
                      {input("top", t("منسوب نهاية الردم", "Fill level"))}
                      {z.source === "box" ? (
                        <>
                          {input("x", "X")}
                          {input("y", "Y")}
                          {input("length", t("الطول X", "Length X"))}
                          {input("width", t("العرض Y", "Width Y"))}
                        </>
                      ) : z.source === "prior" ? (
                        input("item", "BOQ", {
                          "": "—",
                          ...Object.fromEntries(
                            sources
                              .filter(
                                (l) =>
                                  l.kind === z.foundation &&
                                  JSON.parse(l.audit).mapped,
                              )
                              .map((l) => [
                                l.id,
                                l.id + " · " + l.zones.join(", "),
                              ]),
                          ),
                        })
                      ) : (
                        <>
                          {input(
                            "gross",
                            t(
                              "الحفر بين المنسوبين م³",
                              "Cut between levels m³",
                            ),
                          )}
                          {input(
                            "occupied",
                            t(
                              "اتحاد العناصر داخل الحيز م³",
                              "Occupied union within zone m³",
                            ),
                          )}
                          {tick(
                            t(
                              "أكدت حدود الحصر وعدم التداخل. لا تُطبق عناصر الرسم على الحجم اليدوي.",
                              "I confirmed clipped volumes and no overlaps. Drawn elements do not affect manual volumes.",
                            ),
                            z.confirmed,
                            (confirmed) => edit({ confirmed }),
                          )}
                        </>
                      )}
                    </div>
                    {s.zones.length > 1 && (
                      <Button
                        variant="quiet"
                        onClick={() =>
                          change({ zones: s.zones.filter((v) => v !== z) })
                        }
                      >
                        {t("حذف المنطقة", "Remove zone")}
                      </Button>
                    )}
                  </fieldset>
                );
              })}
              <Button
                onClick={() => change({ zones: [...s.zones, fillZone()] })}
              >
                {t("إضافة منطقة", "Add zone")}
              </Button>
            </>
          )}
          {tab === 1 && (
            <>
              <p>
                {t(
                  "تُقص العناصر عند حدود جميع المناطق الموقعة، ويُنسب التداخل لأول عنصر. أدخل الركن الأدنى للمستطيل أو مركز بداية الأنبوب أفقياً ومنسوب أسفله الخارجي. تمثيل الدائرة بمضلع مكافئ المساحة من 96 ضلعاً تقريبي عند التقاطعات.",
                  "Solids clip to all mapped zones. First element owns overlaps. Enter minimum box corner or pipe start centre in plan and outer underside elevation. Equal-area 96-sided pipes approximate intersections.",
                )}
              </p>
              {s.elements.map((e, i) => {
                const input = fields(e, (p) =>
                  change({
                    elements: s.elements.map((v, j) =>
                      j === i ? { ...v, ...p } : v,
                    ),
                  }),
                );
                return (
                  <fieldset key={i}>
                    <legend>E{i + 1}</legend>
                    <div className="scFields">
                      {input("kind", t("العنصر", "Element"), types)}
                      {input("x", "X")}
                      {input("y", "Y")}
                      {input("bottom", t("منسوب الأسفل", "Base level"))}
                      {input("length", t("الطول", "Length"))}
                      {e.kind === "pipe" ? (
                        <>
                          {input(
                            "width",
                            t("القطر الخارجي", "Outside diameter"),
                          )}
                          {input("axis", t("الاتجاه", "Axis"), {
                            x: "+X",
                            y: "+Y",
                          })}
                        </>
                      ) : (
                        <>
                          {input("width", t("العرض", "Width"))}
                          {input("height", t("الارتفاع", "Height"))}
                        </>
                      )}
                    </div>
                    <Button
                      variant="quiet"
                      onClick={() =>
                        change({ elements: s.elements.filter((v) => v !== e) })
                      }
                    >
                      {t("حذف العنصر", "Remove element")}
                    </Button>
                  </fieldset>
                );
              })}
              <Button
                onClick={() =>
                  change({ elements: [...s.elements, embedded()] })
                }
              >
                {t("إضافة عنصر", "Add element")}
              </Button>
            </>
          )}
          {tab === 2 && (
            <>
              <p>
                {subbase
                  ? t(
                      "هذه الحاسبة للسبيس والحصى فقط. افصل طبقة الأساس الحصوية والردم الاعتيادي. أدخل متطلبات الصنف من جدول العقد وأضف الفحوصات المشروطة فقط.",
                      "For subbase and gravel fill only. Keep base course and ordinary fill separate. Use the specified class envelope and add applicable tests.",
                    )
                  : t(
                      "استخدم رمزاً مستقلاً لكل مادة ونتيجة بروكتور متجانسة. لا تعتمد ناتج الحفر دون فحوصات وموافقة. السماكة المفككة المكافئة تفترض ثبات المساحة.",
                      "Use distinct IDs for different materials and Proctor records. Test and approve excavated soil before reuse. Equivalent loose thickness assumes equal area.",
                    )}
              </p>
              {floor && (
                <>
                  <p>
                    {t(
                      "خصّص رمز دفعة مختلفاً لكل طبقة ومنطقة، ووزع الكتلة المتاحة بينها مرة واحدة.",
                      "Use one lot ID per zone and course. Assign each share of approved stock once.",
                    )}
                  </p>
                  <Tests
                    tests={s.tests}
                    edit={(tests) => change({ tests })}
                    results={tests.value}
                    t={t}
                  />
                  {tests.error && <p role="status">{tests.error}</p>}
                </>
              )}
              {s.materials.map((m, i) => (
                <fieldset key={i}>
                  <legend>{m.id}</legend>
                  <Material
                    subbase={subbase}
                    imported={imported}
                    floor={floor}
                    m={m}
                    t={t}
                    edit={(p) =>
                      change({
                        materials: s.materials.map((v, j) =>
                          j === i ? { ...v, ...p } : v,
                        ),
                      })
                    }
                  />
                  {s.materials.length > 1 && (
                    <Button
                      variant="quiet"
                      onClick={() =>
                        change({
                          materials: s.materials.filter((v) => v !== m),
                        })
                      }
                    >
                      {t("حذف المادة", "Remove material")}
                    </Button>
                  )}
                </fieldset>
              ))}
              <Button
                onClick={() =>
                  change({ materials: [...s.materials, fillMaterial()] })
                }
              >
                {t("إضافة مادة", "Add material")}
              </Button>
            </>
          )}
          {tab === 3 && g && (
            <>
              {ig?.blocks.map((b) => (
                <StationView key={b.row.z.id} block={b} t={t} />
              ))}
              {fg ? (
                <FloorResults
                  g={fg}
                  t={t}
                  lifts={Object.fromEntries(
                    s.materials.map((m) => [m.id.trim(), m.lift]),
                  )}
                />
              ) : (
                g.rows.map((r) => (
                  <Section
                    key={r.z.id}
                    t={t}
                    row={r}
                    lift={
                      s.materials.find(
                        (m) => m.id.trim() === r.z.material.trim(),
                      )?.lift ?? ""
                    }
                  />
                ))
              )}
              <Table
                heads={[
                  "Zone",
                  t("العنصر", "Element"),
                  t("الاستقطاع م³", "Deduction m³"),
                ]}
                rows={g.rows.flatMap((r) =>
                  r.deductions.map((d, i) => [
                    r.z.id,
                    "E" +
                      (i + 1) +
                      " · " +
                      types[s.elements[i]!.kind as keyof typeof types],
                    f(d),
                  ]),
                )}
              />
              {g.rows.map((r) => (
                <p key={r.z.id} className="scMath">
                  {r.z.id} · {r.z.material} · V = {f(r.gross)} − {f(r.occupied)}{" "}
                  = {f(r.net)} m³
                </p>
              ))}
              <p className="scMath">
                ΣV = {g.rows.map((r) => f(r.net)).join(" + ")} = {f(g.net)} m³
              </p>
            </>
          )}
          {imported && (tab === 2 || tab === 3) && (
            <>
              {subbase ? (
                lots && <AggregateSummary lots={lots} states={states} t={t} />
              ) : (
                <SourceResults lots={lots} records={records.value} t={t} />
              )}
              {records.error && <p role="status">{records.error}</p>}
            </>
          )}
          {(tab === 2 || tab === 3) && results && (
            <>
              <Table
                heads={[
                  "ID",
                  t("محدول م³", "Fill m³"),
                  t("مفكك م³", "Loose m³"),
                  t("طبيعي م³", "Bank m³"),
                  "kg",
                  "Proctor",
                  "ρ target",
                  "RC %",
                  t("المطلوب %", "Required %"),
                  t("نتيجة الحدل", "Compaction result"),
                ]}
                rows={results.map((r) => [
                  r.m.id,
                  f(r.v),
                  f(r.loose),
                  f(r.bank),
                  f(r.mass),
                  r.m.proctor,
                  f(r.target),
                  f(r.rc),
                  r.m.required,
                  r.passed === null
                    ? statusLabel(null, t)
                    : r.passed
                      ? t("مطابق", "Pass")
                      : t("غير مطابق", "Fail"),
                ])}
              />
              {results.map((r) => (
                <div key={r.m.id}>
                  <Detail subbase={subbase} imported={imported} t={t} r={r} />
                  {fg && !imported && <LiftTable g={fg} r={r} t={t} />}
                </div>
              ))}
            </>
          )}
          {tab === 4 && (
            <>
              <p>
                {t(
                  "يحتاج النص العراقي إلى مراجعة رسمية. توثيق المستخدم لا يغيّر الحسابات. تُنقل الكمية المقبولة فقط.",
                  "Verify applicable Iraqi text. User evidence does not change calculations. Only accepted quantities transfer.",
                )}
              </p>
              <div className="scFields">
                {imported && (
                  <p>
                    {t(
                      "لأعمال الطرق أدخل الفقرة والإصدار المنطبقين من المواصفات العامة للطرق والجسور حسب العقد.",
                      "For roads enter the applicable Roads and Bridges clause and edition per contract.",
                    )}
                  </p>
                )}
                {ref("reference", t("المواصفة ورقمها", "Standard and number"))}
                {ref("edition", t("الإصدار", "Edition"))}
                {ref("clause", t("الفقرة", "Clause"))}
                {ref("source", t("المصدر", "Source"))}
                {ref("status", t("حالة التوثيق", "Verification"), {
                  review: t("يحتاج إلى مراجعة", "Needs review"),
                  verified: t(
                    "تم التحقق رسمياً وفق السند",
                    "Officially verified per evidence",
                  ),
                  unavailable: t("المرجع غير متوفر", "Unavailable"),
                })}
                {ref(
                  "report",
                  t(
                    "التقرير الجيوتقني وإصداره",
                    "Geotechnical report and edition",
                  ),
                )}
                {ref(
                  "scope",
                  t("نطاق السعر والنقل", "Rate and transport scope"),
                )}
                {line("id", "Item ID")}
                <Field
                  label={t("وحدة الدفع", "Contract unit")}
                  options={{
                    m3: "m³",
                    m2: "m²",
                    t: "t",
                    ls: t("مقطوعية", "LS"),
                  }}
                  value={s.line.unit}
                  change={(unit) => change({ line: { ...initialLine, unit } })}
                />
                {line("planned", t("المخطط", "Planned"))}
                {line("actual", t("المنفذ", "Executed"))}
                {line("accepted", t("المقبول للدفع", "Accepted for payment"))}
                {line("contract", t("سند العقد", "Contract clause"))}
                {line("approval", t("قبول المشرف", "Engineer approval"))}
                {line(
                  "exception",
                  t(
                    "سند استثناء عند شمول الحفر للردم",
                    "Exception if excavation includes fill",
                  ),
                )}
              </div>
              {imported && (
                <ScopeFields
                  value={s.parts}
                  edit={(parts) => change({ parts })}
                  t={t}
                />
              )}
              {s.line.unit === "m3" && g && (!imported || lots) && (
                <Button
                  variant="outline"
                  onClick={() =>
                    change({
                      line: {
                        ...s.line,
                        planned: (lots
                          ? sum(lots.map((r) => r.placed))
                          : g.net
                        ).toFixed(),
                      },
                    })
                  }
                >
                  {imported && !subbase
                    ? t(
                        "نسخ المستورد المحدول فقط",
                        "Copy compacted imported only",
                      )
                    : t("نسخ المحدول إلى المخطط", "Copy compacted to planned")}
                </Button>
              )}
              {tick(
                subbase
                  ? t(
                      "فصلت طبقة الأساس الحصوية والردم السابق والنقل والفاقد عن الكمية المستحقة حسب العقد.",
                      "I separated base course, previous fill, haulage and losses according to contract.",
                    )
                  : imported
                    ? t(
                        "تحققت من عدم تكرار ردم الأسس والأرضيات والسبيس والنقل ومن فصل الفاقد والمرفوض عن استحقاق الدفع.",
                        "I excluded duplication with foundation fill, floor fill, subbase and transport and separated losses and rejects from payment.",
                      )
                    : floor
                      ? t(
                          "تحققت من فصل ردم الأسس والحفر والسبيس المستقل والخرسانة والعزل والنقل وأي ردم سابق وفق العقد.",
                          "I checked separation from foundation fill, cut, separate subbase, concrete, insulation, haulage and prior fill.",
                        )
                      : t(
                          "تحققت من فصل الحفر والخرسانة وردم الأرضيات والإحاطة الرملية والنقل وأي ردم سابق وفق العقد.",
                          "I checked separation from excavation, concrete, floor fill, sand surround, haulage and prior fill per contract.",
                        ),
                s.separate,
                (separate) => change({ separate }),
              )}
              <Button onClick={submit}>
                {t("نقل المقبول إلى BOQ", "Transfer accepted to BOQ")}
              </Button>
              <p role="status">{message}</p>
              <a href="#/boq">{t("فتح جدول الكميات", "View BOQ")}</a>
            </>
          )}
          {(calc.error || (tab > 1 && balance.error)) && (
            <p role="status" className="scError">
              {calc.error || balance.error}
            </p>
          )}
        </Card>
        <Card className="card scStats">
          <h2>{t("نتائج الردم", "Backfill quantities")}</h2>
          <Estimate
            t={t}
            path={
              subbase
                ? "subbase"
                : imported
                  ? "imported"
                  : floor
                    ? "underfloor"
                    : "backfill"
            }
            net={lots ? sum(lots.map((r) => r.placed)) : g?.net}
            gross={lots ? undefined : g?.gross}
            inputs={s}
            id={s.line.id}
            assign={(id) => change({ line: { ...s.line, id } })}
          />
          <dl aria-live="polite">
            {stats.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd dir="ltr">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}
