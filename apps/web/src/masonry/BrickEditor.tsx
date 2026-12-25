import { wallBill, readSheets } from "./related.ts";
import {
  BlockTables,
  BlockProduct,
  JointFields,
  BlockResults,
} from "./BlockFields.tsx";
import { types, systems, specials, mortars } from "./block.ts";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { units } from "@bunyan/units";
import { masonryWorks } from "@bunyan/boq-library";
import { D } from "@bunyan/clearing";
import { boq } from "../boq/store.ts";
import { library, allCategories } from "../library/catalog.ts";
import {
  schema,
  fresh,
  id,
  check,
  metric,
  positive,
  shapes,
  bonds,
  brickTypes,
  applications,
  mortarTypes,
  openingTypes,
  type Cells,
  type Wall,
} from "./brickwork.ts";
import {
  takeoff,
  junctions,
  fmt,
  orientations,
  materialsUnits,
} from "./takeoff.ts";
import "./brick.css";

type Options = readonly string[] | Record<string, string>;
type Field = ReturnType<typeof fields>;
type Table = Exclude<keyof Wall, "a" | "id">;
export function fields(data: Cells, patch: (change: Cells) => void) {
  return (key: string, name: string, options?: Options) => {
    const value = data[key] ?? "",
      change = (s: string) => patch({ [key]: s });
    const choices = Array.isArray(options)
      ? options.map((s) => [s, s])
      : Object.entries(options ?? {});
    return (
      <label key={key}>
        {name}
        {options ? (
          <select value={value} onChange={(e) => change(e.target.value)}>
            <option value="">—</option>
            {choices.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        ) : key === "points" ? (
          <textarea
            dir="ltr"
            value={value}
            onChange={(e) => change(e.target.value)}
          />
        ) : (
          <input
            dir="auto"
            value={value}
            onChange={(e) => change(e.target.value)}
          />
        )}
      </label>
    );
  };
}
const measureUnits = { m2: "م²", m3: "م³" };
const unitOptions = Object.fromEntries(
  materialsUnits.map((u) => [u, units[u].name.ar]),
);
const category = masonryWorks.categoryId;
function candidates() {
  const list = allCategories(category).map((c) => c.id);
  return [category, ...list]
    .flatMap((c) => library.items(c))
    .filter((i) => ["m2", "m3", "boq.m2", "boq.m3"].includes(i.unit));
}
function preview(w: Wall) {
  try {
    return { q: takeoff(w) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "راجع المدخلات" };
  }
}
function load(key: string) {
  try {
    return schema.array().parse(JSON.parse(localStorage.getItem(key) ?? "[]"));
  } catch {
    return null;
  }
}
function Sketch({ wall, q }: { wall: Wall; q: ReturnType<typeof takeoff> }) {
  const a = wall.a,
    L = metric(a.unit);
  return (
    <div className="bwDraw">
      {q.g.parts.map((p) => {
        const h = D.max(p.height, p.other).toNumber(),
          l = p.length.toNumber(),
          s = Math.min(300 / l, 118 / h);
        const path = (v: number[][]) =>
          v.map(([x, y]) => [x! * s, -y! * s].join(",")).join(" ");
        return (
          <svg
            key={p.key}
            viewBox="0 0 350 174"
            role="img"
            aria-label="واجهة الجزء والخصومات"
          >
            <g transform="translate(22 139)" stroke="currentColor">
              <polygon
                points={path(p.ring)}
                fill="currentColor"
                fillOpacity=".12"
              />
              {p.holes.map((hole, j) => (
                <polygon
                  key={j}
                  points={path(hole.path)}
                  fill="#e79c47"
                  fillOpacity=".6"
                  strokeDasharray={hole.through ? "" : "4 2"}
                />
              ))}
            </g>
            <text x="175" y="159" textAnchor="middle">
              {fmt(p.length)} m · {fmt(p.height)} / {fmt(p.other)} m · #
              {p.i + 1}
            </text>
          </svg>
        );
      })}
      {q.g.parts
        .filter((p) => ["arch", "curve", "dome"].includes(p.shape || ""))
        .map((p) => {
          const source = wall.parts[p.i]!;
          const r = L(source.inner, true),
            R = L(source.outer),
            angle = positive(source.angle).toNumber();
          const arc = (radius: number) =>
            Array.from({ length: 97 }, (_, k) => {
              const t = (k * angle * Math.PI) / (96 * 180);
              return [
                175 + radius * Math.cos(t),
                86 - radius * Math.sin(t),
              ].join(",");
            });
          return (
            <svg
              key={"radial-" + p.key}
              viewBox="0 0 350 196"
              role="img"
              aria-label="قطاع حلقي"
            >
              <polygon
                fill="currentColor"
                fillOpacity=".16"
                stroke="currentColor"
                points={[
                  ...arc(77),
                  ...arc(r.div(R).mul(77).toNumber()).reverse(),
                ].join(" ")}
              />
              <text x="175" y="185" textAnchor="middle">
                #{p.i + 1} · {fmt(r)} / {fmt(R)} m · {angle}°
              </text>
            </svg>
          );
        })}
      {q.bricks && (
        <svg
          viewBox="0 0 350 160"
          aria-label="مخطط المدماك والاتجاه"
          role="img"
        >
          {Array.from({ length: 4 }, (_, r) => {
            const line = q.bricks?.details[r] ?? q.bricks?.details[0],
              direction = line?.orientation ?? a.orientation;
            const pattern =
              a.bond === "English"
                ? r % 2
                  ? ["short"]
                  : ["long"]
                : a.bond === "Flemish"
                  ? ["long", "short"]
                  : a.bond === "Garden Wall"
                    ? ["long", "long", "long", "short"]
                    : [direction];
            const unit = 63 / L(a.bl).toNumber(),
              spacing = L(a.head, true).toNumber() * unit;
            let x =
              a.method === "linear"
                ? -(q.bricks?.details[r % 2]?.offset.toNumber() ?? 0) * unit
                : a.method === "schedule"
                  ? (line?.offset.toNumber() ?? 0) * unit
                  : a.bond === "Stack"
                    ? 0
                    : -(r % 2) * 31;
            const cells: ReactNode[] = [];
            for (let k = 0; k < 64 && x < 350; k++) {
              const orientation =
                a.method === "schedule"
                  ? direction
                  : pattern[k % pattern.length];
              const width =
                L(
                  orientation === "short"
                    ? a.bw
                    : orientation === "upright"
                      ? a.bh
                      : a.bl,
                ).toNumber() * unit;
              cells.push(
                <rect
                  key={k}
                  x={x}
                  y={3 + r * 31}
                  width={width}
                  height="28"
                  rx="2"
                  fill={orientation === "short" ? "#986047" : "#c17d54"}
                  stroke="currentColor"
                  strokeWidth=".5"
                />,
              );
              x += width + spacing;
            }
            return <g key={r}>{cells}</g>;
          })}
          <text x="175" y="148" textAnchor="middle">
            {a.bond} · رسم اتجاه توضيحي
          </text>
        </svg>
      )}
    </div>
  );
}
export default function BrickEditor({ block = false }: { block?: boolean }) {
  const key =
    (block ? "bunyan.blockwork.v1:" : "bunyan.brickwork.v1:") +
    JSON.stringify([boq.storageScope, boq.projectId, boq.user]);
  return <Editor key={key} storage={key} block={block} />;
}
function Editor({ storage, block }: { storage: string; block: boolean }) {
  function create() {
    const w = fresh();
    if (block)
      Object.assign(w.a, { kind: "block", measure: "m2", method: "face" });
    return w;
  }
  useSyncExternalStore(boq.subscribe, boq.revision);
  const [w, set] = useState(create),
    [saved, store] = useState(() => load(storage)),
    [msg, tell] = useState(""),
    [approved, approve] = useState(false),
    [group, by] = useState("floor");
  const { a } = w,
    defs = candidates(),
    posted = boq
      .getBOQItems()
      .find((r) => r.calculatorId === "masonry" && r.recordId === w.id);
  const options = {
    ...Object.fromEntries(
      masonryWorks.items
        .filter((i) =>
          (block
            ? ["concrete-block", "aac", "hollow-clay"]
            : ["clay-bearing", "clay-partition", "facing-brick", "hollow-clay"]
          ).includes(i.id),
        )
        .map((i) => [i.id, i.arabicName]),
    ),
    ...Object.fromEntries(defs.map((i) => [i.id, i.name.ar])),
    custom: "فقرة مخصصة",
  };
  const glue =
    block && ["contactGlue", "adhesive"].includes(a.mortarMode ?? "");
  const premix = glue || a.mortarMode === "dry" || a.mortarMode === "none";
  const result = useMemo(() => preview(w), [w]),
    q = result.q;
  function edit(next: Wall) {
    set(next);
    approve(false);
    tell("");
  }
  function patch(p: Cells) {
    const data = { ...a, ...p };
    if ("unit" in p && !p.unit) return;
    if (p.mortar === "جاهزة") data.basis = "ready";
    if (block && p.item === "aac") data.brick = "ثرمستون AAC";
    if (block && p.item === "hollow-clay") data.brick = "طيني مجوف";
    if ("item" in p) {
      const entry = defs.find((i) => i.id === p.item),
        model = masonryWorks.items.find((i) => i.id === p.item);
      if (entry) data.measure = units[entry.unit].base;
      if (model) data.measure = units[masonryWorks.units[model.unit]].base;
    }
    if ("measure" in p || "item" in p || "mode" in p)
      for (const k of ["qty", "actual", "pay", "output"]) delete data[k];
    edit({ ...w, a: data });
  }
  const f = fields(a, patch);
  const scope = JSON.stringify([boq.storageScope, boq.projectId, boq.user]);
  const relatedRaw = (() => {
    try {
      return localStorage.getItem("bunyan.wallwork.v1:" + scope);
    } catch {
      return null;
    }
  })();
  const combined = useMemo(() => {
    if (!q) return null;
    try {
      return { entry: wallBill(w, q.entry, readSheets(scope)) };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : "تعذر قراءة الأعمال المرتبطة",
      };
    }
  }, [w, q, scope, relatedRaw]);
  function table(
    name: Table,
    button: string,
    init: () => Cells,
    render: (field: Field, r: Cells, i: number) => ReactNode,
  ) {
    const change = (list: Cells[]) => edit({ ...w, [name]: list });
    return (
      <>
        <div className="bwTable">
          <table>
            <tbody>
              {w[name].map((r, i) => {
                const field = fields(r, (p) =>
                  change(w[name].map((x, j) => (j === i ? { ...x, ...p } : x))),
                );
                return (
                  <tr key={r.id ?? i}>
                    <th>{i + 1}</th>
                    <td>
                      <div className="ccGrid">{render(field, r, i)}</div>
                    </td>
                    <td>
                      <button
                        aria-label={"حذف " + button + " " + (i + 1)}
                        onClick={() =>
                          change(w[name].filter((_, j) => j !== i))
                        }
                      >
                        حذف
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button onClick={() => change([...w[name], { ...init(), id: id() }])}>
          ＋ {button}
        </button>
      </>
    );
  }
  const groups = useMemo(() => {
    const records = new Map<
      string,
      { wall: Wall; result: ReturnType<typeof preview> }[]
    >();
    for (const wall of saved ?? []) {
      const k = wall.a[group] || "غير محدد";
      records.set(k, [
        ...(records.get(k) ?? []),
        { wall, result: preview(wall) },
      ]);
    }
    return [...records];
  }, [saved, group]);
  function persist(next: Wall[]) {
    check(
      saved && JSON.stringify(load(storage)) === JSON.stringify(saved),
      "تغير السجل أو تعذرت قراءته. أعد فتح الصفحة قبل الحفظ.",
    );
    localStorage.setItem(storage, JSON.stringify(next));
    store(next);
  }
  function run(fn: () => void) {
    try {
      fn();
    } catch (e) {
      tell(e instanceof Error ? e.message : "تعذر الحفظ");
    }
  }
  function save(post: boolean) {
    run(() => {
      check(q && saved, "أكمل الحصر");
      check(
        a.code?.trim() && a.item && a.application && a.brick,
        "أدخل الرمز والفقرة ونوع الجدار والوحدة البنائية",
      );
      check(a.item !== "custom" || a.description?.trim(), "صف الفقرة المخصصة");
      check(a.brick !== "مخصص" || a.custom?.trim(), "صف الوحدة البنائية");
      const model = masonryWorks.items.find((i) => i.id === a.item);
      const item = defs.find((i) => i.id === a.item);
      check(a.item === "custom" || item || model, "تعريف الفقرة غير متوفر");
      if (item)
        check(
          units[item.unit].base === a.measure,
          "الوحدة لا تطابق بند المكتبة",
        );
      if (model)
        check(
          model.allowedUnits.some(
            (u) => units[masonryWorks.units[u]].base === a.measure,
          ),
          "اختر وحدة البند أو فقرة مخصصة",
        );
      const key = (d: Cells) =>
        JSON.stringify(
          [d.code, d.zone, d.floor, d.axes, d.location, d.action].map(
            (x) => x?.trim().toLowerCase() || "",
          ),
        );
      check(
        !saved.some((x) => x.id !== w.id && key(x.a) === key(a)),
        "تكرر الرمز في الموقع نفسه. ميّز محاور أو رمز الجدار.",
      );
      const keys = junctions(w);
      check(
        !saved.some(
          (x) =>
            x.id !== w.id &&
            x.a.action === a.action &&
            junctions(x).some((k) => keys.includes(k)),
        ),
        "هذا التقاطع مخصوم في جدار آخر",
      );
      if (block && a.item === "aac")
        check(a.brick === "ثرمستون AAC", "طابق المنتج مع فقرة الثرمستون");
      if (block && a.item === "hollow-clay")
        check(a.brick === "طيني مجوف", "طابق المنتج مع فقرة البلوك الطيني");
      if (block && a.item === "concrete-block")
        check(
          !["طيني مجوف", "زجاجي", "جبسي", "ثرمستون AAC", "ICF"].includes(
            a.brick ?? "",
          ),
          "اختر فقرة المنتج المطابقة أو فقرة مخصصة",
        );
      if (post && block && a.method !== "none" && a.action !== "إزالة") {
        check(
          a.production && a.productSource?.trim(),
          "حدد طريقة تجهيز البلوك وسند المنتج",
        );
        if (a.mortarMode === "dry")
          check(a.dryDetail?.trim(), "وثّق نظام البناء الجاف");
        if (a.brick === "ICF")
          check(a.production === "buy", "افصل قوالب ICF عن الخرسانة");
      }
      if (post) {
        check(
          a.action === "إزالة" || a.method === "none" || a.bond,
          "حدد الرباط قبل ترحيل عدد الوحدات",
        );
        check(q.g.net.gt(0), "لا توجد كمية صافية للترحيل");
        check(
          approved &&
            a.source?.trim() &&
            a.measurement?.trim() &&
            a.paymentRule?.trim() &&
            q.pay,
          "حدد القياس والمصدر وسند وكمية الدفع ثم أكّد المراجعة",
        );
        check(
          !posted ||
            (posted.unit === q.entry.unit &&
              posted.libraryItemId === q.entry.libraryItemId),
          "تغيّر بند أو وحدة فقرة مرحلة. راجع BOQ أولاً.",
        );
      }
      persist([...saved.filter((x) => x.id !== w.id), w]);
      if (post) {
        boq.addBOQItem(
          wallBill(
            w,
            q.entry,
            readSheets(
              JSON.stringify([boq.storageScope, boq.projectId, boq.user]),
            ),
          ),
        );
        approve(false);
      }
      tell(
        post
          ? "حُدّث جدول الكميات"
          : "حُفظ في سجل المشروع" + (posted ? " · أعد الترحيل لتحديث BOQ" : ""),
      );
    });
  }
  const parts = Object.fromEntries(
    w.parts.map((p, i) => [p.id, "جزء " + (i + 1) + " · طبقة " + p.layer]),
  );
  const active = a.action !== "إزالة";
  return (
    <div className="bw">
      <section className="card">
        <header>
          <h3>بيانات الجدار</h3>
          <button onClick={() => edit(create())}>جدار جديد</button>
          <a href="#/boq">جدول الكميات</a>
        </header>
        <div className="ccGrid">
          {f("item", "فقرة المكتبة", options)}
          {f("description", "وصف الفقرة")}
          {f("code", "رمز الجدار")}
          {f("location", "الموقع")}
          {f("floor", "الطابق")}
          {f("zone", "المنطقة")}
          {f("axes", "المحاور")}
          {f(
            "application",
            "الاستخدام",
            block ? [...applications, ...systems] : applications,
          )}
          {f("action", "العملية", [
            "بناء",
            "إضافة وترميم",
            "إزالة",
            "إعادة بناء",
          ])}
          {f(
            "brick",
            block ? "نوع البلوك" : "نوع الطابوق",
            block ? types : brickTypes,
          )}
          {a.brick === "مخصص" &&
            f("custom", block ? "اسم البلوك" : "اسم الطابوق")}
          {f("origin", "المصدر", ["محلي", "مستورد", "مسترد"])}
          {f("grade", "الصنف والمادة")}
          {f("spec", "المواصفة")}
        </div>
        <details>
          <summary>الخصائص الفيزيائية ومراجع المشروع</summary>
          <div className="ccGrid">
            {f("strength", "المقاومة MPa")}
            {f("density", "الكثافة الظاهرية كغم/م³")}
            {f("absorption", "الامتصاص %")}
            {f("reference", "اسم المرجع")}
            {f("edition", "الإصدار")}
            {f("clause", "الفقرة")}
            {f("refSource", "مصدر الوثيقة")}
            {f("note", "ملاحظات")}
          </div>
        </details>
      </section>
      <section className="card">
        <h3>القياس والأبعاد</h3>
        <div className="ccGrid">
          {f("mode", "المدخلات", {
            geometry: "حصر الأبعاد",
            direct: "كمية صافية مباشرة",
          })}
          {f("unit", "وحدة جميع الأطوال المدخلة", {
            mm: "ملم",
            cm: "سم",
            m: "متر",
          })}
          {f("measure", "وحدة القياس", measureUnits)}
          {a.mode === "direct" ? (
            <>
              {f("qty", "صافي إجمالي جميع الجدران")}
              {a.measure === "m2" && f("thick", "سماكة البناء دون التجويف")}
            </>
          ) : (
            <>
              {f("count", "عدد النسخ المتشابهة")}
              {f("cavity", "عرض الفراغ الهوائي المستبعد")}
              {a.measure === "m2" &&
                w.parts.length > 1 &&
                f(
                  "faceLayer",
                  "طبقة مرجع المساحة",
                  Array.from(new Set(w.parts.map((p) => p.layer || "1"))),
                )}
            </>
          )}
        </div>
        {a.mode === "geometry" && (
          <>
            <p>
              أضف صفاً لكل درجة أو طبقة أو كتف صافٍ. أدخل أبعاد نسخة واحدة. غيّر
              رقم الطبقة عند تعدد الأوراق، ولا تُدخل الفراغ الهوائي ضمن السماكة.
            </p>
            {table(
              "parts",
              "جزء بناء",
              () => ({ shape: "wall", layer: "1" }),
              (field, p) => (
                <>
                  {field("shape", "الشكل", shapes)}
                  {field("layer", "الطبقة")}
                  {field("label", "اسم الجزء")}
                  {["curve", "arch", "dome"].includes(p.shape ?? "") ? (
                    <>
                      {field("inner", "نصف القطر الداخلي")}
                      {field("outer", "نصف القطر الخارجي")}
                      {field(
                        "angle",
                        p.shape === "dome"
                          ? "الزاوية القطبية °"
                          : "زاوية القطاع °",
                      )}
                      {p.shape === "arch"
                        ? field("thick", "عرض العقد")
                        : p.shape === "curve" && field("height", "الارتفاع")}
                    </>
                  ) : (
                    <>
                      {field("length", "الطول")}
                      {field("height", "الارتفاع")}
                      {field("thick", "السماكة")}
                      {p.shape === "slope" && (
                        <>
                          {field("endHeight", "ارتفاع النهاية")}
                          {field("endThick", "سماكة النهاية")}
                        </>
                      )}
                      {p.shape === "incline" &&
                        field("lean", "الإزاحة الأفقية")}
                    </>
                  )}
                </>
              ),
            )}
            <h4>الفتحات والتقاطعات</h4>
            <p>
              الإحداثيات من أسفل يسار الوجه المبسوط. خصم واحد لكل طبقة متأثرة.
              العمق الفارغ يعني كامل السماكة، والإزاحة من الوجه الداخلي. عيّن
              التقاطع في جدار واحد فقط.
            </p>
            {table(
              "holes",
              "فتحة أو خصم",
              () => ({ shape: "rect", part: w.parts[0]?.id ?? "" }),
              (field, r) => (
                <>
                  {field("part", "الجزء", parts)}
                  {field("kind", "الخصم", openingTypes)}
                  {field("shape", "الشكل", {
                    rect: "مستطيل",
                    circle: "دائرة",
                    arch: "نصف دائرة فوق مستطيل",
                    polygon: "مضلع",
                  })}
                  {r.shape === "polygon" ? (
                    field("points", "x,y لكل سطر")
                  ) : (
                    <>
                      {field("x", "X")}
                      {field("y", "Y")}
                      {field("width", r.shape === "circle" ? "القطر" : "العرض")}
                      {r.shape !== "circle" &&
                        field("height", "ارتفاع المستطيل")}
                    </>
                  )}
                  {field("depth", "عمق جزئي")}
                  {field("offset", "إزاحة العمق")}
                  {r.kind === "تقاطعات وزوايا" &&
                    field("junction", "معرّف التقاطع المشترك")}
                </>
              ),
            )}
          </>
        )}
      </section>
      {active && (
        <>
          <section className="card">
            <h3>الرباط والقطع</h3>
            <div className="ccGrid">
              {f("method", block ? "حصر البلوك" : "حصر الطابوق", {
                none: "كميات هندسية فقط",
                volume: "تقدير حجمي",
                face: "تقدير سطحي لكل طبقة",
                linear: "توليد مداميك منتظمة",
                schedule: "جدول المداميك الفعلي",
              })}
              {a.method !== "none" && (
                <>
                  {f("bond", "الرباط", bonds)}
                  {f("bl", block ? "الطول الفعلي للبلوكة" : "طول الطابوقة")}
                  {f("bw", "عرضها")}
                  {f("bh", "ارتفاعها")}
                  {f("head", "الفاصل الرأسي")}
                  {f("bed", "الفاصل الأفقي")}
                  {f("back", "الفاصل الطولي")}
                  {a.method === "linear" &&
                    a.bond !== "Stack" &&
                    f("shift", "إزاحة بداية المدماك الزوجي")}
                  {a.method === "linear" &&
                    a.bond === "Stack" &&
                    f("orientation", "اتجاه الوضع", orientations)}
                  {a.method !== "schedule" && a.method !== "linear"
                    ? f("orientation", "اتجاه الوضع", orientations)
                    : f("reuse", "إعادة استعمال البواقي", {
                        yes: "مسموح",
                        no: "غير مسموح",
                      })}
                  {f(
                    "breakage",
                    block
                      ? "كسر النقل والتنفيذ المجمع %"
                      : "كسر وهدر الطابوق %",
                  )}
                  {f(
                    "pack",
                    block ? "بلوكة كاملة / حزمة" : "طابوقة كاملة / طبلية",
                  )}
                  {f("mass", block ? "وزن البلوكة كغم" : "وزن الطابوقة كغم")}
                </>
              )}
            </div>
            {a.method === "schedule" && (
              <>
                <p>
                  كل صف يصف مدماكاً متكرراً بعد الفتحات. افصل اتجاهات المدماك
                  المختلط. في الإدخال المباشر أدخل الجدول لكامل الكمية.
                </p>
                {table(
                  "courses",
                  "توزيع مدماك",
                  () => ({ layer: "1", orientation: "long" }),
                  (field, r) => (
                    <>
                      {field("layer", "الطبقة")}
                      {field("mark", "رقم أو رمز المدماك")}
                      {field("repeat", "التكرار")}
                      {field("orientation", "الاتجاه", orientations)}
                      {field("offset", "إزاحة الرباط")}
                      {field("full", "كامل")}
                      {field("half", "أنصاف")}
                      {field("quarter", "أرباع")}
                      {field("special", "قطع خاصة")}
                      {!!r.special && !/^[٠۰0]+$/.test(r.special) && (
                        <>
                          {field(
                            "specialName",
                            "نوع القطعة",
                            block ? specials : undefined,
                          )}
                          {block &&
                            field("specialMass", "وزن القطعة الخاصة كغم")}
                          {field("specialLength", "طولها")}
                          {field("specialWidth", "عرضها")}
                          {field("specialHeight", "ارتفاعها")}
                        </>
                      )}
                    </>
                  ),
                )}
              </>
            )}
          </section>
          {block && <BlockProduct w={w} f={f} />}
          <section className="card">
            <h3>مونة البناء</h3>
            <div className="ccGrid">
              {f("mortarMode", "حصر المونة", {
                none: "غير مطلوب",
                direct: "حجم رطب مقاس",
                ...(block
                  ? {
                      contact: "هندسة التلامس",
                      adhesive: "لاصق حسب المساحة",
                      contactGlue: "لاصق من الفواصل والكثافة",
                      dry: "بناء جاف",
                    }
                  : { gap: "فرق الحجم الخارجي" }),
              })}
              {block &&
                a.mortarMode === "dry" &&
                f("dryDetail", "سند النظام الجاف")}
              {block && <JointFields a={a} f={f} />}
              {glue && (
                <>
                  {f("recipe", "مرجع اللاصق ومعدل الاستهلاك")}
                  {f("mortarWaste", "هدر اللاصق %")}
                </>
              )}
              {!premix && (
                <>
                  {f(
                    "mortar",
                    "النوع",
                    block ? [...mortarTypes, ...mortars] : mortarTypes,
                  )}
                  {a.mortarMode === "direct"
                    ? f("wet", "الحجم الرطب الإجمالي م³")
                    : !block && (
                        <>
                          {f(
                            "voids",
                            "فراغات بناء غير مملوءة م³ دون ثقوب الطابوق",
                          )}
                          {f("coverage", "ملء الفواصل الفعلي %")}
                        </>
                      )}
                  {f("mortarWaste", "هدر المونة %")}
                  {f(
                    "basis",
                    "طريقة التجهيز",
                    a.mortar === "جاهزة"
                      ? { ready: "توريد المونة فقط" }
                      : {
                          ready: "توريد المونة فقط",
                          volume: "أجزاء حجمية",
                          mass: "أجزاء وزنية",
                        },
                  )}
                  {f("recipe", "وصفة الخلط ومصدرها")}
                  {a.basis === "mass" &&
                    f("dosage", "كتلة جافة كغم لكل م³ رطب")}
                  {a.basis !== "ready" && f("factor", "معامل الحجم الجاف")}
                </>
              )}
            </div>
            {!premix && ["volume", "mass"].includes(a.basis ?? "") && (
              <>
                <p>
                  اكتب إسمنت أو رمل أو جير أو ماء أو اسم الإضافة. تدخل الجرعات
                  لكل م³ رطب مستقلة عن مجموع الأجزاء.
                </p>
                {table(
                  "mix",
                  "مكوّن",
                  () => ({ basis: "part" }),
                  (field) => (
                    <>
                      {field("name", "المكوّن")}
                      {field("grade", "الدرجة")}
                      {field("spec", "المواصفة")}
                      {field("basis", "الأساس", {
                        part: "جزء جاف",
                        kg: "كغم/م³ رطب",
                        volume: "م³/م³ رطب",
                      })}
                      {field("ratio", "الأجزاء أو الجرعة")}
                      {field("density", "كثافة حجمية كغم/م³")}
                      {field("bag", "وزن الكيس كغم")}
                    </>
                  ),
                )}
              </>
            )}
          </section>
        </>
      )}
      {block && active && <BlockTables table={table} w={w} f={f} />}
      <section className="card">
        <h3>المواد والنقل والإنتاج</h3>
        {block && (
          <p>
            أدخل هنا روابط الهيكل والمباعدات والوصلات الميكانيكية وقطاعات الزجاج
            وملحقات ICF المستقلة فقط.
          </p>
        )}
        {table(
          "extras",
          "مادة ربط أو تنظيف أو معالجة أو حماية",
          () => ({}),
          (field) => (
            <>
              {field("name", "المادة")}
              {field("grade", "الصنف")}
              {field("variant", "المقاس")}
              {field("spec", "المواصفة")}
              {field("unit", "الوحدة", unitOptions)}
              {field("qty", "الصافي")}
              {field("actual", "المنفذ")}
              {field("waste", "هدر %")}
            </>
          ),
        )}
        <div className="ccGrid">
          {f("transport", "الوزن الكلي للنقل كغم بدل وزن الوحدات الكاملة")}
          {f("payload", "حمولة المركبة كغم")}
          {f("output", "وحدات القياس في ساعة عمل")}
          {f("outputSource", "مصدر الإنتاجية")}
          {f("equipment", "ساعات المعدات")}
        </div>
      </section>
      <section className="card">
        <h3>المراجعة والقياس التعاقدي</h3>
        <div className="ccGrid">
          {f("measurement", "طريقة القياس وقاعدة خصم الفتحات")}
          {f("source", "مصدر القياس")}
          {f("waste", "هدر توريد العمل % دون تكراره على المواد")}
          {f("actual", "الكمية المنفذة")}
          {f("pay", "الكمية المستحقة")}
          {f("paymentRule", "سند الدفع")}
        </div>
        {q ? (
          <>
            <Sketch wall={w} q={q} />
            <div className="bwStats">
              {Object.entries({
                "المساحة الإجمالية م²": q.g.grossArea,
                "مسقط الخصومات م²": q.g.openingArea,
                "صافي الوجه م²": q.g.area,
                "الحجم الإجمالي م³": q.g.grossVolume,
                "حجم البناء الصافي م³": q.g.volume,
                "القطع المركبة أو المقدرة": q.bricks?.installed,
                "الزيادة والقص والتقريب": q.bricks?.supply.minus(
                  q.bricks.equivalent,
                ),
                "مكافئ كامل": q.bricks?.equivalent,
                "توريد كامل": q.bricks?.supply,
                "توريد خاص": q.bricks?.specialSupply,
                "طبليات الكامل": q.bricks?.pallets,
                "مونة رطبة م³": q.wet,
                "مونة جافة م³": q.dry,
                "وزن الوحدات الكاملة كغم": q.kg,
                "اللاصق كغم": q.adhesive,
                "وزن البلوك والقطع الخاصة كغم": q.shipped,
                حمولات: q.trips,
                "ساعات العمل": q.hours,
                ["تجهيز العمل " + (a.measure === "m2" ? "م²" : "م³")]: q.supply,
                المنفذ: q.actual,
                الدفع: q.pay,
              }).map(
                ([name, v]) =>
                  v != null && (
                    <div key={name}>
                      {name}
                      <strong>{fmt(v)}</strong>
                    </div>
                  ),
              )}
            </div>
            {q.g.layers.map((l) => (
              <p key={l.layer}>
                طبقة {l.layer} · {fmt(l.area)} م² · {fmt(l.volume)} م³
                {q.bricks && (
                  <>
                    {" "}
                    ·{" "}
                    {fmt(
                      q.bricks.details
                        .filter((d) => d.layer === l.layer)
                        .reduce((s, d) => s.add(d.count), new D(0)),
                    )}{" "}
                    قطعة
                  </>
                )}
              </p>
            ))}
            {!!q.bricks?.details.length && (
              <div className="bwTable">
                <table>
                  <thead>
                    <tr>
                      <th>طبقة</th>
                      <th>اتجاه</th>
                      <th>مداميك / تكرار</th>
                      <th>قطع / مدماك</th>
                      <th>قطع إجمالية</th>
                      <th>طول م</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.bricks.details.map((d, i) => (
                      <tr key={i}>
                        <td>{d.layer}</td>
                        <td>
                          {
                            orientations[
                              d.orientation as keyof typeof orientations
                            ]
                          }
                        </td>
                        <td>{fmt(d.courses)}</td>
                        <td>{fmt(d.pieces)}</td>
                        <td>{fmt(d.count)}</td>
                        <td>{fmt(d.length)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {q.blockResult && <BlockResults data={q.blockResult} />}
            {combined?.error && <p role="alert">{combined.error}</p>}
            {combined?.entry && combined.entry.ar !== q.entry.ar && (
              <p>نطاق الترحيل · {combined.entry.ar}</p>
            )}
            {(combined?.entry?.materials ?? q.items).map((m, i) => (
              <p key={i}>
                {m.name} {m.variant} · صافي {fmt(new D(m.netQuantity))} · تجهيز{" "}
                {fmt(new D(m.supplyQuantity!))} {units[m.unit].symbol.ar}
              </p>
            ))}
            {q.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
            <details>
              <summary>المعادلات وخطوات الحصر</summary>
              {(combined?.entry?.formula?.split("\n") ?? q.trace).map(
                (s, i) => (
                  <p dir="auto" key={i}>
                    {s}
                  </p>
                ),
              )}
            </details>
          </>
        ) : (
          <p role="alert">{result.error}</p>
        )}
        <p>
          الحصر لا يثبت سلامة الجدار أو مطابقة المواصفات. تبقى القواعد والمراجع
          المدخلة قيد المراجعة.
        </p>
        <label>
          <input
            type="checkbox"
            checked={approved}
            onChange={(e) => approve(e.target.checked)}
          />
          راجعت الأبعاد ونطاق الخصم والرباط والخلطة وسند الدفع وعدم التكرار مع
          بقية الفقرات.
        </label>
        <div className="ccRow">
          <button disabled={!saved || !q} onClick={() => save(false)}>
            حفظ الجدار
          </button>
          <button
            data-variant="primary"
            disabled={!saved || !approved || !q?.pay}
            onClick={() => save(true)}
          >
            {posted ? "تحديث الفقرة في جدول الكميات" : "إضافة إلى جدول الكميات"}
          </button>
        </div>
        <p role="status">{msg}</p>
      </section>
      <section className="card">
        <h3>سجل جدران المشروع</h3>
        {!saved && <p>تعذرت قراءة السجل. الحفظ معطل لحماية البيانات.</p>}
        <label>
          التجميع
          <select value={group} onChange={(e) => by(e.target.value)}>
            <option value="floor">الطابق</option>
            <option value="zone">المنطقة</option>
            <option value="brick">{block ? "البلوك" : "الطابوق"}</option>
            <option value="application">نوع الجدار</option>
            <option value="action">نوع العمل</option>
          </select>
        </label>
        {groups.map(([key, list]) => (
          <div key={key}>
            <h4>
              {key} · {list.length} فقرة
              {["بناء", "إضافة وترميم", "إعادة بناء", "إزالة"].map((action) => {
                const matching = list.filter(
                  (x) => x.wall.a.action === action && x.result.q,
                );
                return matching.length ? (
                  <span key={action}>
                    {" "}
                    · {action}{" "}
                    {fmt(
                      matching.reduce(
                        (s, x) => s.add(x.result.q!.g.volume),
                        new D(0),
                      ),
                    )}{" "}
                    م³
                  </span>
                ) : null;
              })}
            </h4>
            {list.map(({ wall, result: r }) => (
              <div className="ccRow" key={wall.id}>
                <span>
                  {wall.a.code} · {wall.a.action} · {wall.a.brick} ·{" "}
                  {fmt(r.q?.g.net)} {wall.a.measure}
                </span>
                <button onClick={() => edit(wall)}>تعديل</button>
                <button
                  onClick={() =>
                    edit({
                      ...wall,
                      id: id(),
                      a: { ...wall.a, code: "", pay: "", actual: "" },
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
                          "حذف الجدار المحلي فقط؟ تبقى الفقرات المرحلة في جدول الكميات.",
                        )
                      ) {
                        persist(saved!.filter((x) => x.id !== wall.id));
                        if (wall.id === w.id) edit(create());
                      }
                    })
                  }
                >
                  حذف
                </button>
              </div>
            ))}
          </div>
        ))}
      </section>
    </div>
  );
}
