import { useMemo, useState, useSyncExternalStore } from "react";
import { units } from "@bunyan/units";
import {
  boq,
  assertWorkScopes,
  materialTotals,
  type BOQEntry,
} from "../boq/store.ts";
import { fields } from "./BrickEditor.tsx";
import { takeoff, fmt } from "./takeoff.ts";
import { check, metric, optional, type Cells, type Wall } from "./brickwork.ts";
import {
  catalogue,
  groups,
  pages,
  type Page,
  type Section,
} from "./relatedCatalog.ts";
import {
  measure,
  normalized,
  freshSheet,
  methods,
  labels,
  unitOptions,
  readSheets,
  readWalls,
  guard,
  materialKey,
  needsDeduction,
  sourceWall,
  sheet,
  type Sheet,
} from "./related.ts";
type Field = ReturnType<typeof fields>;
function safe<T>(fn: () => T) {
  try {
    return fn();
  } catch {
    return null;
  }
}
function error(e: unknown) {
  return e instanceof Error ? e.message : "تعذر حفظ السجل";
}
function filter(data: Cells, query: Cells) {
  return Object.entries(query).every(
    ([k, v]) => !v || normalized(data[k]).includes(normalized(v)),
  );
}
function Filter({ query, set }: { query: Cells; set: (a: Cells) => void }) {
  const f = fields(query, (p) => set({ ...query, ...p }));
  return (
    <div className="ccGrid">
      {f("work", "بحث بالعمل أو الرمز")}
      {f("material", "المادة أو الصنف")}
      {f("floor", "الطابق")}
      {f("zone", "المنطقة")}
    </div>
  );
}
function source(r: BOQEntry) {
  const w = sourceWall(r),
    s =
      r.calculatorId === "masonry-related"
        ? safe(() => sheet.parse(JSON.parse(r.inputs)))
        : null;
  return {
    ...(w?.a ?? s?.a),
    work: r.ar,
    material: [
      w?.a.brick,
      r.specification,
      ...r.materials.map((m) =>
        [m.name, m.specification, m.grade, m.variant].join(" "),
      ),
    ].join(" "),
  };
}
function Report({ rows, materials }: { rows: BOQEntry[]; materials: boolean }) {
  const [query, set] = useState<Cells>({});
  const filtered = rows.filter(
    (r) =>
      ["masonry", "masonry-related"].includes(r.calculatorId) &&
      filter(source(r), query),
  );
  const totals = materialTotals(
    filtered.map((r) => ({
      ...r,
      materials: r.materials.filter((m) =>
        normalized(
          [m.name, m.specification, m.grade, m.variant].join(" "),
        ).includes(normalized(query.material)),
      ),
    })),
  );
  return (
    <section className="card">
      <header>
        <h3>{materials ? "مواد البناء المرحلة" : "فقرات البناء المرحلة"}</h3>
        <a href="#/boq">فتح Master BOQ</a>
      </header>
      <Filter query={query} set={set} />
      <div className="bwTable">
        <table>
          <thead>
            <tr>
              {(materials
                ? [
                    "المادة",
                    "المواصفة والصنف والمقاس",
                    "الوحدة",
                    "صافي",
                    "تجهيز",
                  ]
                : [
                    "الفقرة",
                    "الوحدة",
                    "الإجمالي",
                    "الخصم",
                    "صافي",
                    "تجهيز",
                    "منفذ",
                    "دفع",
                    "المصدر",
                  ]
              ).map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {materials
              ? totals.map((r, i) => (
                  <tr key={i}>
                    <td>{r.name}</td>
                    <td>{r.spec}</td>
                    <td>{units[r.unit as keyof typeof units].symbol.ar}</td>
                    <td>{r.net.toSignificantDigits(12).toFixed()}</td>
                    <td>{r.supply.toSignificantDigits(12).toFixed()}</td>
                  </tr>
                ))
              : filtered.map((r) => (
                  <tr key={r.id}>
                    <td>{r.ar}</td>
                    <td>{units[r.unit].symbol.ar}</td>
                    {[
                      r.gross,
                      r.deductions,
                      r.net,
                      r.supply,
                      r.actual,
                      r.payment,
                      r.evidence,
                    ].map((x, i) => (
                      <td key={i}>{x ?? "—"}</td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && <p>لا توجد فقرات مرحلة مطابقة.</p>}
      {materials && (
        <p>
          الفقرات دون مواد مستقلة ·{" "}
          {filtered.filter((r) => !r.materials.length).length} · لا تُكرّر هنا
          مواد الفقرات المشمولة أو المفصّلة من الجدار.
        </p>
      )}
    </section>
  );
}
function Lab({ s, f, edit }: { s: Sheet; f: Field; edit: (x: Sheet) => void }) {
  const { a } = s;
  const modes: Cells = { manual: "سجل المختبر" };
  if (a.item === "wallwork-8426") modes.bloom = "مساحات التزهر";
  if (
    [
      "wallwork-8424",
      "wallwork-8466",
      "wallwork-8500",
      "wallwork-8501",
      "wallwork-8505",
    ].includes(a.item ?? "")
  )
    modes.strength = "الضغط من الحمل والمساحة";
  if (a.item === "wallwork-8463") modes.void = "نسبة فراغات المقطع";
  return (
    <section className="card">
      <h3>سجل الفحص</h3>
      <div className="ccGrid">
        {f("sample", "رمز العينة أو الدفعة")}
        {f("samples", "عدد العينات")}
        {f("tests", "عدد الفحوصات")}
        {f("lab", "الجهة الفاحصة")}
        {f("report", "رقم التقرير")}
        <label>
          تاريخ الفحص
          <input
            type="date"
            value={a.date || ""}
            onChange={(e) => edit({ ...s, a: { ...a, date: e.target.value } })}
          />
        </label>
        {f("mode", "طريقة التسجيل", modes)}
        {a.mode === "strength" && (
          <>
            {f("load", "حمل الكسر kN")}
            {f("areaBasis", "أساس الفحص", { gross: "إجمالي", net: "صافي" })}
          </>
        )}
        {["strength", "void"].includes(a.mode ?? "") &&
          f("grossSection", "المساحة الإجمالية ملم²")}
        {(a.mode === "void" ||
          (a.mode === "strength" && a.areaBasis === "net")) &&
          f("netSection", "المساحة الصافية ملم²")}
        {f("result", "النتيجة المنقولة")}
        {f("resultUnit", "وحدة النتيجة أو وصفي")}
        {f("labClass", "التصنيف كما ورد بتقرير المختبر")}
      </div>
      {a.mode === "bloom" && (
        <>
          {s.faces.map((face, i) => {
            const cell = fields(face, (p) =>
              edit({
                ...s,
                faces: s.faces.map((v, j) => (i === j ? { ...v, ...p } : v)),
              }),
            );
            const percent = safe(() => {
              const L = metric(a.u);
              return face.affected
                ? optional(face.affected)
                    .div(L(face.l).mul(L(face.h)))
                    .mul(100)
                : null;
            });
            return (
              <div className="ccGrid" key={face.id}>
                {cell("l", "طول الوجه")}
                {cell("h", "عرض الوجه")}
                {cell("affected", "المتأثر م²")}
                {percent && percent.lte(100) && (
                  <svg viewBox="0 0 150 45" aria-label="نسبة المساحة المتأثرة">
                    <rect
                      width="140"
                      height="14"
                      fill="currentColor"
                      opacity=".15"
                    />
                    <rect
                      width={percent.mul(1.4).toNumber()}
                      height="14"
                      fill="#bd8245"
                    />
                    <text x="70" y="36" textAnchor="middle" fill="currentColor">
                      {fmt(percent)}%
                    </text>
                  </svg>
                )}
                <button
                  onClick={() =>
                    edit({ ...s, faces: s.faces.filter((_, j) => j !== i) })
                  }
                >
                  حذف الوجه
                </button>
              </div>
            );
          })}
          <button
            onClick={() =>
              edit({ ...s, faces: [...s.faces, { id: crypto.randomUUID() }] })
            }
          >
            إضافة وجه
          </button>
        </>
      )}
      <p>
        النتائج المحسوبة قياسات فقط. التصنيف والقبول من الجهة المختبرية وفق
        طريقة الفحص الموثقة.
      </p>
    </section>
  );
}
function Diagram({ a }: { a: Cells }) {
  const figure = safe(() => {
    const L = metric(a.u);
    if (a.method === "lintel") {
      const w = L(a.span),
        left = L(a.left, true),
        right = L(a.right, true),
        scale = 300 / w.add(left).add(right).toNumber();
      return (
        <>
          <rect x="10" y="18" width="300" height="19" fill="#be8153" />
          <rect x="10" y="37" width={left.toNumber() * scale} height="44" />
          <rect
            x={310 - right.toNumber() * scale}
            y="37"
            width={right.toNumber() * scale}
            height="44"
          />
          <text x="160" y="64" textAnchor="middle">
            {fmt(w)} m
          </text>
        </>
      );
    }
    if (a.method === "seal") {
      const b = L(a.b),
        h = L(a.h),
        k = Math.min(170 / b.toNumber(), 55 / h.toNumber());
      return (
        <>
          <rect
            x="15"
            y="10"
            width={b.toNumber() * k}
            height={h.toNumber() * k}
            fill="#be8153"
          />
          <text x="160" y="84" textAnchor="middle">
            {fmt(b)} × {fmt(h)} m
          </text>
        </>
      );
    }
    if (a.method === "grid") {
      const nx = L(a.span, true).div(L(a.dx)).ceil().toNumber(),
        ny = L(a.rise, true).div(L(a.dy)).ceil().toNumber();
      if ((nx + 1) * (ny + 1) > 1200) return null;
      return Array.from({ length: (nx + 1) * (ny + 1) }, (_, i) => (
        <circle
          key={i}
          cx={8 + (300 * (i % (nx + 1))) / (nx || 1)}
          cy={6 + (77 * Math.floor(i / (nx + 1))) / (ny || 1)}
          r="2"
        />
      ));
    }
    return null;
  });
  return figure ? (
    <svg
      viewBox="0 0 320 95"
      style={{ maxWidth: 440, width: "100%" }}
      fill="currentColor"
      role="img"
      aria-label="رسم توضيحي للقياس"
    >
      {figure}
    </svg>
  ) : null;
}
export default function Related({ page }: { page: Page }) {
  useSyncExternalStore(boq.subscribe, boq.revision);
  const scope = JSON.stringify([boq.storageScope, boq.projectId, boq.user]);
  const rows = boq.getBOQItems();
  if (page === "materials" || page === "bill")
    return (
      <div className="bw">
        <Report
          key={scope + page}
          rows={rows}
          materials={page === "materials"}
        />
      </div>
    );
  return <Editor key={scope + page} section={page} scope={scope} rows={rows} />;
}
function Editor({
  section,
  scope,
  rows,
}: {
  section: Section;
  scope: string;
  rows: BOQEntry[];
}) {
  const [s, set] = useState(() => freshSheet(section)),
    [saved, store] = useState(() => safe(() => readSheets(scope))),
    [walls] = useState(() => safe(() => readWalls(scope))),
    [query, search] = useState<Cells>({}),
    [msg, tell] = useState(""),
    [review, approve] = useState(false);
  const { a } = s,
    wall = walls?.find((x) => x.id === a.wall),
    posted = rows.find(
      (r) => r.calculatorId === "masonry-related" && r.recordId === s.id,
    );
  const related = rows.find((r) => r.id === a.link);
  const group = groups[a.group ?? ""],
    method = methods[a.method ?? ""];
  const choices = Object.fromEntries(
    Object.entries(groups)
      .filter(([, g]) => g.section === section)
      .map(([k, g]) => [k, g.title]),
  );
  const items = catalogue.filter((i) => i.group === a.group);
  const sources = useMemo(
    () => (wall ? safe(() => takeoff(wall)) : null),
    [wall],
  );
  const result = useMemo(() => {
    try {
      return { q: measure(s, wall) };
    } catch (e) {
      return { error: error(e) };
    }
  }, [s, wall]);
  const q = result.q;
  function edit(x: Sheet) {
    set(x);
    approve(false);
    tell("");
  }
  function patch(p: Cells) {
    const next = { ...a, ...p };
    if ("group" in p || "item" in p) {
      const def = items.find((i) => i.id === p.item);
      const data = {
        ...freshSheet(section).a,
        group: next.group ?? "",
        item: p.item ?? "",
        unit: def?.unit ?? "",
        method: section === "tests" ? "lab" : "direct",
        scope: a.scope ?? "",
        floor: a.floor ?? "",
        zone: a.zone ?? "",
        wall: a.wall ?? "",
        u: a.u ?? "mm",
      };
      edit({ ...s, a: data, faces: [] });
      return;
    }
    if ("billing" in p && a.billing === "reference") {
      for (const k of ["link", "source", "qty", "pay", "actual", "scope"])
        delete next[k];
    }
    if ("wall" in p) {
      const target = walls?.find((x) => x.id === p.wall);
      next.floor = target?.a.floor ?? "";
      next.zone = target?.a.zone ?? "";
      next.hole = "";
      next.layer = "";
      next.component = "";
    }
    if ("method" in p || "unit" in p) {
      for (const k of [
        "qty",
        "cut",
        "actual",
        "pay",
        "waste",
        "seam",
        "lap",
        "component",
        "layer",
        "recovery",
        "packMl",
      ])
        delete next[k];
      const allowed = methods[next.method ?? ""]?.[1] ?? [];
      if (allowed.length && !allowed.includes(next.unit ?? ""))
        next.unit = allowed[0]!;
    }
    if ("component" in p) {
      const m = sources?.items.find((i) => materialKey(i) === p.component);
      if (m) {
        next.unit = m.unit;
        next.description = m.name;
        next.billing = "separate";
      }
    }
    if ("link" in p) {
      const r = rows.find((r) => r.id === p.link);
      if (r)
        Object.assign(next, {
          scope: r.elementId || r.id,
          method: "direct",
          qty: r.net,
          unit:
            units[r.unit].kind === "contractual" && !(r.unit in unitOptions)
              ? units[r.unit].base
              : r.unit,
          source: r.ar,
          cut: "",
          waste: "",
          seam: "",
          lap: "",
          material: "",
        });
    }
    edit({ ...s, a: next });
  }
  const f = fields(a, patch);
  function persist(next: Sheet[]) {
    check(
      saved && JSON.stringify(readSheets(scope)) === JSON.stringify(saved),
      "تغير السجل. أعد فتح القسم لتحديثه",
    );
    localStorage.setItem("bunyan.wallwork.v1:" + scope, JSON.stringify(next));
    store(next);
  }
  function run(fn: () => void) {
    try {
      fn();
    } catch (e) {
      tell(error(e));
    }
  }
  function save(post: boolean) {
    run(() => {
      check(q && saved, "راجع الحقول");
      guard(s, wall, saved);
      if (wall)
        check(
          JSON.stringify(readWalls(scope).find((x) => x.id === wall.id)) ===
            JSON.stringify(wall),
          "تغيّر الجدار. أعد فتح القسم",
        );
      if (a.billing === "reference")
        check(
          related && !posted,
          "حدد الفقرة الأصلية وتأكد من عدم وجود ترحيل مستقل",
        );
      if (posted)
        check(
          a.billing === "separate" &&
            posted.unit === q.entry.unit &&
            posted.libraryItemId === q.entry.libraryItemId,
          "راجع الفقرة المرحلة قبل تغيير هويتها أو شمولها",
        );
      const next = [...saved.filter((v) => v.id !== s.id), s];
      if (a.billing !== "reference") {
        const entries = next
          .filter((x) => x.a.billing !== "reference")
          .flatMap((x) => {
            const v = safe(() =>
              measure(
                x,
                walls?.find((y) => y.id === x.a.wall),
              ),
            );
            return v ? [v.entry] : [];
          });
        assertWorkScopes(entries);
        if (wall && q.materials.length)
          check(
            !q.materials.some((m) =>
              sources?.items.some((x) => materialKey(x) === materialKey(m)),
            ),
            "مادة محسوبة في الجدار. اختر فصل دفع المادة دون تكرار التوريد.",
          );
      }
      if (post) {
        check(
          review && a.billing === "separate" && q.payable && a.rule?.trim(),
          "يلزم سند وكمية دفع صريحان ومراجعة النطاق",
        );
        if (wall && a.method === "component") {
          const owner = rows.find(
            (r) => r.calculatorId === "masonry" && r.recordId === wall.id,
          );
          check(
            owner &&
              JSON.parse(owner.inputs).split?.includes(a.component) &&
              JSON.stringify(sourceWall(owner)) === JSON.stringify(wall),
            "احفظ التفصيل ثم رحّل الجدار بعد تعديل نطاق سعره أولاً",
          );
        }
      }
      persist(next);
      if (post) {
        boq.addBOQItem(q.entry);
        approve(false);
      }
      tell(
        post
          ? "تم تحديث جدول الكميات"
          : a.billing === "included" || a.method === "component"
            ? "حُفظ الربط. راجع الجدار وأعد ترحيله لتحديث نطاقه."
            : "حُفظ السجل المحلي",
      );
    });
  }
  const unitChoices = method?.[1].length
    ? Object.fromEntries(method[1].map((k) => [k, unitOptions[k]!]))
    : unitOptions;
  const reference = a.billing === "reference";
  return (
    <div className="bw">
      <section className="card">
        <header>
          <h3>{pages[section]}</h3>
          <button onClick={() => edit(freshSheet(section))}>فقرة جديدة</button>
          <a href="#/boq">Master BOQ</a>
        </header>
        {(!saved || !walls) && (
          <p role="alert">تعذرت قراءة سجل محلي. لن يُستبدل السجل التالف.</p>
        )}
        <div className="ccGrid">
          {f("group", "المجموعة", choices)}
          {f("item", "الفقرة", {
            ...Object.fromEntries(items.map((i) => [i.id, i.name])),
            custom: "فقرة مخصصة",
          })}
          {f("description", "وصف العمل")}
          {f("mark", "رمز القياس الفريد")}
          {f(
            "wall",
            "الجدار المحفوظ",
            Object.fromEntries(
              (walls ?? []).map((x) => [
                x.id,
                [x.a.code, x.a.brick, x.a.floor, x.a.zone, x.a.location]
                  .filter(Boolean)
                  .join(" · "),
              ]),
            ),
          )}
          {!wall && f("scope", "معرّف النطاق المشترك")}
          {f("zone", "المنطقة")}
          {f("floor", "الطابق")}
          {f("billing", "التعاقد", {
            separate: "قياس مستقل",
            included: "مشمول بسعر الجدار",
            reference: "محسوب في فقرة أخرى · مرجع فقط",
          })}
          {reference &&
            f(
              "link",
              "الفقرة الأصلية",
              Object.fromEntries(
                rows
                  .filter((r) => r.id !== posted?.id)
                  .map((r) => [r.id, r.ar + " · " + r.net + " " + r.unit]),
              ),
            )}
          {wall &&
            needsDeduction(a) &&
            (wall.a.mode === "geometry"
              ? f(
                  "hole",
                  "خصم العتب أو العمود من الجدار",
                  Object.fromEntries(
                    wall.holes
                      .filter((h) =>
                        ["عتبة", "عمود", "جسر", "عنصر مدمج"].includes(
                          h.kind ?? "",
                        ),
                      )
                      .map((h, i) => [
                        h.id,
                        "#" +
                          (i + 1) +
                          " " +
                          h.kind +
                          " · " +
                          [h.width, h.height].join(" × "),
                      ]),
                  ),
                )
              : f("deductionEvidence", "سند استبعاد حجم العنصر"))}
          {f("u", "وحدة الأطوال", { mm: "ملم", cm: "سم", m: "متر" })}
        </div>
        {group && (
          <p>
            باب {group.category.code} · {group.category.name.ar}
          </p>
        )}
        {a.group === "structure" && (
          <a href="#/takeoff/concrete">الخرسانة والتسليح والقوالب ←</a>
        )}
        {a.group === "temporary" && (
          <a href="#/takeoff">الحاسبات المشتركة وتنظيف الموقع ←</a>
        )}
        {a.group === "facade" && (
          <a href="#/library">مكتبة التشطيبات والفقرات المتاحة ←</a>
        )}
        {a.group === "thermal" && (
          <p>
            سجّل الأجزاء والطبقات والعقود والقباب في حصر الطابوق. استخدم سجلاً لكل
            خلطة مختلفة وحدد الطبقة هنا. لا يثبت الحصر تحمل الحرارة أو المواد
            الكيميائية.
          </p>
        )}
        {wall && (
          <p>
            {wall.a.code} ·{" "}
            {sources ? fmt(sources.g.volume) + " م³ صافي" : "يتطلب مراجعة"} ·
            أدخل العناصر المدمجة في جدول خصومات الجدار مرة واحدة.
          </p>
        )}
      </section>
      {a.group === "thermal" && sources && (
        <section className="card">
          <h3>تفاصيل البطانة من حصر الجدار</h3>
          {sources.g.layers.map((l) => (
            <p key={l.layer}>
              الطبقة {l.layer} · {fmt(l.area)} م² · {fmt(l.volume)} م³ ·{" "}
              {fmt(
                sources.bricks?.details
                  .filter((d) => d.layer === l.layer)
                  .reduce((v, d) => v.add(d.count), optional("0")),
              )}{" "}
              قطعة
            </p>
          ))}
          <p>
            المونة الرطبة للسجل {fmt(sources.wet)} م³ · المونة الجافة{" "}
            {fmt(sources.dry)} م³
          </p>
        </section>
      )}
      {section === "tests" && <Lab s={s} f={f} edit={edit} />}
      {!reference && (
        <section className="card">
          <h3>القياس والمواد</h3>
          <div className="ccGrid">
            {f(
              "method",
              "طريقة القياس",
              Object.fromEntries(
                Object.entries(methods)
                  .filter(([k]) =>
                    section === "tests"
                      ? ["lab", "direct"].includes(k)
                      : k !== "lab",
                  )
                  .map(([k, v]) => [k, v[0]]),
              ),
            )}
            {a.method === "component"
              ? f(
                  "component",
                  "فصل دفع مادة دون إعادة توريدها",
                  Object.fromEntries(
                    (sources?.items ?? []).map((m) => [
                      materialKey(m),
                      [m.name, m.variant, m.grade, m.specification]
                        .filter(Boolean)
                        .join(" · "),
                    ]),
                  ),
                )
              : f("unit", "وحدة العقد", unitChoices)}
            {a.method === "wall" &&
              f(
                "layer",
                "الطبقة",
                Object.fromEntries(
                  (sources?.g.layers ?? []).map((l) => [
                    l.layer,
                    "طبقة " + l.layer,
                  ]),
                ),
              )}
            {method?.[2].map((k) => f(k, labels[k] ?? k))}
            {((a.method === "lintel" && a.unit === "m3") ||
              (a.method === "arch" && a.unit === "m3")) &&
              f("b", "العرض")}
            {a.method === "lintel" && a.unit === "m3" && f("h", "الارتفاع")}
            {a.method === "grid" && a.unit !== "each" && f("l", "طول الرابط")}
            {["lintel", "grid"].includes(a.method ?? "") &&
              ["kg", "t"].includes(a.unit ?? "") &&
              f("linear", "وزن المتر كغم")}
            {a.method === "seal" && f("packMl", "سعة العبوة مل")}
            {!["wall", "component"].includes(a.method ?? "") &&
              f("cut", "الخصومات بوحدة العقد")}
            {a.unit === "m2" && (
              <>
                {f("seam", "إجمالي أطوال التراكب")}
                {f("lap", "عرض التراكب")}
              </>
            )}
            {section === "repair" && f("recovery", "المسترجع من الإزالة %")}
            {a.method !== "component" && (
              <>
                {f("waste", "هدر التجهيز %")}
                {f("material", "مادة التوريد المستقلة إن وجدت")}
                {a.material && (
                  <>
                    {f("grade", "الدرجة")}
                    {f("variant", "النوع والمقاس")}
                    {f("materialMode", "أساس الحصر", {
                      work: "كمية العمل أو حجم السد",
                      rate: "معدل لكل وحدة",
                    })}
                    {a.materialMode === "rate" && (
                      <>
                        {f("rate", "المعدل المدخل")}
                        {f("materialUnit", "وحدة المادة", unitOptions)}
                      </>
                    )}
                  </>
                )}
              </>
            )}
            {f("actual", "المنفذ")}
            {a.billing === "separate" && f("pay", "المستحق للدفع")}
          </div>
          <Diagram a={a} />
        </section>
      )}
      <section className="card">
        <h3>المصدر والمراجعة</h3>
        <div className="ccGrid">
          {f("spec", "المواصفة الفنية")}
          {f("standard", "المرجع أو طريقة الفحص")}
          {f("edition", "الإصدار")}
          {f("clause", "الفقرة")}
          {f("refSource", "مصدر الوثيقة")}
          {f("source", "مصدر الكميات أو الإنتاجية")}
          {f("rule", "قاعدة الاستقطاع وسند الدفع")}
          {f("includes", "المشمول")}
          {f("excludes", "المستثنى")}
        </div>
        <p>
          مرجع المدخلات قيد المراجعة. لا يُفترض حد قبول أو تصميم تدعيم أو استحقاق
          مالي. اربط الأعمال المحتسبة سابقاً كمرجع فقط.
        </p>
        {q ? (
          <>
            <div className="bwStats">
              {Object.entries({
                الإجمالي: q.gross,
                خصومات: q.cut,
                صافي: q.net,
                التجهيز: q.supply,
                المنفذ: q.actual,
                الدفع: q.payable,
                "طول م": q.length,
                العدد: q.count,
                "حجم السد م³": q.seal,
                "عبوات تجهيز": q.packages,
                استرجاع: q.recovered,
              }).map(
                ([k, v]) =>
                  v != null && (
                    <div key={k}>
                      {k}
                      <strong>
                        {fmt(v)}{" "}
                        {[
                          "طول م",
                          "العدد",
                          "حجم السد م³",
                          "عبوات تجهيز",
                        ].includes(k)
                          ? ""
                          : units[q.entry.unit].symbol.ar}
                      </strong>
                    </div>
                  ),
              )}
            </div>
            {q.trace.map((t, i) => (
              <p key={i}>{t}</p>
            ))}
            {q.materials.map((m) => (
              <p key={m.materialId}>
                {m.name} · {m.netQuantity} / {m.supplyQuantity}{" "}
                {units[m.unit].symbol.ar}
              </p>
            ))}
          </>
        ) : (
          <p role="alert">{result.error}</p>
        )}
        {a.billing === "separate" && (
          <label>
            <input
              type="checkbox"
              checked={review}
              onChange={(e) => approve(e.target.checked)}
            />
            راجعت الكميات وسند الدفع وعدم تكرار المواد والبنود.
          </label>
        )}
        <div className="ccRow">
          <button disabled={!q || !saved} onClick={() => save(false)}>
            حفظ
          </button>
          {a.billing === "separate" && (
            <button
              data-variant="primary"
              disabled={!review || !q?.payable}
              onClick={() => save(true)}
            >
              {posted ? "تحديث BOQ" : "إضافة إلى BOQ"}
            </button>
          )}
        </div>
        <p role="status">{msg}</p>
      </section>
      <section className="card">
        <h3>سجل {pages[section]}</h3>
        <Filter query={query} set={search} />
        {saved
          ?.filter((x) => x.section === section)
          .map((x) => {
            const wall = walls?.find((y) => y.id === x.a.wall);
            const work = [
              catalogue.find((d) => d.id === x.a.item)?.name,
              x.a.description,
              x.a.mark,
              x.a.sample,
            ]
              .filter(Boolean)
              .join(" · ");
            if (
              !filter(
                {
                  ...x.a,
                  work,
                  material: [x.a.material, x.a.grade, wall?.a.brick].join(" "),
                },
                query,
              )
            )
              return null;
            const r = safe(() => measure(x, wall));
            return (
              <div className="ccRow" key={x.id}>
                <span>
                  {work} · {wall?.a.code} · {x.a.date} {x.a.result}{" "}
                  {x.a.resultUnit} ·{" "}
                  {r
                    ? fmt(r.net) + " " + units[r.entry.unit].symbol.ar
                    : "راجع البيانات"}{" "}
                  {x.a.wall && !wall ? "جدار مفقود" : ""}
                </span>
                <button onClick={() => edit(x)}>تعديل</button>
                <button
                  onClick={() =>
                    edit({
                      ...x,
                      id: crypto.randomUUID(),
                      a: {
                        ...x.a,
                        mark: "",
                        pay: "",
                        actual: "",
                        hole: "",
                        sample: "",
                        result: "",
                        labClass: "",
                        date: "",
                      },
                    })
                  }
                >
                  تكرار
                </button>
                <button
                  onClick={() =>
                    run(() => {
                      if (
                        confirm(
                          "حذف السجل المحلي؟ تبقى الفقرات المرحلة حتى مراجعتها في BOQ.",
                        )
                      ) {
                        persist(saved.filter((v) => v.id !== x.id));
                        if (s.id === x.id) edit(freshSheet(section));
                      }
                    })
                  }
                >
                  حذف
                </button>
              </div>
            );
          })}
      </section>
    </div>
  );
}
