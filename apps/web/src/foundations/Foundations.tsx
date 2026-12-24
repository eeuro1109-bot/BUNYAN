import { useState, useMemo, useSyncExternalStore } from "react";
import { units, type UnitId } from "@bunyan/units";
import { D, sum, type Num } from "@bunyan/clearing";
import { boq } from "../boq/store.ts";
import { foundationItems } from "../library/catalog.ts";
import { earthRoutes } from "../earth-routes.ts";
import type { Translate } from "../preferences.tsx";
import Metric from "../Metric.tsx";
import "../concrete/concrete.css";
import {
  schema,
  fresh,
  newLine,
  calculate,
  volumeRoles,
  shapes,
  changeUnit,
  type Line,
  type Foundation,
} from "./engine.ts";

const types: Record<string, string[]> = {
  isolated: ["منفرد", "مركزي", "لامركزي", "عمود مفرد", "عمودان", "مع رقبة"],
  combined: ["مشترك", "مستطيل", "شبه منحرف", "غير منتظم", "متغير المقطع"],
  strap: ["مربوط", "جسر ربط", "جسر موازنة"],
  strip: [
    "شريطي",
    "تحت جدار",
    "صف أعمدة",
    "مستمر",
    "متقطع",
    "متدرج",
    "مائل",
    "متفرع",
  ],
  raft: [
    "حصيري",
    "مسطح",
    "متغير",
    "جسور علوية",
    "جسور سفلية",
    "تغليظات",
    "صندوقي",
    "خلوي",
    "حفر ومناسيب",
    "حصيرة على ركائز",
  ],
  special: [
    "خاص",
    "معدات ومكائن",
    "كتلي",
    "حلقي لخزان أو صومعة",
    "برج أو منشأ معدني",
    "جسر أو دعامة",
    "حجري أو مبني",
    "مجوف",
    "مضلع",
    "مسبق الصب",
    "أخرى",
  ],
};
const labels: Record<string, string> = {
  box: "مستطيل",
  square: "مربع",
  polygon: "مضلع",
  trapezoid: "شبه منحرف",
  circle: "دائرة",
  ring: "حلقي",
  frustum: "جوانب مائلة",
  taper: "عرض وسمك متغيران",
  triangle: "مثلث بسماكات الرؤوس",
  section: "مقطع ثابت",
  face: "وجه مستوٍ",
  round: "دائري",
  slope: "وجه مائل",
  void: "فتحة أو تجويف",
  extra: "فقرة مخصصة / ملحق",
  geometry: "تفصيلي",
  manual: "يدوي",
  yes: "نعم",
  no: "لا",
  fixed: "عدد صريح",
  max: "حد أقصى مع قضيب عند الطرفين",
  pitch: "خطوة ثابتة من طرف واحد",
  radial: "محيط مغلق · تباعد أقصى",
  density: "مساحة × كثافة",
  approx: "تقريبي d²/162 • mm",
  radius: "نصف القطر",
  diameter: "القطر",
  ready: "جاهزة",
  approved: "خلطة حجمية معتمدة",
  none: "دون تحليل",
  ...Object.fromEntries(
    Object.entries(foundationItems).map(([k, v]) => [k, v[0]]),
  ),
};
const barKinds = [
  "شبكة سفلية",
  "شبكة علوية",
  "إضافي ومركز",
  "حواف وزوايا",
  "حول الفتحات",
  "أشاير أعمدة",
  "أشاير جدران",
  "كانات وروابط",
  "كراسي ومباعدات",
  "ربط وتثبيت",
  "دائري",
  "شعاعي",
  "شبكة ملحومة",
  "أخرى",
];
function groupRows<T>(rows: T[], by: (row: T) => string) {
  const result: Record<string, T[]> = Object.create(null);
  for (const row of rows) (result[by(row)] ??= []).push(row);
  return result;
}
const fmt = (x: Num) => x.toSignificantDigits(10).toString();
export function fields(
  data: Record<string, string>,
  patch: (p: Record<string, string>) => void,
) {
  return (
    k: string,
    title: string,
    options?: readonly string[] | Record<string, string>,
  ) => {
    const value = data[k] ?? "";
    const choices = Array.isArray(options)
      ? options.map((x) => [x, labels[x] ?? x])
      : Object.entries(options ?? {});
    return (
      <label key={k}>
        {title}
        {options ? (
          <select
            value={value}
            onChange={(e) => patch({ [k]: e.target.value })}
          >
            <option value="">—</option>
            {choices.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        ) : k === "points" ? (
          <textarea
            dir="ltr"
            value={value}
            onChange={(e) => patch({ [k]: e.target.value })}
          />
        ) : (
          <input
            dir="auto"
            value={value}
            onChange={(e) => patch({ [k]: e.target.value })}
          />
        )}
      </label>
    );
  };
}
export function editLine(
  r: Line,
  update: (p: Partial<Line>) => void,
  pile = false,
  externalPayment = false,
) {
  const F = fields(r, update),
    shape = r.shape,
    manual = r.mode === "manual",
    solid = volumeRoles.includes(r.role) || r.role === "void",
    mapped = shapes.slice(0, 4).includes(shape);
  const radial = (
    <>
      {F("measure", "القياس", ["radius", "diameter"])}
      {r.measure === "diameter"
        ? F("diameter", "القطر")
        : F("radius", "نصف القطر")}
    </>
  );
  const bar = r.role === "bar",
    form = r.role === "form",
    extra = r.role === "extra";
  return (
    <div className="ccGrid">
      {F("mark", "رمز السطر")}
      {F("description", "الوصف / الموضع")}
      {solid && !manual && (
        <>
          {F("shape", "الشكل", r.role === "void" ? shapes.slice(0, 4) : shapes)}
          {mapped && shape !== "polygon" && (
            <>
              {F("x", "X بداية المحور")}
              {F("y", "Y مركز العرض")}
            </>
          )}
          {["polygon", "triangle"].includes(shape) &&
            F("points", "رؤوس X,Y مفصولة بـ ;")}
          {[
            "box",
            "square",
            "trapezoid",
            "frustum",
            "taper",
            "section",
          ].includes(shape) && F("l", "الطول")}
          {["box", "trapezoid", "frustum", "taper"].includes(shape) &&
            F("w", "العرض الأول")}
          {["trapezoid", "frustum", "taper"].includes(shape) &&
            F("w2", "العرض الثاني")}
          {shape === "frustum" && F("l2", "الطول العلوي")}
          {["circle", "ring"].includes(shape) && radial}
          {shape === "ring" && F("inner", "نصف القطر الداخلي")}
          {shape === "section" ? (
            F("area", "مساحة المقطع m²")
          ) : shape === "triangle" ? (
            <>
              {F("h", "t₁")}
              {F("h2", "t₂")}
              {F("h3", "t₃")}
            </>
          ) : (
            <>
              {F("levels", "بالمناسيب؟", ["no", "yes"])}
              {(mapped || r.levels === "yes") && F("bottom", "منسوب القاع Z")}
              {r.levels === "yes"
                ? F("top", "منسوب الأعلى")
                : F("h", "السماكة / الارتفاع / العمق")}
              {shape === "taper" && F("h2", "السماكة الثانية")}
            </>
          )}
        </>
      )}
      {volumeRoles.includes(r.role) && (
        <>
          {F(
            "kind",
            "المادة",
            r.role === "masonry"
              ? ["حجر", "طابوق", "بلوك"]
              : ["مسلحة", "عادية", "كتلية", "خاصة", "مسبقة الصب", "حقن"],
          )}
          {F("grade", "الدرجة")}
          {F("density", "كثافة اختيارية kg/m³")}
          {r.role !== "masonry" &&
            F("mix", "طريقة التوريد", ["none", "ready", "approved"])}
          {r.mix === "approved" && (
            <>
              {F("ratio", "سمنت : رمل : حصى")}
              {F("dry", "معامل الجاف", ["1.52", "1.54"])}
              {F("mixRef", "سند اعتماد الخلطة و 1400 kg/m³ للسمنت")}
            </>
          )}
        </>
      )}
      {bar && (
        <>
          {F(
            "use",
            "الموضع",
            pile
              ? [
                  ...barKinds,
                  "طولي",
                  "كانة مضلعة",
                  "كانة دائرية",
                  "حلزون",
                  "حلقة تقوية",
                  "أشاير القبعة",
                ]
              : barKinds,
          )}
          {F("direction", "الاتجاه / الطبقة")}
          {F("kind", "نوع الحديد")}
          {F("grade", "درجة الحديد")}
          {F("d", "Ø mm")}
          {!manual && (
            <>
              {F("shape", "شكل القضيب", [
                "مستقيم",
                "منحني",
                "متدرج",
                "مركب",
                "حلقة",
              ])}
              {F("layout", "التوزيع", ["fixed", "max", "pitch", "radial"])}
              {r.layout === "fixed" ? (
                F("count", pile ? "العدد للركيزة" : "العدد للأساس")
              ) : (
                <>
                  {r.layout === "radial"
                    ? F("pathRadius", "نصف قطر مسار التوزيع")
                    : F("span", "البعد الكلي للتوزيع")}
                  {F("pitch", "التباعد المحوري")}
                </>
              )}
              {pile && r.use === "حلزون" ? (
                <>
                  {F("coil", "قطر محور الحلزون m")}
                  {F("step", "الخطوة m")}
                  {F("turns", "عدد اللفات الفعلي")}
                  {F("legs", "نهايات مستقيمة m أو 0")}
                </>
              ) : (
                F("legs", "مستقيمات المحور  +  (0 للحلقة)")
              )}
              {F("arcs", "أقواس R@° مفصولة بـ ;")}
              {F("hooks", "إجمالي الخطافات للقطعة")}
              {F("anchor", "التثبيت")}
              {F("laps", "عدد التراكبات")}
              {F("lap", "طول التراكب")}
              {F("weight", "وزن المتر", ["density", "approx"])}
              {r.weight === "density" && F("density", "كثافة kg/m³")}
            </>
          )}
        </>
      )}
      {form && (
        <>
          {F("system", "نظام القالب", ["خشبي", "معدني", "بلاستيكي", "خاص"])}
          {F("life", "الاستعمال", ["دائم", "قابل للإزالة"])}
          {F("contact", "تلامس فعلي؟", ["yes", "no"])}
          {!manual && (
            <>
              {F("shape", "الوجه", ["face", "round", "slope"])}
              {F("faces", "عدد الأوجه المتماثلة")}
              {shape === "round" ? radial : F("l", "الطول السفلي")}
              {F("h", "الارتفاع")}
              {shape === "slope" && (
                <>
                  {F("l2", "الطول العلوي")}
                  {F("offset", "البروز الأفقي")}
                </>
              )}
            </>
          )}
          {F("panel", "مساحة اللوح m² اختياري")}
          {r.panel && F("reuse", "مرات الاستخدام")}
        </>
      )}
      {extra &&
        F(
          "unit",
          "الوحدة",
          Object.fromEntries(
            Object.entries(units).map(([k, u]) => [k, u.name.ar + " · " + k]),
          ),
        )}
      {(manual || extra || r.role === "coupler") &&
        F(
          "qty",
          "الإجمالي لكل أساس · " +
            (extra
              ? (r.unit ?? "")
              : (foundationItems[r.role as keyof typeof foundationItems]?.[2] ??
                "")),
        )}
      {r.role !== "void" && (
        <>
          {F("spec", "المواصفة")}
          {(manual || extra || form || (solid && !mapped)) &&
            F("cut", "خصم موثق لكل وحدة / وجه")}
          {F("waste", "هدر % اختياري")}
          {F("supplyFactor", "أو معامل توريد ≥ 1")}
          {!externalPayment && F("pay", "دفع المجموعة بوحدة البند")}
          {!externalPayment && F("reason", "سند الكيل والخصم والتوريد")}
        </>
      )}
    </div>
  );
}
export default function Foundations({ t }: { t: Translate }) {
  const key =
    "bunyan.shallow.v1:" +
    encodeURIComponent(
      JSON.stringify([boq.storageScope, boq.projectId, boq.user]),
    );
  return <Editor key={key} storage={key} t={t} />;
}
function linksSummary(f: Foundation, rows: ReturnType<typeof boq.getBOQItems>) {
  return rows
    .filter((r) => f.links.includes(r.id))
    .map((x) => x.ar + " · " + x.net + " " + x.unit)
    .join(" / ");
}
function Editor({ storage, t }: { storage: string; t: Translate }) {
  useSyncExternalStore(boq.subscribe, boq.revision);
  const [saved, setSaved] = useState(() => {
    try {
      return schema
        .array()
        .parse(JSON.parse(localStorage.getItem(storage) ?? "[]"));
    } catch {
      return null;
    }
  });
  const [f, set] = useState(fresh),
    [msg, tell] = useState(""),
    [confirmed, confirmScope] = useState(false),
    [group, sort] = useState("type"),
    [display, setDisplay] = useState("m3");
  const a = f.info,
    rows = boq.getBOQItems(),
    posted = rows.filter(
      (x) => x.calculatorId === "shallow" && x.elementId === f.id,
    );
  function edit(x: Foundation) {
    set(x);
    confirmScope(false);
    tell("");
  }
  const F = fields(a, (p) => edit({ ...f, info: { ...a, ...p } }));
  const active = f.lines.filter((r) => r.mode === a.method);
  const linkText = linksSummary(f, rows);
  function add(role: string) {
    if (!a.method) return;
    const r = newLine(role);
    r.mode = a.method!;
    if (role === "bar") r.shape = "مستقيم";
    edit({ ...f, lines: [...f.lines, r] });
  }
  function persist(next: Foundation[]) {
    if (!saved) throw Error("تعذرت الاستعادة");
    const stored = localStorage.getItem(storage) ?? "[]";
    if (
      JSON.stringify(schema.array().parse(JSON.parse(stored))) !==
      JSON.stringify(saved)
    )
      throw Error("تغيرت البيانات، أعد التحميل");
    localStorage.setItem(storage, JSON.stringify(schema.array().parse(next)));
    setSaved(next);
  }
  function run(fn: () => void) {
    try {
      fn();
    } catch (e) {
      tell(e instanceof Error ? e.message : "تعذر الحفظ");
    }
  }
  const result = useMemo(() => {
    try {
      return { items: calculate(f), error: "" };
    } catch (e) {
      return {
        items: [],
        error: e instanceof Error ? e.message : "تحقق من المدخلات",
      };
    }
  }, [f]);
  const items = result.items;
  const links = rows.filter((x) => f.links.includes(x.id));
  const grouped = groupRows(saved ?? [], (x) => x.info[group] ?? "—");
  const stale = posted.some(
    (p) => !items.some((i) => i.entry.recordId === p.recordId),
  );
  const repeated = rows.some((x) => {
    if (x.calculatorId !== "shallow" || x.elementId === f.id) return false;
    try {
      const old = JSON.parse(x.inputs);
      return ["code", "zone", "floor", "axes"].every(
        (k) =>
          String(old[k] ?? "")
            .trim()
            .toLowerCase() === (a[k] ?? "").trim().toLowerCase(),
      );
    } catch {
      return false;
    }
  });
  const ready = !!(
    items.length &&
    a.code?.trim() &&
    a.source?.trim() &&
    a.type &&
    a.variant &&
    confirmed &&
    !repeated &&
    !stale &&
    links.length === f.links.length &&
    items.every(
      ({ r, pay, entry }) =>
        pay &&
        entry.reason?.trim() &&
        (!volumeRoles.includes(r.role) ||
          (r.kind &&
            (r.role === "masonry" || r.role === "grout" || r.grade?.trim()))),
    )
  );
  function save() {
    if (!saved || !a.code?.trim() || !a.type || !a.method)
      throw Error("حدد النوع والرمز والطريقة");
    if (
      saved.some(
        (x) =>
          x.id !== f.id &&
          x.info.code?.trim().toLowerCase() === a.code!.trim().toLowerCase() &&
          ["zone", "floor", "axes"].every(
            (k) =>
              (x.info[k] ?? "").trim().toLowerCase() ===
              (a[k] ?? "").trim().toLowerCase(),
          ),
      )
    )
      throw Error("رمز مكرر في الموقع نفسه");
    persist([...saved.filter((x) => x.id !== f.id), f]);
    tell("تم الحفظ");
  }
  const table = (heads: string[], body: (string | number)[][]) => (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", textAlign: "start" }}>
        <thead>
          <tr>
            {heads.map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, i) => (
            <tr key={i}>
              {row.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const bars = items.filter((i) => i.r.role === "bar");
  const groups = groupRows(bars, (i) =>
    [i.entry.materials?.[0]?.variant, i.r.grade, i.r.spec].join(" · "),
  );
  return (
    <div className="cc" dir="rtl" lang="ar">
      <header>
        <a href="#/takeoff">{t("حساب الكميات", "Takeoff")}</a>
        <h2>الأسس السطحية</h2>
        <a href="#/boq">Master BOQ</a>
        <button onClick={() => edit(fresh())}>أساس جديد +</button>
      </header>
      <section className="card">
        <p>
          حصر فقط • لا يثبت سلامة التصميم أو التربة أو المطابقة. تؤخذ الاشتراطات
          من مستند المشروع. الركائز خارج هذا الحصر.
        </p>
        <div className="ccGrid">
          <label>
            النوع
            <select
              value={a.type ?? ""}
              onChange={(e) =>
                edit({
                  ...f,
                  info: { ...a, type: e.target.value, variant: "" },
                })
              }
            >
              {Object.entries(types).map(([k, v]) => (
                <option value={k} key={k}>
                  {v[0]}
                </option>
              ))}
            </select>
          </label>
          {F("variant", "التكوين", types[a.type!]?.slice(1) ?? [])}
          {["combined", "strap", "isolated"].includes(a.type!) &&
            F("columns", "رموز الأعمدة والمحاور / اللامركزية")}
          {F("code", "رمز المجموعة")}
          {F("n", "عدد الأسس المتطابقة")}
          {F("zone", "المنطقة")}
          {F("floor", "الطابق")}
          {F("axes", "المحاور")}
          {F("method", "طريقة مستقلة", ["geometry", "manual"])}
          {F("unit", "وحدة جميع الأطوال والمناسيب", ["m", "cm", "mm", "ft"])}
          {F("cover", "الغطاء الصافي")}
          {F("source", "المصدر / اللوحة / الإصدار والبند")}
          {F("notes", "ملاحظات وشروط المشروع")}
        </div>
      </section>
      <section className="card">
        <h3>تفاصيل أساس واحد • العدد يطبق مرة واحدة</h3>
        <p>
          تغيير الوحدة يعيد تفسير المدخلات. تُحفظ طريقتا الحساب منفصلتين وتُحسب
          النشطة فقط. أدخل كل درجة أو جسر أو طبقة بسطر مستقل.
        </p>
        {a.method === "geometry" && (
          <small>
            الإحداثيات محلية مشتركة. المستطيل وشبه المنحرف باتجاه +X. للمسارات
            المائلة استخدم حدود المضلع. أولوية التقاطعات للسطر الأسبق. الفتحات
            المكانية تخصم من جميع المجسمات المحددة بالموقع ضمن مناسيبها. للأشكال
            الأخرى أدخل الخصم الصافي يدوياً. لكل اتجاه شبكة سطر حديد مستقل،
            والخطافات والوصلات لا تتكرر ضمن المستقيمات.
          </small>
        )}
        {active.map((r) => (
          <section className="card" key={r.id}>
            <header>
              <h4>
                {labels[r.role]} · {r.mark}
              </h4>
              <button
                onClick={() =>
                  edit({ ...f, lines: f.lines.filter((x) => x !== r) })
                }
              >
                حذف السطر
              </button>
            </header>
            {editLine(r, (p) =>
              edit({
                ...f,
                lines: f.lines.map((x) =>
                  x === r ? { ...r, ...p, ...(p.shape ? { cut: "" } : {}) } : x,
                ),
              }),
            )}
          </section>
        ))}
        <div className="ccRow">
          {[
            ...Object.keys(foundationItems),
            ...(a.method === "geometry" ? ["void"] : []),
            "extra",
          ].map((k) => (
            <button key={k} onClick={() => add(k)}>
              + {labels[k]}
            </button>
          ))}
        </div>
      </section>
      <details className="card">
        <summary>
          الأعمال المرتبطة • روابط فقط دون إعادة احتساب ({links.length})
        </summary>
        <div className="ccRow">
          {earthRoutes.map((r) => (
            <a key={r.path} href={"#" + r.path}>
              {r.label[0]}
            </a>
          ))}
          <a href="#/takeoff/concrete">الخرسانة</a>
          <a href="#/takeoff/masonry">المباني</a>
        </div>
        <p>
          احفظ قبل الانتقال. اربط العمل المسجل أو أضف فقرة مخصصة للعزل والحماية
          والفواصل وموانع المياه والأنابيب والمسامير والصفائح والمباعدات
          والمعالجة والملحقات.
        </p>
        {rows
          .filter((x) => x.calculatorId !== "shallow")
          .map((x) => (
            <label key={x.id}>
              <input
                type="checkbox"
                checked={f.links.includes(x.id)}
                onChange={(e) =>
                  edit({
                    ...f,
                    links: e.target.checked
                      ? [...f.links, x.id]
                      : f.links.filter((id) => id !== x.id),
                  })
                }
              />
              {x.ar} · {x.net} {x.unit}
            </label>
          ))}
        {links.length !== f.links.length && (
          <button onClick={() => edit({ ...f, links: links.map((x) => x.id) })}>
            فك الروابط المحذوفة
          </button>
        )}
      </details>
      <section className="card" aria-live="polite">
        <header>
          <h3>نتائج المجموعة</h3>
          <select
            aria-label="وحدة عرض الحجم"
            value={display}
            onChange={(e) => setDisplay(e.target.value)}
          >
            {["m3", "cm3", "mm3"].map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </header>
        {linkText && <p>أعمال مرتبطة خارج المجاميع · {linkText}</p>}
        {result.error && <p role="alert">{result.error}</p>}
        {items.length > 0 && (
          <>
            <div className="ccStats">
              <Metric
                label="صافي الخرسانة دون الحقن والمباني"
                value={changeUnit(
                  sum(
                    items
                      .filter((i) =>
                        ["base", "blind", "neck", "beam", "thick"].includes(
                          i.r.role,
                        ),
                      )
                      .map((i) => i.net),
                  ),
                  "m3",
                  display as UnitId,
                )}
                unit={display}
              />
              <Metric
                label="وزن الحديد"
                value={sum(bars.map((i) => i.net))}
                unit="t"
              />
              <Metric
                label="التلامس"
                value={sum(
                  items.filter((i) => i.r.role === "form").map((i) => i.net),
                )}
                unit="m²"
              />
            </div>
            {table(
              [
                "الرمز",
                "البند",
                "الوحدة",
                "الإجمالي",
                "الخصم",
                "الصافي",
                "التوريد",
                "الدفع",
              ],
              items.map((i) => [
                i.r.mark,
                labels[i.r.role]!,
                i.entry.unit,
                fmt(new D(i.entry.gross)),
                fmt(new D(i.entry.deductions!)),
                fmt(i.net),
                fmt(i.supply),
                i.pay ? fmt(i.pay) : "—",
              ]),
            )}
            {bars.some((i) => i.bbs) &&
              table(
                [
                  "BBS",
                  "الشكل",
                  "الموضع",
                  "Ø mm",
                  "العدد",
                  "قص m",
                  "مجموع m",
                  "kg/m",
                  "kg",
                ],
                bars.flatMap(({ r, bbs: b }) =>
                  b
                    ? [
                        [
                          r.mark,
                          r.shape,
                          [r.use, r.direction].join(" "),
                          fmt(b.d),
                          fmt(b.pieces),
                          fmt(b.length),
                          fmt(b.total),
                          fmt(b.kg),
                          fmt(b.total.mul(b.kg)),
                        ],
                      ]
                    : [],
                ),
              )}
            {bars.length > 0 &&
              table(
                ["القطر · الدرجة · النوع · المواصفة", "الصافي t", "التوريد t"],
                Object.entries(groups).map(([k, g]) => [
                  k,
                  fmt(sum(g!.map((i) => i.net))),
                  fmt(sum(g!.map((i) => i.supply))),
                ]),
              )}
            <details>
              <summary>التعويض والمعادلات والمواد</summary>
              {items.map(({ entry, r }) => (
                <p key={r.id}>
                  {r.mark} · <bdi>{entry.formula}</bdi>{" "}
                  {entry.materials?.map((m) => (
                    <span key={m.materialId}>
                      {" "}
                      · {m.name} {fmt(new D(m.supplyQuantity!))} {m.unit}
                    </span>
                  ))}
                </p>
              ))}
            </details>
          </>
        )}
        {repeated && (
          <p role="alert">
            سبق ترحيل هذا الرمز في الموقع نفسه. حدّث المجموعة الأصلية.
          </p>
        )}
        {stale && (
          <p role="alert">
            يوجد سطر مرحّل خارج القائمة الحالية. راجعه في BOQ قبل إعادة الترحيل.
          </p>
        )}
        <label>
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => confirmScope(e.target.checked)}
          />
          راجعت الحدود والتداخلات والأعمال المرتبطة والخصومات والهدر وكميات
          الدفع وفق المستند. أكدت فصل أي أجزاء لا يشملها القص الآلي.
        </label>
        <p>
          للترحيل أكمل المادة والدرجة حسب البند والرمز والتكوين والمصدر وكمية
          الدفع وسندها لكل سطر. غياب الهدر يعني عرض الصافي دون زيادة.
        </p>
        <div className="ccRow">
          <button onClick={() => run(save)}>حفظ المجموعة</button>
          <button
            data-variant="primary"
            disabled={!ready}
            onClick={() =>
              run(() => {
                save();
                boq.addBOQItem(items.map((x) => x.entry));
                tell("تم ترحيل المجموعة");
              })
            }
          >
            {posted.length ? "تحديث" : "ترحيل"} إلى BOQ
          </button>
          <strong role="status">{msg}</strong>
        </div>
      </section>
      <section className="card">
        <header>
          <h3>الأسس المحفوظة</h3>
          <select
            aria-label="التجميع"
            value={group}
            onChange={(e) => sort(e.target.value)}
          >
            <option value="type">النوع</option>
            <option value="zone">المنطقة</option>
            <option value="code">الرمز</option>
          </select>
        </header>
        {!saved && (
          <p>تعذرت استعادة البيانات. الحفظ محظور لحماية النسخة الأصلية.</p>
        )}
        {Object.entries(grouped).map(([k, list]) => (
          <div key={k}>
            <h4>{group === "type" ? types[k]?.[0] : k}</h4>
            {list!.map((x) => (
              <div className="ccRow" key={x.id}>
                <span>
                  {x.info.code} · {x.info.zone} · {x.info.n}
                </span>
                <button onClick={() => edit(x)}>تعديل</button>
                <button
                  onClick={() =>
                    edit({
                      ...x,
                      id: crypto.randomUUID(),
                      info: { ...x.info, code: "" },
                      links: [],
                      lines: x.lines.map((l) => ({
                        ...l,
                        id: crypto.randomUUID(),
                        pay: "",
                      })),
                    })
                  }
                >
                  تكرار
                </button>
                <button
                  onClick={() =>
                    run(() => {
                      if (
                        window.confirm(
                          "حذف المجموعة المحفوظة؟ تبقى بنود BOQ مستقلة.",
                        )
                      ) {
                        persist(saved!.filter((v) => v.id !== x.id));
                        if (x.id === f.id) edit(fresh());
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
