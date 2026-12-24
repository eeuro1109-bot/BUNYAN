import { useMemo, useState, useSyncExternalStore } from "react";
import { units } from "@bunyan/units";
import { D } from "@bunyan/clearing";
import { boq, assertWorkScopes } from "../boq/store.ts";
import { library, allCategories } from "../library/catalog.ts";
import { register } from "../piles/engine.ts";
import { schema } from "./engine.ts";
import { fields } from "./Foundations.tsx";
import { families } from "./ancillaryCatalog.ts";
import {
  blank,
  record,
  measure,
  labels,
  methods,
  works,
  unitsList,
  countKinds,
  stages,
  type Work,
} from "./ancillary.ts";

const options = Object.fromEntries(unitsList.map((u) => [u, units[u].name.ar]));
const show = (v?: { toString(): string } | null) =>
  v == null ? "—" : new D(v.toString()).toDecimalPlaces(7).toFixed();
const err = (e: unknown) => (e instanceof Error ? e.message : "تعذر الحفظ");
function load<T>(key: string, parse: (data: unknown) => T) {
  try {
    return parse(JSON.parse(localStorage.getItem(key) ?? "[]"));
  } catch {
    return null;
  }
}
export default function Ancillary() {
  const scope = JSON.stringify([boq.storageScope, boq.projectId, boq.user]);
  return <Editor key={scope} scope={scope} />;
}
function Editor({ scope }: { scope: string }) {
  useSyncExternalStore(boq.subscribe, boq.revision);
  const key = "bunyan.ancillary.v1:" + scope;
  const [saved, setSaved] = useState(() =>
    load(key, (x) => record.array().parse(x)),
  );
  const [groups] = useState(() =>
    load("bunyan.piles.v1:" + scope, (x) => register.array().parse(x)),
  );
  const [footings] = useState(() =>
    load("bunyan.shallow.v1:" + encodeURIComponent(scope), (x) =>
      schema.array().parse(x),
    ),
  );
  const [w, set] = useState(blank),
    [msg, tell] = useState(""),
    [review, approve] = useState(false),
    [query, search] = useState("");
  const a = w.data,
    def = works.find((x) => x.id === a.item);
  const rows = boq.getBOQItems();
  const linked = rows.find((r) => r.id === a.link);
  const existing = rows.find(
    (r) => r.calculatorId === "ancillary" && r.recordId === w.id,
  );
  const group = groups?.find((g) => g.id === a.zone);
  const tracked = group?.piles ?? [];
  const categories = allCategories();
  const result = useMemo(() => {
    try {
      return { q: measure(w) };
    } catch (e) {
      return { error: err(e) };
    }
  }, [w]);
  const q = result.q;
  function edit(next: Work) {
    set(next);
    approve(false);
    tell("");
  }
  function patch(p: Record<string, string>) {
    const source = rows.find((r) => r.id === p.link);
    if (
      source &&
      a.method === "direct" &&
      !a.qty &&
      unitsList.some((u) => u === source.unit)
    ) {
      p = {
        ...p,
        qty: source.net,
        unit: source.unit,
        zone: a.zone || source.elementId || source.id,
        source: a.source || source.ar,
      };
    }
    const data = { ...a, ...p };
    if ("method" in p || "unit" in p)
      for (const k of [
        "pay",
        "actual",
        "deduct",
        "lap",
        "seams",
        "reason",
        "consumed",
        "waste",
        "kind",
      ])
        delete data[k];
    if ("stage" in p && p.stage !== "فحص" && !def?.testing) {
      for (const k of [
        "load",
        "sample",
        "depth",
        "date",
        "result",
        "lab",
        "state",
      ])
        delete data[k];
    }
    if ("item" in p || "family" in p) {
      const d = works.find((i) => i.id === p.item);
      edit({
        ...blank(),
        id: w.id,
        data: {
          zone: a.zone ?? "",
          location: a.location ?? "",
          family: a.family ?? "",
          ...p,
          method: "direct",
          category: d?.category ?? "",
          unit: d?.unit ?? "",
        },
      });
      return;
    }
    edit({
      ...w,
      data,
      piles: "zone" in p ? [] : w.piles,
      components: "stage" in p ? [] : w.components,
    });
  }
  const f = fields(a, patch);
  const method = methods[a.method ?? ""],
    unit = method?.[1] ?? a.unit;
  const testing =
    def?.testing ||
    a.stage === "فحص" ||
    (a.family && families[a.family]?.division === "20");
  const bills = useMemo(
    () =>
      saved?.map((work) => {
        try {
          return { work, q: measure(work) };
        } catch {
          return { work, q: null };
        }
      }) ?? [],
    [saved],
  );
  const totals = new Map<
    string,
    { net: InstanceType<typeof D>; supply: InstanceType<typeof D> }
  >();
  const testingTotals = new Map<string, InstanceType<typeof D>>();
  for (const row of bills) {
    if (!row.q || row.work.data.link) continue;
    const d = row.work.data;
    if (families[d.family ?? ""]?.division === "20" || d.stage === "فحص") {
      const k = [
        row.q.name,
        row.q.unit === "each" ? d.kind || "عدد" : row.q.unit,
      ].join(" · ");
      testingTotals.set(k, (testingTotals.get(k) ?? new D(0)).add(row.q.net));
    }
    for (const m of row.q.materials) {
      const k = [m.name, m.grade, m.variant, m.specification, m.unit]
        .map((x) => x || "—")
        .join(" · ");
      const old = totals.get(k) ?? { net: new D(0), supply: new D(0) };
      totals.set(k, {
        net: old.net.add(m.netQuantity),
        supply: old.supply.add(m.supplyQuantity!),
      });
    }
  }
  function persist(next: Work[]) {
    const current = load(key, (x) => record.array().parse(x));
    if (!saved || !current || JSON.stringify(saved) !== JSON.stringify(current))
      throw Error("تغير السجل أو تعذرت قراءته. أعد تحميل الصفحة");
    localStorage.setItem(key, JSON.stringify(next));
    setSaved(next);
  }
  function save(post = false) {
    try {
      if (!saved || !q) throw Error(result.error || "السجل غير متاح");
      if (!a.zone?.trim() || !a.stage || !q.scope.length || !a.source?.trim())
        throw Error("أدخل معرف النطاق ومرحلة التعاقد ومصدر القياس");
      if (
        existing &&
        (q.entry.unit !== existing.unit ||
          q.entry.categoryId !== existing.categoryId ||
          q.entry.libraryItemId !== existing.libraryItemId)
      )
        throw Error(
          "تغيّر البند أو وحدة السعر. افصل الفقرة القديمة في BOQ قبل تغيير هويتها",
        );
      if (a.link && (!linked || existing))
        throw Error("راجع الربط مع BOQ قبل الحفظ");
      if (w.piles.some((id) => !tracked.some((p) => p.id === id)))
        throw Error("راجع معرفات الركائز");
      if (w.components.includes(a.item ?? ""))
        throw Error("لا تضف الفقرة إلى مكوناتها");
      if (!a.link && !q.entry.workClaims?.length)
        throw Error("راجع نطاق السعر");
      if (a.pay && !a.reason?.trim()) throw Error("أدخل سند كمية الدفع");
      if (!a.link)
        assertWorkScopes([
          ...rows.filter(
            (r) =>
              r.id !== existing?.id &&
              !(
                r.calculatorId === "ancillary" &&
                saved.some((b) => b.id === r.recordId)
              ),
          ),
          ...bills.flatMap((b) =>
            b.work.id === w.id || b.work.data.link || !b.q ? [] : [b.q.entry],
          ),
          q.entry,
        ]);
      if (post && (!review || !q.pay || !a.reason?.trim() || a.link))
        throw Error("حدد كمية الدفع وسندها ثم راجع النطاق");
      persist([...saved.filter((r) => r.id !== w.id), w]);
      if (post) {
        boq.addBOQItem(q.entry);
        approve(false);
      }
      tell(
        post
          ? "تم ترحيل الفقرة أو تحديثها دون تكرار"
          : existing
            ? "حُفظ محلياً. أعد الترحيل لتحديث BOQ"
            : "حُفظ في سجل المشروع",
      );
    } catch (e) {
      tell(err(e));
    }
  }
  const available = works.filter((i) => i.family === a.family);
  return (
    <div className="cc" dir="rtl" lang="ar">
      <header>
        <a href="#/takeoff">حساب الكميات</a>
        <h2>أعمال الأسس التكميلية والفحوصات</h2>
        <a href="#/takeoff/foundations">الأسس السطحية</a>
        <a href="#/takeoff/piles">سجل الركائز</a>
        <a href="#/boq">Master BOQ</a>
        <button onClick={() => edit(blank())}>فقرة جديدة</button>
      </header>
      {(!saved || !groups || !footings) && (
        <p role="alert">
          تعذر فتح أحد السجلات. لن يُستبدل السجل المتعذر قراءته.
        </p>
      )}
      <section className="card">
        <h3>١ · نطاق العمل</h3>
        <div className="ccGrid">
          {f("family", "المجموعة", Object.keys(families))}
          {f("item", "الفقرة", {
            ...Object.fromEntries(
              available.map((i) => [i.id, i.ar + " · " + i.en]),
            ),
            custom: "فقرة مخصصة",
          })}
          {a.item === "custom" && f("name", "وصف الفقرة")}
          {f(
            "category",
            "باب القياس وفق العقد",
            Object.fromEntries(
              categories.map((c) => [c.id, c.code + " · " + c.name.ar]),
            ),
          )}
          <label>
            ربط بسجل الأسس أو الركائز
            <select
              value={a.zone || ""}
              onChange={(e) => patch({ zone: e.target.value })}
            >
              <option value="">نطاق يدوي</option>
              {[...(footings ?? []), ...(groups ?? [])].map((g) => (
                <option value={g.id} key={g.id}>
                  {g.info.code} · {g.info.location} · {g.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          {f("zone", "معرّف نطاق القياس المشترك")}
          <small>
            استخدم نفس المعرّف للعمل نفسه عبر الحاسبات. حدّد الفروع المستقلة
            بمعرفات منفصلة.
          </small>
          <label>
            استخدام معرّف عنصر محسوب سابقاً
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) patch({ zone: e.target.value });
              }}
            >
              <option value="">—</option>
              {rows
                .filter((r) => r.elementId)
                .map((r) => (
                  <option key={r.id} value={r.elementId}>
                    {r.ar}
                  </option>
                ))}
            </select>
          </label>
          {f("location", "الموقع / المرحلة / المحاور")}
          {f("stage", "نطاق السعر", [...stages, "مركب"])}
          {f("execution", "طريقة التنفيذ")}
          {f("material", "المادة")}
          {f("spec", "المواصفة")}
          {f("includes", "الأعمال المشمولة")}
          {f("excludes", "الأعمال المستثناة")}
          {f(
            "link",
            "ربط بفقرة محسوبة سابقاً دون إعادة ترحيل",
            Object.fromEntries(
              rows
                .filter((r) => r.calculatorId !== "ancillary")
                .map((r) => [r.id, r.ar + " · " + r.net + " " + r.unit]),
            ),
          )}
        </div>
        {linked && (
          <p>
            مرجع فقط · {linked.ar} · صافي {linked.net} {linked.unit} · مستحق{" "}
            {linked.payment}
          </p>
        )}
        {def?.route ? (
          <a href={"#/takeoff/" + def.route}>
            فتح الحاسبة المرتبطة بالعمل ← احفظ السجل قبل الانتقال
          </a>
        ) : (
          <p>
            حصر قياسي أو مباشر. التصميم المتخصص للنزح والسند والتحسين والأحمال
            وتقييم الفحوصات خارج نطاق الحاسبة.
          </p>
        )}
        {group && (
          <details>
            <summary>تحديد الركائز المشمولة ({w.piles.length})</summary>
            <button
              onClick={() => edit({ ...w, piles: tracked.map((p) => p.id) })}
            >
              تحديد الكل
            </button>
            <button onClick={() => edit({ ...w, piles: [] })}>
              إلغاء التحديد
            </button>
            <div className="ccGrid">
              {tracked.map((p, i) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    checked={w.piles.includes(p.id)}
                    onChange={(e) =>
                      edit({
                        ...w,
                        piles: e.target.checked
                          ? [...w.piles, p.id]
                          : w.piles.filter((id) => id !== p.id),
                      })
                    }
                  />
                  {i + 1} · {p.code} · {p.location}
                </label>
              ))}
            </div>
          </details>
        )}
        {a.stage === "مركب" && (
          <>
            <p>حدد المراحل والمكونات المحتسبة ضمن السعر في نفس النطاق.</p>
            <div className="ccRow">
              {stages.map((s) => (
                <label key={s}>
                  <input
                    type="checkbox"
                    checked={a[s] === "yes"}
                    onChange={(e) =>
                      patch({ [s]: e.target.checked ? "yes" : "no" })
                    }
                  />
                  {s}
                </label>
              ))}
            </div>
            <label>
              إضافة مكوّن مشمول
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value)
                    edit({
                      ...w,
                      components: [...w.components, e.target.value],
                    });
                }}
              >
                <option value="">—</option>
                {categories.map((c) => (
                  <optgroup key={c.id} label={c.name.ar}>
                    {library
                      .items(c.id)
                      .filter(
                        (i) => i.id !== a.item && !w.components.includes(i.id),
                      )
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name.ar}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            {w.components.map((id) => (
              <button
                key={id}
                onClick={() =>
                  edit({
                    ...w,
                    components: w.components.filter((i) => i !== id),
                  })
                }
              >
                {library.getItem(id)?.name.ar} ×
              </button>
            ))}
          </>
        )}
      </section>
      <section className="card">
        <h3>٢ · القياس والكميات</h3>
        <div className="ccGrid">
          {f(
            "method",
            "طريقة الحصر",
            Object.fromEntries(
              Object.entries(methods).map(([id, [label]]) => [id, label]),
            ),
          )}
          {a.method === "direct" ? (
            f("unit", "الوحدة", options)
          ) : (
            <span>الوحدة · {unit}</span>
          )}
          {unit === "each" && f("kind", "توصيف العدد", countKinds)}
          {method?.[2].map((k) => f(k, labels[k] ?? k))}
          {f("deduct", "الفتحات والتقاطعات غير المكررة · " + (unit || ""))}
          {unit === "m2" && (
            <>
              {f("seams", "إجمالي خطوط التراكب م")}
              {f("lap", "عرض التراكب م")}
            </>
          )}
          {f("waste", "هدر التوريد الموثق %")}
          {f("actual", "المنفذ المقاس")}
          {f("consumed", "المستهلك المسجل بوحدة العمل")}
          {f("pay", "المستحق وفق العقد")}
          {f("reason", "سند الدفع وحدود القياس")}
        </div>
        {testing && (
          <>
            <h3>سجل الفحص · قيود مستقلة لكل دفعة أو نتيجة</h3>
            <div className="ccGrid">
              {f("sample", "رقم العينة / مجموعة الفحص")}
              {f("depth", "عمق أو مجال الفحص ووحدته")}
              {f("load", "حمل الاختبار المدخل kN")}
              {f("result", "النتيجة ووحدتها")}
              {f("lab", "مصدر النتيجة ورقم التقرير")}
              <label>
                تاريخ الفحص
                <input
                  type="date"
                  value={a.date || ""}
                  onChange={(e) => patch({ date: e.target.value })}
                />
              </label>
              {f("state", "الحالة المسجلة من المصدر", [
                "مخطط",
                "قيد التنفيذ",
                "بانتظار المراجعة",
                "مقبول حسب التقرير",
                "مرفوض حسب التقرير",
                "إعادة الفحص",
              ])}
            </div>
          </>
        )}
        <details>
          <summary>مواد الحصر والاستهلاك ({w.materials.length})</summary>
          {w.materials.map((m, i) => {
            const field = fields(m, (p) =>
              edit({
                ...w,
                materials: w.materials.map((v, j) =>
                  i === j
                    ? {
                        ...v,
                        ...p,
                        ...(p.basis === "supply" ? { waste: "" } : {}),
                      }
                    : v,
                ),
              }),
            );
            return (
              <div className="ccGrid" key={i}>
                {field("name", "المادة")}
                {field("grade", "الدرجة")}
                {field("diameter", "القطر ملم")}
                {field("spec", "المواصفة")}
                {field("unit", "وحدة المادة", options)}
                {field("basis", "أساس الكمية", {
                  total: "إجمالي صافٍ",
                  rate: "لكل وحدة صافية",
                  supply: "لكل وحدة تجهيز شاملة الهدر",
                })}
                {field("quantity", "الكمية أو الاستهلاك للوحدة")}
                {m.basis !== "supply" && field("waste", "هدر المادة %")}
                {field("used", "المستهلك فعلياً")}
                {field("source", "مصدر المعدل")}
                <button
                  onClick={() =>
                    edit({
                      ...w,
                      materials: w.materials.filter((_, j) => j !== i),
                    })
                  }
                >
                  حذف المادة
                </button>
              </div>
            );
          })}
          <button
            onClick={() =>
              edit({ ...w, materials: [...w.materials, { basis: "total" }] })
            }
          >
            إضافة مادة
          </button>
        </details>
        <div className="ccGrid">
          {f("source", "مصدر القياس")}
          {f("ref", "اسم المرجع")}
          {f("version", "الإصدار")}
          {f("clause", "رقم الفقرة")}
          {f("note", "الملاحظات")}
        </div>
        <p>
          قاعدة القياس تحتاج مراجعة واعتماد المهندس. لا يمثل السجل شهادة قبول أو
          تصميماً جيوتكنيكياً.
        </p>
      </section>
      <section className="card">
        <h3>٣ · حصر الفقرة</h3>
        {q ? (
          <>
            <p>{q.entry.ar}</p>
            <p>{q.formula}</p>
            <div className="ccGrid">
              {Object.entries({
                نظري: q.gross,
                صافٍ: q.net,
                تجهيز: q.supply,
                منفذ: q.actual,
                مستهلك: q.consumed,
                دفع: q.pay,
              }).map(([k, x]) => (
                <strong key={k}>
                  {k} · {show(x)} {q.unit}
                </strong>
              ))}
            </div>
            {q.materials.map((m, i) => (
              <p key={i}>
                {m.name} · صافي {show(m.netQuantity)} · تجهيز{" "}
                {show(m.supplyQuantity)} · استهلاك {w.materials[i]?.used || "—"}{" "}
                {m.unit}
              </p>
            ))}
          </>
        ) : (
          <p>{result.error}</p>
        )}
        <label>
          <input
            type="checkbox"
            checked={review}
            onChange={(e) => approve(e.target.checked)}
          />
          راجعت قاعدة القياس وكميات الدفع وشمول المكونات وعدم تكرار العمل مع
          الحاسبات الأخرى.
        </label>
        <div className="ccRow">
          <button disabled={!q || !saved} onClick={() => save()}>
            حفظ محلي
          </button>
          <button
            data-variant="primary"
            disabled={!saved || !q?.pay || !review || !!a.link}
            onClick={() => save(true)}
          >
            {existing ? "تحديث" : "ترحيل إلى"} BOQ
          </button>
        </div>
        <p role="status">{msg}</p>
      </section>
      <section className="card">
        <h3>سجل الأعمال والفحوصات · {bills.length}</h3>
        <input
          placeholder="بحث بالعمل أو الموقع أو العينة"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {bills
          .filter((b) =>
            [b.q?.name, ...Object.values(b.work.data)]
              .join(" ")
              .includes(query),
          )
          .map((b) => (
            <div key={b.work.id} className="ccRow">
              <span>
                {b.q?.name || "يحتاج مراجعة"} · {b.work.data.location} ·{" "}
                {b.work.data.sample} · {b.work.data.date} · {b.work.data.result}{" "}
                {b.work.data.state} · {show(b.q?.net)} {b.q?.unit}{" "}
                {b.work.data.link
                  ? rows.some((r) => r.id === b.work.data.link)
                    ? "مرجع فقط"
                    : "مرجع محذوف"
                  : ""}
                {b.work.data.method === "programme" && (
                  <>
                    {" "}
                    · تجريبية {b.work.data.trial} · عاملة {b.work.data.working}{" "}
                    · تكرار {b.work.data.repeat}
                  </>
                )}
              </span>
              <button onClick={() => edit(b.work)}>تعديل</button>
              <button
                onClick={() => {
                  if (
                    confirm("حذف السجل المحلي فقط؟ تبقى الفقرة المرحلة في BOQ.")
                  )
                    try {
                      persist(saved!.filter((x) => x.id !== b.work.id));
                      if (b.work.id === w.id) edit(blank());
                    } catch (e) {
                      tell(err(e));
                    }
                }}
              >
                حذف
              </button>
            </div>
          ))}
        <h3>حصر الفحوصات والتجهيزات حسب النوع والوحدة</h3>
        {[...testingTotals].map(([k, v]) => (
          <p key={k}>
            {k} · {show(v)}
          </p>
        ))}
        <h3>مواد السجل · صافي / تجهيز</h3>
        {[...totals].map(([k, v]) => (
          <p key={k}>
            {k} · {show(v.net)} / {show(v.supply)}
          </p>
        ))}
      </section>
    </div>
  );
}
