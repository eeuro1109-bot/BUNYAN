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
  floor,
  m,
  edit,
  t,
}: {
  floor: boolean;
  m: FillMaterial;
  edit: (p: Partial<FillMaterial>) => void;
  t: T;
}) {
  const input = fields(m, (p) =>
      edit(
        ["field", "max", "required", "kind", "report", "state", "optimum"].some(
          (k) => k in p,
        )
          ? { ...p, approval: "" }
          : p,
      ),
    ),
    truck = fields(m.truck, (p) => edit({ truck: { ...m.truck, ...p } }));
  return (
    <>
      <div className="scFields">
        {input("id", t("رمز المادة", "Material ID"))}
        {input("kind", t("نوع المادة", "Material"), {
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
        {input("bank", t("الجافة الطبيعية kg/m³", "Dry bank kg/m³"))}
        {input("loose", t("الجافة المفككة kg/m³", "Dry loose kg/m³"))}
        {input(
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
      <details>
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
      <details>
        <summary>
          {t("موازنة المادة والنقل", "Material balance and haulage")}
        </summary>
        <div className="scFields">
          {input(
            "available",
            floor
              ? t(
                  "المتاح المعتمد الجاف للدفعة كغ",
                  "Approved dry stock for this lot kg",
                )
              : t("المتاح الجاف كغ", "Available dry kg"),
          )}
          {!floor && input("reuse", t("الصالح للاستخدام %", "Reusable %"))}
          {input("haul", t("حمولة المسار", "Transport lot"), {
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
function Detail({ r, t }: { r: Result; t: T }) {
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
          t("المتاح الصالح كغ", "Reusable kg"),
          t("المستخدم كغ", "Used kg"),
          t("المستورد كغ", "Imported kg"),
          t("الفائض كغ", "Surplus kg"),
          t("الماء كغ", "Water kg"),
          t("ماء م³", "Water m³"),
          t("الرطب طن", "Wet t"),
          t("النقلات", "Trips"),
          "km",
        ]}
        rows={[
          [
            r.reusable,
            r.used,
            r.imported,
            r.surplus,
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
      {r.imported && (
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
}: {
  t: T;
  floor?: boolean;
}) {
  const [s, render] = useState(floor ? floorDraft : foundationDraft),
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
    if (p.floors || p.tests || p.zones || p.elements || p.materials) {
      draft.line = initialLine;
      draft.separate = false;
    }
    if (floor) floorDraft = draft;
    else foundationDraft = draft;
    render(draft);
    msg("");
  }
  const calc = useMemo(
    () =>
      attempt(
        () =>
          floor
            ? floorGeometry(s.floors, s.elements)
            : fillGeometry(s.zones, s.elements, sources),
        t,
      ),
    [floor, s.floors, s.zones, s.elements, sources, t],
  );
  const g = calc.value;
  const fg = floor ? (g as FloorGeometry | undefined) : undefined;
  const tests = attempt(() => floorChecks(s.tests, s.materials), t);
  const balance = useMemo(
    () =>
      attempt(
        () =>
          fg
            ? floorBalance(fg, s.materials)
            : g
              ? fillBalance(g, s.materials)
              : undefined,
        t,
      ),
    [fg, g, s.materials, t],
  );
  const results = balance.value;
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
      const zones = (floor ? s.floors : s.zones).map((z) => z.id.trim());
      check(
        !fillLines.some((l) => l.zones.some((id) => zones.includes(id))),
        "منطقة منقولة سابقاً",
        "Zone already transferred",
      );
      if (floor)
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
        ].map((l) => l.id),
      );
      return {
        ...item,
        floor,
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
      t("المفكك م³", "Loose m³"),
      f(results && sum(results.map((r) => r.loose))),
    ],
    [t("الطبيعي م³", "Bank m³"), f(results && sum(results.map((r) => r.bank)))],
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
          {floor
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
              zones={s.floors}
              edit={(floors) => change({ floors })}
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
                {t(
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
                  t("النتيجة", "Result"),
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
                    ? "—"
                    : r.passed
                      ? t("مطابق", "Pass")
                      : t("غير مطابق", "Fail"),
                ])}
              />
              {results.map((r) => (
                <div key={r.m.id}>
                  <Detail t={t} r={r} />
                  {fg && <LiftTable g={fg} r={r} t={t} />}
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
              {s.line.unit === "m3" && g && (
                <Button
                  variant="outline"
                  onClick={() =>
                    change({ line: { ...s.line, planned: g.net.toFixed() } })
                  }
                >
                  {t("نسخ المحدول إلى المخطط", "Copy compacted to planned")}
                </Button>
              )}
              {tick(
                floor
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
