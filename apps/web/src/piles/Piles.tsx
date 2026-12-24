import { useState, useSyncExternalStore, useMemo } from "react";
import { D, sum, type Num } from "@bunyan/clearing";
import { units } from "@bunyan/units";
import { boq } from "../boq/store.ts";
import { foundationItems } from "../library/catalog.ts";
import type { Translate } from "../preferences.tsx";
import { fields, editLine } from "../foundations/Foundations.tsx";
import { newLine, type Line } from "../foundations/engine.ts";
import {
  instance,
  register,
  start,
  takeoff,
  uid,
  type Group,
  type Data,
} from "./engine.ts";

const families: Record<string, string[]> = {
  "محفورة ومصبوبة": [
    "جاف",
    "رطب",
    "قاعدة موسعة",
    "تثبيت صخري",
    "متغيرة القطر",
    "Barrette",
    "Drilled shaft",
  ],
  "خرسانية مدقوقة": ["مسبقة الصب", "مسبقة الإجهاد", "مغزلية", "متعددة القطع"],
  فولاذية: [
    "H",
    "أنبوب مفتوح",
    "أنبوب مغلق",
    "مقطع مركب",
    "مملوءة بالخرسانة",
    "لولبية",
  ],
  إزاحة: ["مدقوقة مصبوبة موقعياً", "Franki", "إزاحة كاملة"],
  "حفر مستمر": ["CFA", "حفر وحقن مستمر"],
  دقيقة: ["محقونة", "قضيب فولاذي", "أنبوب فولاذي", "تثبيت صخري"],
  خاصة: [
    "خشبية",
    "مركبة",
    "مائلة",
    "شد ورفع",
    "متجاورة",
    "متقاطعة",
    "لوحية",
    "بحرية",
    "جسور",
    "آبار",
    "قيسونات",
    "أخرى",
  ],
};
const roles: Data = {
  layer: "طبقة",
  bore: "مقطع حفر",
  shaft: "مقطع صب أو تصنيع",
  fill: "ملء داخلي",
  casing: "غلاف",
  tube: "أنبوب",
  profile: "مقطع فولاذي",
  piece: "قطعة مسبقة الصب",
  prestress: "إجهاد مسبق",
  cage: "تسليح القفص",
  liquid: "سائل حفر",
  inject: "حقن",
  cap: "جزء قبعة",
  other: "عمل أو مادة",
};
const extras = [
  "رؤوس",
  "أحذية",
  "صفائح",
  "وصلات ميكانيكية",
  "مباعدات مركزية",
  "عمليات الحفر",
  "عمليات الدق",
  "الرفع",
  "النقل",
  "التركيب",
  "منصة العمل",
  "تحريك المعدات",
  "قطع متبقية",
  "حماية من التآكل",
  "بنتونايت",
  "بوليمر",
  "ماء",
  "سمنت حقن",
  "إضافات",
  "خشب",
  "أعمال سند",
  "أخرى",
];
const yes = ["نعم", "لا"];
const fmt = (x?: Num | null) =>
  x == null ? "—" : x.toSignificantDigits(10).toString();
