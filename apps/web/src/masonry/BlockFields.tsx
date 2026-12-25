import type { ReactNode } from "react";
import type { Wall, Cells } from "./brickwork.ts";
import { product, steelTypes, fillTypes, type blockTakeoff } from "./block.ts";
import { fmt } from "./takeoff.ts";
import { metric, positive } from "./brickwork.ts";
type Field = (
  k: string,
  title: string,
  options?: readonly string[] | Record<string, string>,
) => ReactNode;
type Props = {
  w: Wall;
  f: Field;
  table: (
    name: "bars" | "fills" | "insulation",
    button: string,
    init: () => Cells,
    render: (field: Field, r: Cells, i: number) => ReactNode,
  ) => ReactNode;
};

function Sketch({ a }: { a: Cells }) {
  try {
    const { b, l, h, cells, shell, web } = product(a);
    const L = metric(a.unit),
      scale = 280 / l.toNumber();
    const count = cells?.toNumber() ?? 0;
    const marks = (v?: string) =>
      new Set(
        (v ?? "")
          .split(/[,،\s]+/)
          .filter(Boolean)
          .map((x) => positive(x).toNumber()),
      );
    const filled = marks(a.shaded),
      reinforced = marks(a.reinforced);
    const height = Math.min(118, b.toNumber() * scale);
    const edge = web ? web.toNumber() * scale : 0;
    const y = shell ? height * shell.div(b).toNumber() : 0;
    const width = a.cellMode === "size" ? L(a.cx).toNumber() * scale : 0;
    const depth =
      a.cellMode === "size" ? height * L(a.cy).div(b).toNumber() : 0;
    const left = (280 - count * width - (count - 1) * edge) / 2;
    const joint = L(a.head, true).toNumber() * scale;
    return (
      <div className="bwDraw">
        <svg
          viewBox="0 0 350 205"
          role="img"
          aria-label="مسقط الخلايا ومواقع الملء والتسليح"
        >
          <text x="175" y="17" textAnchor="middle">
            {fmt(l)} × {fmt(b)} × {fmt(h)} m
          </text>
          <g transform="translate(24 30)">
            <rect
              width="280"
              height={height}
              fill="#8a9aa7"
              stroke="currentColor"
            />
            {count <= 80 &&
              !!width &&
              (count === 1 || web) &&
              Array.from({ length: count }, (_, i) => {
                const x = left + i * (width + edge);
                return (
                  <g key={i}>
                    <rect
                      x={x}
                      y={(height - depth) / 2}
                      width={width}
                      height={depth}
                      fill={filled.has(i + 1) ? "#e1ad51" : "#f5f5ee"}
                      stroke="#495663"
                    />
                    {reinforced.has(i + 1) && (
                      <circle
                        cx={x + width / 2}
                        cy={height / 2}
                        r={Math.min(5, width / 3)}
                        fill="#ab3434"
                      />
                    )}
                  </g>
                );
              })}
            {y > 0 && (
              <path
                d={`M0 ${y}H280 M0 ${height - y}H280`}
                stroke="currentColor"
                strokeDasharray="3 4"
              />
            )}
            <rect
              x={280}
              width={Math.min(20, joint)}
              height={height}
              fill="#20a794"
            />
            <rect
              y={height}
              width="280"
              height={Math.min(13, L(a.bed, true).toNumber() * scale)}
              fill="#20a794"
            />
          </g>
          <text x="175" y="193" textAnchor="middle">
            ذهبي ملء · أحمر تسليح · أخضر فواصل
          </text>
        </svg>
      </div>
    );
  } catch {
    return null;
  }
}
export function BlockProduct({ w, f }: { w: Wall; f: Field }) {
  const a = w.a;
  return (
    <section className="card">
      <h3>بيانات المنتج ونظام الجدار</h3>
      <div className="ccGrid">
        {f("system", "النظام أو طراز المنتج")}
        {f("productSource", "مصدر بيانات المنتج والإصدار")}
        {a.application === "ساند" && f("design", "مرجع التصميم المعتمد")}
        {f("production", "تجهيز الوحدات", {
          buy: "وحدات جاهزة",
          make: "تصنيع مستقل للوحدات العادية",
        })}
        {f("module", "المقاس المرجعي", {
          actual: "الأبعاد الفعلية",
          nominal: "مطابقة الاسمية مع الفعلية والفاصل",
        })}
        {a.module === "nominal" && (
          <>
            {f("nl", "طول اسمي")}
            {f("nb", "عرض اسمي")}
            {f("nh", "ارتفاع اسمي")}
          </>
        )}
        {f("shell", "سمك القشرة الخارجية")}
        {f("web", "سمك الحاجز الداخلي")}
        {f("cells", "عدد الخلايا · صفر للمصمت")}
        {f("cellMode", "بيانات الخلية المتكررة", {
          size: "أبعاد صافية",
          volume: "حجم صافٍ للخلية",
        })}
        {a.cellMode === "size" && (
          <>
            {f("cx", "طول الخلية")}
            {f("cy", "عرض الخلية")}
            {f("cz", "ارتفاع الخلية")}
            {f("shaded", "أرقام الخلايا المملوءة للرسم")}
            {f("reinforced", "أرقام الخلايا المسلحة للرسم")}
          </>
        )}
        {a.cellMode === "volume" && f("cellVolume", "حجم الخلية م³")}
        {a.density &&
          !a.mass &&
          f("densityBasis", "أساس الكثافة", {
            bulk: "ظاهرية للمنتج كاملاً",
            solid: "كثافة المادة الصافية",
          })}
        {f("cutHours", "ساعات القص")}
        {f("liftHours", "ساعات الرفع")}
      </div>
      <p>
        تُحسب الكميات بالأبعاد الفعلية مع الفواصل مرة واحدة. الرسم توضيحي لصف
        خلايا متساوية عند توفر أبعادها والحواجز. أدخل أرقامها من اليسار مفصولة
        بفواصل، وحصر الملء في الجدول أدناه.
      </p>
      <Sketch a={a} />
      <details>
        <summary>خصائص الأداء المسجلة من الوثيقة فقط</summary>
        <div className="ccGrid">
          {f("u", "U · W/m²K")}
          {f("r", "R · m²K/W")}
          {f("fire", "تصنيف الحريق")}
          {f("sound", "تصنيف الصوت")}
        </div>
        <p>بيانات المنتج ليست شهادة أداء للنظام.</p>
      </details>
    </section>
  );
}
export function JointFields({ a, f }: { a: Cells; f: Field }) {
  if (a.mortarMode === "adhesive")
    return (
      <>
        {f("glueArea", "مساحة اللصق م² أو صافي الوجه")}
        {f("glueRate", "معدل موثق كغم/م²")}
      </>
    );
  if (!["contact", "contactGlue"].includes(a.mortarMode ?? "")) return null;
  return (
    <>
      {a.mortarMode === "contactGlue" &&
        f("glueDensity", "كثافة اللاصق كغم/م³")}
      {f("bedding", "التلامس الأفقي", {
        bed: "فرش كامل بعرض فعلي",
        shell: "قشرتان",
        web: "القشرتان والحواجز",
        actual: "مساحة تلامس صافية",
      })}
      {a.bedding === "actual"
        ? f("bedArea", "مساحة التلامس م²")
        : f("bedRun", "مجموع أطوال الفرش")}
      {a.bedding === "bed" && f("bedWidth", "العرض الفعلي المفرُوش")}
      {a.bedding === "web" && f("webCount", "إجمالي الحواجز المفروشة")}
      {f("vertical", "الفواصل الرأسية", {
        full: "كاملة",
        partial: "جزئية",
        dry: "بلا مونة",
      })}
      {a.vertical === "dry" ? (
        f("dryDetail", "تفصيل الفاصل المفتوح")
      ) : (
        <>
          {f("verticalRun", "إجمالي أطوال اللحامات دون التقاطعات")}
          {f("verticalWidth", "عرض التلامس الرأسي الفعلي")}
        </>
      )}
    </>
  );
}
export function BlockTables({ table, w }: Props) {
  const tableCellHeight = w.a.cellMode === "volume";
  return (
    <>
      <section className="card">
        <h3>ملء الخلايا وخرسانة القلب</h3>
        <p>
          أدخل الإجماليات لجميع النسخ. حدّد كل منطقة مرة واحدة بأبعادها الصافية
          بعد استبعاد التقاطعات. لا يُستنتج الملء من نوع البلوك.
        </p>
        {table(
          "fills",
          "منطقة ملء",
          () => ({ mode: "count", section: "dims" }),
          (f, r) => (
            <>
              {f("mark", "رمز المنطقة")}
              {f("type", "الموضع", fillTypes)}
              {f(
                "material",
                r.type === "قلب ICF" ? "خرسانة القلب" : "نوع الجراوت",
              )}
              {f("grade", "الدرجة")}
              {f("spec", "المواصفة")}
              {f("mode", "تحديد الملء", {
                count: "عدد مملوء فعلي",
                full: "كل خلايا المنطقة",
                percent: "نسبة من المتاح",
              })}
              {f(
                "number",
                r.mode === "count"
                  ? "عدد المقاطع المملوءة"
                  : "إجمالي المقاطع المتاحة",
              )}
              {r.mode === "percent" && f("percent", "نسبة الملء %")}
              {f("section", "مساحة المقطع", {
                product: "من خلية المنتج المنتظمة",
                dims: "بعدان صافيان",
                area: "مساحة مباشرة",
              })}
              {r.section === "product" ? (
                tableCellHeight && f("cellHeight", "ارتفاع الخلية لحساب مقطعها")
              ) : r.section === "area" ? (
                f("area", "مساحة واحدة م²")
              ) : (
                <>
                  {f("x", "الطول الصافي")}
                  {f("y", "العرض الصافي")}
                </>
              )}
              {f("length", "ارتفاع أو امتداد الملء")}
              {f("waste", "هدر التجهيز %")}
              {f("actual", "المنفذ م³")}
              {f("source", "سند القياس")}
            </>
          ),
        )}
      </section>
      <section className="card">
        <h3>تسليح البلوك · BBS</h3>
        <p>
          الطول على محور القضيب. أدخل الزيادات غير المشمولة فيه فقط. للشبكات
          أدخل وزن المتر الموثق للمقطع الكامل. سجّل الوصلات والمباعدات والروابط
          بالعدد في جدول الملحقات.
        </p>
        {table(
          "bars",
          "قضيب أو شريط تسليح",
          () => ({ distribution: "count" }),
          (f, r) => (
            <>
              {f("mark", "رمز القص")}
              {f("type", "النوع", steelTypes)}
              {f("grade", "الدرجة")}
              {f("diameter", "القطر ملم")}
              {f("profile", "رمز المقطع والجملة")}
              {f("spec", "المواصفة")}
              {f("distribution", "التوزيع", {
                count: "عدد فعلي",
                spacing: "مسافة قصوى مع طرفين",
              })}
              {r.distribution === "spacing" ? (
                <>
                  {f("span", "البعد بين محوري الطرفين")}
                  {f("spacing", "التباعد الأقصى")}
                  {f("lines", "عدد الصفوف المتطابقة")}
                </>
              ) : (
                f("count", "العدد الإجمالي")
              )}
              {f("length", "طول القطعة الأساسي")}
              {f("hook", "مجموع الخطافات للقطعة")}
              {f("anchor", "زيادة التثبيت")}
              {f("joints", "وصلات للقطعة")}
              {f("lap", "طول التراكب الواحد")}
              {f("linear", "وزن طولي موثق كغم/م")}
              {!r.linear && f("density", "كثافة الفولاذ كغم/م³")}
              {f("actual", "المنفذ كغم")}
              {f("waste", "الهدر %")}
              {f("source", "مصدر التفصيل")}
            </>
          ),
        )}
      </section>
      <section className="card">
        <h3>طبقات العزل والتجويف</h3>
        {table(
          "insulation",
          "طبقة عزل",
          () => ({ unit: "m2" }),
          (f, r) => (
            <>
              {f("mark", "رمز الطبقة")}
              {f("type", "نوع المادة")}
              {f("grade", "الصنف")}
              {f("spec", "المواصفة")}
              {f("area", "المساحة الصافية م²")}
              {f("thick", "سماكة العزل")}
              {f("scope", "النطاق", {
                included: "مدمج في البلوك",
                separate: "تجهيز منفصل",
              })}
              {r.scope === "separate" && (
                <>
                  {f("unit", "الوحدة", { m2: "م²", m3: "م³" })}
                  {f("waste", "هدر %")}
                </>
              )}
            </>
          ),
        )}
      </section>
    </>
  );
}
export function BlockResults({
  data,
}: {
  data: ReturnType<typeof blockTakeoff>;
}) {
  const { bars, groups, fills, insulation } = data;
  return (
    <>
      {fills.length > 0 && (
        <div className="bwTable">
          <table>
            <thead>
              <tr>
                {[
                  "المنطقة",
                  "الملء",
                  "عدد",
                  "صافي م³",
                  "تجهيز م³",
                  "منفذ م³",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {fills.map((r) => (
                <tr key={r.mark}>
                  <td>{r.mark}</td>
                  <td>{r.type}</td>
                  <td>{fmt(r.n)}</td>
                  <td>{fmt(r.net)}</td>
                  <td>{fmt(r.total)}</td>
                  <td>{fmt(r.actual)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {bars.length > 0 && (
        <div className="bwTable">
          <table>
            <thead>
              <tr>
                {[
                  "رمز",
                  "نوع",
                  "درجة",
                  "مقطع",
                  "عدد",
                  "قص م",
                  "إجمالي م",
                  "كغم/م",
                  "صافي كغم",
                  "تجهيز كغم",
                  "منفذ كغم",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bars.map((r) => (
                <tr key={r.mark}>
                  <td>{r.mark}</td>
                  <td>{r.type}</td>
                  <td>{r.grade}</td>
                  <td>{r.variant}</td>
                  {[
                    r.n,
                    r.length,
                    r.total,
                    r.kgm,
                    r.net,
                    r.purchase,
                    r.actual,
                  ].map((n, i) => (
                    <td key={i}>{fmt(n)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {groups.map(([k, v]) => (
        <p key={k}>
          {k} · صافي {fmt(v.net)} / تجهيز {fmt(v.supply)} كغم
        </p>
      ))}
      {insulation.map((r) => (
        <p key={r.mark}>
          {r.mark} · {r.type} · {fmt(r.area)} م² · {fmt(r.net)} م³ ·{" "}
          {r.included ? "مدمج" : "منفصل"}
        </p>
      ))}
    </>
  );
}