function groupBy<T>(rows: T[], key: (x: T) => string) {
  const groups = new Map<string, T[]>();
  for (const x of rows) {
    const k = key(x);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(x);
  }
  return [...groups];
}
function part(r: Line, patch: (p: Data) => void) {
  const F = fields(r, patch),
    k = r.role;
  if (k === "cap" || k === "cage") {
    const role = k === "cap" ? r.component! : "bar";
    return (
      <>
        <div className="ccGrid">
          {k === "cap" ? (
            <>
              {fields(r, (p) =>
                patch({
                  ...newLine("cap"),
                  id: r.id,
                  mode: "geometry",
                  component: p.component!,
                  shape:
                    p.component === "bar"
                      ? "مستقيم"
                      : p.component === "form"
                        ? "face"
                        : "box",
                  mark: r.mark,
                }),
              )("component", "الجزء", {
                ...Object.fromEntries(
                  Object.entries(foundationItems).map(([key, v]) => [
                    key,
                    v[0],
                  ]),
                ),
                base: "جسم القبعة",
                void: "تجويف محدد بالموقع",
              })}
              {role === "base" && (
                <>
                  {F("headArea", "مساحة الرأس المشتركة m²")}
                  {F("embed", "طول التداخل بالمحور")}
                  {F("heads", "أرقام الرؤوس من السجل مفصولة بفواصل")}
                </>
              )}
            </>
          ) : (
            <>
              {F("start", "بداية منطقة القفص m")}
              {F("length", "طول المنطقة m")}
              {F("cageD", "قطر القفص m")}
            </>
          )}
        </div>
        {role &&
          editLine(
            { ...r, role },
            (updates) => patch(updates as Data),
            k === "cage",
            true,
          )}
      </>
    );
  }
  return (
    <div className="ccGrid">
      {F("mark", "رمز السطر")}
      {F("spec", "المواصفة / المصدر")}
      {k === "layer" && F("medium", "الطبقة", ["تربة", "صخر", "مواد أخرى"])}
      {!["other", "liquid", "inject"].includes(k) &&
        F("length", "طول محوري للجزء m")}
      {["bore", "shaft", "fill"].includes(k) && (
        <>
          {F("shape", "المقطع", {
            round: "دائري",
            bell: "قطر متغير / توسعة",
            rectangle: "مستطيل أو مربع",
            polygon: "مضلع",
          })}
          {r.shape === "rectangle" ? (
            <>
              {F("width", "العرض")}
              {F("breadth", "البعد الآخر")}
              {F("iw", "العرض الداخلي")}
              {F("ib", "البعد الداخلي")}
            </>
          ) : r.shape === "polygon" ? (
            <>
              {F("points", "X,Y مفصولة بـ ;")}
              {F("innerArea", "تجويف صافٍ m²")}
            </>
          ) : (
            <>
              {F("diameter", "القطر الخارجي")}
              {r.shape === "bell" && F("end", "القطر الثاني")}
              {F("inner", "قطر التجويف الثابت")}
            </>
          )}
          {k === "fill" && F("grade", "درجة الملء")}
        </>
      )}
      {["profile", "tube", "casing", "prestress", "piece"].includes(k) && (
        <>
          {F(
            "kind",
            "الصنف",
            k === "casing"
              ? ["مؤقت", "دائم"]
              : k === "tube"
                ? ["جسم الركيزة", "فحص سلامة", "حقن", "تثبيت"]
                : k === "prestress"
                  ? ["كابل", "قضيب"]
                  : undefined,
          )}
          {F("grade", "الدرجة")}
          {F("qty", "عدد القطع المتماثلة")}
          {["tube", "casing"].includes(k) && (
            <>
              {F("diameter", "القطر الخارجي m")}
              {F("wall", "سمك الجدار m")}
              {F("density", "الكثافة kg/m³")}
              {F("outside", "طلاء خارجي", yes)}
              {F("inside", "طلاء داخلي", yes)}
              {k === "tube"
                ? F("fill", "إجمالي طول الملء")
                : r.kind === "مؤقت" && F("pull", "إجمالي طول السحب")}
            </>
          )}
          {["profile", "prestress"].includes(k) && (
            <>
              {F("mass", "وزن المتر kg/m")}
              {F("ref", "مرجع المقطع")}
              {F("perimeter", "المحيط المطلي m")}
            </>
          )}
          {F("joints", "إجمالي الوصلات")}
          {F("weld", "إجمالي اللحام m")}
        </>
      )}
      {k === "liquid" && (
        <>
          {F("kind", "السائل", ["بنتونايت", "بوليمر", "ماء", "آخر"])}
          {F("initial", "رصيد البداية m³")}
          {F("fresh", "جديد m³")}
          {F("circulated", "متداول m³")}
          {F("recovered", "مسترجع نهائي m³")}
          {F("reject", "ملوث للتخلص m³")}
        </>
      )}
      {k === "inject" && (
        <>
          {F("kind", "المرحلة", ["حقن أولي", "حقن لاحق", "منطقة تثبيت صخري"])}
          {F("qty", "النظري m³")}
          {F("actual", "الفعلي m³")}
          {F("pressure", "الضغط المسجل MPa")}
        </>
      )}
      {k === "other" && (
        <>
          {F("kind", "النشاط", extras)}
          {F("scope", "يخص", { group: "المجموعة", single: "الركيزة الواحدة" })}
          {F(
            "unit",
            "الوحدة",
            Object.fromEntries(
              Object.entries(units).map(([k, v]) => [
                k,
                v.symbol.ar + " · " + v.name.ar,
              ]),
            ),
          )}
          {F("qty", "الصافي")}
          {F("actual", "المنفذ")}
          {F("material", "مادة للتوريد؟", yes)}
        </>
      )}
    </div>
  );
}
export default function Piles({ t }: { t: Translate }) {
  const storage =
    "bunyan.piles.v1:" +
    JSON.stringify([boq.storageScope, boq.projectId, boq.user]);
  return <Editor storage={storage} key={storage} t={t} />;
}
function Editor({ storage, t }: { storage: string; t: Translate }) {
  useSyncExternalStore(boq.subscribe, boq.revision);
  const [saved, store] = useState(() => {
    try {
      return register
        .array()
        .parse(JSON.parse(localStorage.getItem(storage) ?? "[]"));
    } catch {
      return null;
    }
  });
  const [g, set] = useState(start),
    [msg, tell] = useState(""),
    [amount, size] = useState("1"),
    [index, pick] = useState(0),
    [by, group] = useState("type"),
    [review, approve] = useState(false);
  const a = g.info,
    p = g.piles[index]!,
    F = fields(a, (patch) => edit({ ...g, info: { ...a, ...patch } })),
    P = fields(p, (patch) =>
      edit({
        ...g,
        piles: g.piles.map((x) =>
          x === p ? { ...x, ...patch, approval: patch.approval ?? "معلق" } : x,
        ),
      }),
    );
  function edit(next: Group) {
    if (next.info !== g.info || next.parts !== g.parts)
      next = {
        ...next,
        piles: next.piles.map((x) =>
          x.approval === "معتمد" ? { ...x, approval: "معلق" } : x,
        ),
      };
    set(next);
    approve(false);
    tell("");
  }
  function open(next: Group) {
    pick(0);
    size(String(next.piles.length));
    edit(next);
  }
  const posted = boq.getBOQItems().filter((x) => x.calculatorId === "piles");
  function persist(data: Group[]) {
    if (
      !saved ||
      JSON.stringify(
        register
          .array()
          .parse(JSON.parse(localStorage.getItem(storage) ?? "[]")),
      ) !== JSON.stringify(saved)
    )
      throw Error("تعذر الحفظ أو تغير السجل. أعد التحميل.");
    const next = register.array().parse(data);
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
  function save() {
    if (!saved || !a.code?.trim() || !a.type || !a.function)
      throw Error("أكمل رمز المجموعة والنوع والوظيفة");
    persist([...saved.filter((x) => x.id !== g.id), g]);
    tell("حُفظت المجموعة");
  }
  const result = useMemo(() => {
    try {
      return { data: takeoff(g) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "راجع المدخلات" };
    }
  }, [g]);
  const d = result.data,
    selected = d?.rows.filter((x) => g.billing[x.id]?.choose === "yes") ?? [];
  const stale = posted.some(
    (x) =>
      x.elementId === g.id &&
      !selected.some((y) => y.entry.recordId === x.recordId),
  );
  const ready =
    review &&
    !d?.invalidBilling &&
    !stale &&
    a.source?.trim() &&
    a.procurement &&
    selected.length &&
    selected.every((x) => x.entry.payable != null && x.entry.reason?.trim()) &&
    g.piles.every(
      (x) =>
        x.approval === "معتمد" &&
        x.inspection !== "مرفوض" &&
        x.code?.trim() &&
        x.location?.trim(),
    );
  function table(head: string[], body: string[][]) {
    return (
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", textAlign: "start" }}>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((r, i) => (
              <tr key={i}>
                {r.map((x, j) => (
                  <td key={j}>{x}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  const diameter = (x: Group) =>
    x.parts
      .filter((r) => ["shaft", "bore", "tube"].includes(r.role) && r.diameter)
      .map((r) => [r.diameter, r.end].filter(Boolean).join("→"))
      .join(" / ") ||
    x.info.section ||
    "—";
  return (
    <div className="cc" lang="ar" dir="rtl">
      <header>
        <a href="#/takeoff">{t("حساب الكميات", "Takeoff")}</a>
        <h2>الأسس العميقة والركائز</h2>
        <a href="#/boq">Master BOQ</a>
        <button onClick={() => open(start())}>مجموعة جديدة</button>
      </header>
      <section className="card">
        <h3>بيانات مشتركة · الأطوال بالمتر، الميل من الرأسي</h3>
        <p>
          حصر كميات وفق الوثائق المدخلة، دون اعتماد تصميم أو قدرة تحمل أو هبوط.
          بنود السند الدائم ضمن الأسس والمؤقتة ضمن الأعمال المؤقتة.
        </p>
        <div className="ccGrid">
          {F("code", "رمز المجموعة")}
          {F("location", "الموقع العام")}
          {fields(a, (v) => edit({ ...g, info: { ...a, ...v, type: "" } }))(
            "family",
            "الفئة",
            Object.keys(families),
          )}
          {F("type", "النوع", families[a.family!] ?? [])}
          {F("function", "الوظيفة", {
            bearing: "حاملة",
            support: "سند دائم",
            مؤقت: "سند أو أعمال مؤقتة",
          })}
          {F("transfer", "آلية العمل", [
            "احتكاك",
            "ارتكاز طرفي",
            "مشتركة",
            "شد ورفع",
          ])}
          {F("procurement", "أساس التوريد", {
            ready: "جاهزة كاملة",
            detail: "تنفيذ أو تصنيع تفصيلي",
          })}
          {F("section", "وصف المقطع والقطر")}
          {F("grade", "درجة الخرسانة")}
          {F("cover", "غطاء m")}
          {F("angle", "الميل ° (أدخل 0 للرأسي)")}
          {F("direction", "الاتجاه °")}
          {F("platform", "منصة العمل")}
          {F("head", "الرأس قبل القطع")}
          {F("cut", "القطع")}
          {F("toe", "القاعدة")}
          {F("design", "طول التصميم المحوري")}
          {F("drive", "طول الدق")}
          {F("swell", "انتفاخ النواتج % وفق السند")}
          {a.procurement !== "ready" && (
            <>
              {F("overArea", "مساحة الصب فوق القطع m²")}
              {F("percent", "توسع % من الجسم")}
              {F("enlarge", "أو توسع مقاس m³")}
              {F("deduct", "خصم موثق للجسم m³")}
            </>
          )}
          {F("spec", "المواصفة")}
          {F("source", "اللوحة والمرجع والإصدار والبند")}
          {F("notes", "الملاحظات")}
        </div>
      </section>
      <section className="card">
        <h3>سجل التنفيذ · {g.piles.length} ركيزة</h3>
        <div className="ccRow">
          <label>
            العدد المطلوب
            <input
              type="number"
              min="1"
              max="5000"
              value={amount}
              onChange={(e) => size(e.target.value)}
            />
          </label>
          <button
            onClick={() =>
              run(() => {
                const n = Number(amount);
                if (!Number.isInteger(n) || n < 1 || n > 5000)
                  throw Error("العدد 1–5000");
                if (
                  n < g.piles.length &&
                  (posted.some((x) => x.elementId === g.id) ||
                    !confirm("حذف آخر السجلات الزائدة عن العدد المطلوب؟"))
                )
                  throw Error("تعذر تقليل العدد");
                open({
                  ...g,
                  piles: Array.from(
                    { length: n },
                    (_, i) => g.piles[i] ?? instance(),
                  ),
                });
              })
            }
          >
            تطبيق العدد
          </button>
          <select
            aria-label="الركيزة"
            value={index}
            onChange={(e) => pick(+e.target.value)}
          >
            {g.piles.map((x, i) => (
              <option key={x.id} value={i}>
                {i + 1} · {x.code} · {x.location}
              </option>
            ))}
          </select>
        </div>
        <div className="ccGrid">
          {P("code", "الرمز")}
          {P("location", "المحاور والموقع")}
          {P("date", "التنفيذ YYYY-MM-DD")}
          {P("platform", "المنصة الفعلية")}
          {P("head", "الرأس الفعلي")}
          {P("cut", "القطع الفعلي")}
          {P("toe", "القاعدة الفعلية")}
          {P("pressure", "ضغط الحقن المسجل MPa")}
          {P("length", "الطول المنفذ")}
          {P("driven", "طول الدق الفعلي")}
          {P("trim", "طول القطع الفعلي")}
          {P("bore", "الحفر الفعلي m³")}
          {P("spoil", "النواتج المفككة m³")}
          {P("haul", "المنقول m³")}
          {P("disposal", "التخلص m³")}
          {P("cast", "الصب الفعلي m³")}
          {P("removed", "المزال m³")}
          {P("status", "التنفيذ", ["مخطط", "قيد التنفيذ", "منفذ", "متوقف"])}
          {P("inspection", "الفحص", ["بانتظار", "مقبول", "مرفوض", "إعادة فحص"])}
          {P("approval", "المراجعة", ["معلق", "معتمد", "مرفوض"])}
          {P("notes", "ملاحظات وتعارضات")}
        </div>
        <small>
          تعديل التفاصيل الهندسية يعيد الاعتماد للمراجعة. تسجل الأبعاد المشتركة
          للمجموعة. استخدم مجموعة مستقلة للركائز المختلفة. المجاميع الفعلية تبقى
          فارغة إذا نقص أي سجل.
        </small>
      </section>
      <section className="card">
        <h3>التفاصيل لكل ركيزة · القبعة مرة واحدة للمجموعة</h3>
        <p>
          أدخل أجزاء المقطع المتغيرة أو التوسعة كشرائح متتالية دون تداخل. أفرد
          سطراً لكل منطقة تباعد. خصم الرؤوس من القبعة حسب التداخل الفعلي الموثق
          فقط، دون تكراره كفتحة.
        </p>
        <div className="ccGrid">
          {F("capType", "نوع القبعة", [
            "مفردة",
            "ثنائية",
            "مجموعة",
            "مشتركة",
            "متصلة بالحصيرة والجسور",
            "متدرجة أو مائلة",
          ])}
        </div>
        {g.parts.map((r) => (
          <section key={r.id} className="card">
            <header>
              <h4>
                {roles[r.role]} · {r.mark}
              </h4>
              <button
                onClick={() =>
                  edit({ ...g, parts: g.parts.filter((x) => x !== r) })
                }
              >
                حذف السطر
              </button>
            </header>
            {part(r, (v) =>
              edit({
                ...g,
                parts: g.parts.map((x) =>
                  x === r
                    ? ({
                        ...(v.component !== undefined ? {} : x),
                        ...v,
                      } as Line)
                    : x,
                ),
              }),
            )}
          </section>
        ))}
        <div className="ccRow">
          {Object.entries(roles).map(([role, title]) => (
            <button
              key={role}
              disabled={
                a.procurement === "ready" &&
                ["shaft", "cage", "prestress"].includes(role)
              }
              onClick={() =>
                edit({
                  ...g,
                  parts: [
                    ...g.parts,
                    {
                      ...newLine(role),
                      mode: "geometry",
                      shape:
                        role === "cage"
                          ? "مستقيم"
                          : role === "cap"
                            ? "box"
                            : "round",
                    },
                  ],
                })
              }
            >
              + {title}
            </button>
          ))}
        </div>
      </section>
      <section className="card">
        <h3>الحصر ومراجعة الكيل</h3>
        {result.error && <p role="alert">{result.error}</p>}
        {d && (
          <>
            <p>
              طول المحور {fmt(d.design)} · الحفر {fmt(d.bore)} · البارز{" "}
              {fmt(d.protruding)} · المدفون {fmt(d.buried)} · زائد القطع{" "}
              {fmt(d.extra)} m
            </p>
            <p>
              للركيزة الواحدة m³ • الجسم {fmt(d.body)} · فوق القطع {fmt(d.over)}{" "}
              · التوسع {fmt(d.enlargement)} | إجمالي النواتج {fmt(d.spoil)}
            </p>
            <p>
              الحفر للمجموعة · تربة {fmt(d.soil)} m · صخر {fmt(d.rock)} m
            </p>
            {d.warnings.map((w, i) => (
              <p role="alert" key={i}>
                {w}
              </p>
            ))}
            {table(
              [
                "الركيزة",
                "الموقع",
                "الطول",
                "الصب",
                "فرق الصب عن الجسم",
                "المتبقي بعد الإزالة",
                "الفحص",
                "المراجعة",
              ],
              d.records.map((x) => [
                x.p.code ?? "—",
                x.p.location ?? "—",
                fmt(x.length),
                fmt(x.cast),
                fmt(x.cast && d.body ? x.cast.minus(d.body) : null),
                fmt(x.removed && x.cast ? x.cast.minus(x.removed) : null),
                x.p.inspection ?? "—",
                x.p.approval ?? "—",
              ]),
            )}
            {d.bbs.length > 0 && (
              <>
                <h4>جدول القص BBS</h4>
                {table(
                  [
                    "الموضع",
                    "الرمز",
                    "الشكل",
                    "Ø mm",
                    "الدرجة",
                    "العدد",
                    "القطعة m",
                    "الطول m",
                    "kg/m",
                    "kg",
                  ],
                  d.bbs.map((b) => [
                    b.tag,
                    b.r.mark,
                    b.r.shape,
                    fmt(b.d),
                    b.r.grade!,
                    fmt(b.pieces),
                    fmt(b.length),
                    fmt(b.total),
                    fmt(b.kg),
                    fmt(b.kg.mul(b.total)),
                  ]),
                )}
                {table(
                  ["القطر والنوع والدرجة والشكل", "الصافي t", "التوريد t"],
                  groupBy(d.bbs, (b) =>
                    [b.d, b.r.kind, b.r.grade, b.r.shape, b.r.spec].join(" · "),
                  ).map(([key, list]) => [
                    key,
                    fmt(sum(list.map((b) => b.kg.mul(b.total))).div(1000)),
                    fmt(sum(list.map((b) => b.supply))),
                  ]),
                )}
              </>
            )}
            {table(
              ["البند", "الوحدة", "الصافي", "الفعلي", "التوريد", "الدفع"],
              d.rows.map((x) => [
                x.name,
                x.unit,
                fmt(x.net),
                fmt(x.actual),
                fmt(x.supply),
                x.entry.payable ?? "—",
              ]),
            )}
            <p>
              اختر الفقرات المستقلة فقط. سجّل الدفع للمجموعة وسنده. لا تكرر
              البنود المشمولة بالسعر أو الكميات المفصلة ضمن تجهيز جاهز.
            </p>
            {d.rows.map((x) => {
              const bill = g.billing[x.id] ?? {},
                patch = (v: Data) =>
                  edit({
                    ...g,
                    billing: { ...g.billing, [x.id]: { ...bill, ...v } },
                  }),
                B = fields(bill, patch);
              return (
                <details key={x.id}>
                  <summary>
                    {bill.choose === "yes" ? "✓ " : ""}
                    {x.name} · {fmt(x.net)} {x.unit}
                  </summary>
                  <p dir="auto">{x.formula}</p>
                  <div className="ccGrid">
                    <label>
                      <input
                        type="checkbox"
                        checked={bill.choose === "yes"}
                        onChange={(e) =>
                          patch({ choose: e.target.checked ? "yes" : "no" })
                        }
                      />
                      فقرة مستقلة
                    </label>
                    {!["cap", "cage"].includes(
                      g.parts.find((r) => r.id === x.id)?.role ?? "",
                    ) && B("waste", "هدر موثق %")}
                    {B("pay", "الدفع للمجموعة")}
                    {B("reason", "السند ونطاق الشمول")}
                  </div>
                </details>
              );
            })}
            {stale && (
              <p role="alert">
                هناك سطور مرحّلة لم تعد محددة. راجعها في BOQ قبل التحديث.
              </p>
            )}
            <label>
              <input
                type="checkbox"
                checked={review}
                onChange={(e) => approve(e.target.checked)}
              />
              راجعت السجلات والتعارضات والخصومات وعدم الازدواج وفق الوثائق،
              واعتمدت المدخلات للحصر فقط.
            </label>
            <p>
              يتطلب الترحيل اكتمال رموز الركائز ومواقعها واعتمادها، ومصدر
              البيانات وأساس التوريد وسند الدفع.
            </p>
          </>
        )}
        <div className="ccRow">
          <button onClick={() => run(save)}>حفظ السجل</button>
          <button
            disabled={!ready}
            data-variant="primary"
            onClick={() =>
              run(() => {
                save();
                boq.addBOQItem(
                  selected.map((x) => ({
                    ...x.entry,
                    inputs: JSON.stringify({
                      foundationId: g.id,
                      info: g.info,
                      register: g.piles,
                      parts: g.parts,
                      bill: g.billing[x.id],
                    }),
                  })),
                );
                tell("تم تحديث BOQ");
              })
            }
          >
            {posted.some((x) => x.elementId === g.id) ? "تحديث" : "ترحيل"}{" "}
            الكميات
          </button>
          <a href="#/boq">Master BOQ</a>
        </div>
        <strong role="status">{msg}</strong>
      </section>
      <section className="card">
        <header>
          <h3>سجل المشروع المحفوظ</h3>
          <select
            aria-label="تجميع"
            value={by}
            onChange={(e) => group(e.target.value)}
          >
            {Object.entries({
              type: "النوع",
              diameter: "القطر",
              design: "الطول",
              location: "الموقع",
              spec: "المواصفة",
            }).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </header>
        {!saved && <p>تعذرت استعادة السجل. الحفظ محظور لحماية البيانات.</p>}
        {groupBy(saved ?? [], (x) =>
          by === "diameter" ? diameter(x) : x.info[by] || "—",
        ).map(([key, list]) => (
          <details key={key}>
            <summary>
              {key} · {list.reduce((v, x) => v + x.piles.length, 0)} ركيزة
            </summary>
            {list.map((x) => (
              <div className="ccRow" key={x.id}>
                <span>
                  {x.info.code} · {x.info.type} · {x.piles.length}
                </span>
                <button onClick={() => open(x)}>فتح</button>
                <button
                  disabled={posted.some((v) => v.elementId === x.id)}
                  onClick={() =>
                    run(() => {
                      if (confirm("حذف هذه المجموعة من السجل؟")) {
                        persist(saved!.filter((s) => s.id !== x.id));
                        if (x.id === g.id) open(start());
                      }
                    })
                  }
                >
                  حذف
                </button>
              </div>
            ))}
          </details>
        ))}
      </section>
    </div>
  );
}
