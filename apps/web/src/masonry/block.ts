import { D, pi, sum, type Num } from "@bunyan/clearing";
import type { UnitId } from "@bunyan/units";
import {
  positive,
  optional,
  integer,
  metric,
  check,
  zero,
  type Wall,
  type Cells,
} from "./brickwork.ts";

export const types = [
  "خرساني مصمت",
  "خرساني مجوف",
  "خرساني حامل",
  "خرساني غير حامل",
  "خفيف",
  "ثقيل",
  "خرساني معزول",
  "ثرمستون AAC",
  "خلوي غير معقّم",
  "رغوي",
  "ركام خفيف",
  "جبسي",
  "زجاجي",
  "طيني مجوف",
  "معماري وزخرفي",
  "مشقوق السطح Split-Face",
  "ملون ومكشوف",
  "متشابك",
  "مسلح ومملوء بالجراوت",
  "ICF",
  "U",
  "أعتاب",
  "زوايا",
  "نهايات",
  "صوتي",
  "حراري",
  "صناعي",
  "مخصص",
];
export const systems = [
  "معزول",
  "مسلح أفقياً ورأسياً",
  "ملء جزئي",
  "ملء كامل",
  "مقاوم للحريق",
  "عازل للصوت",
  "خدمات ومناور",
  "ساند",
  "مسبق التجميع",
  "صناعي وخاص",
  "جاف",
  "زجاجي",
  "ICF",
];
export const steelTypes = [
  "رأسي",
  "أفقي",
  "شبكة مداميك",
  "Ladder",
  "Truss",
  "زوايا وتقاطعات",
  "حول الفتحات",
  "جسور ربط",
  "أعتاب",
  "أشاير",
  "تسليح زجاجي خاص",
];
export const fillTypes = [
  "خلايا عادية",
  "مسلحة",
  "زوايا ونهايات",
  "U",
  "جسر ربط",
  "حول الفتحات",
  "عمود أو كتف",
  "قطاع خاص",
  "قلب ICF",
];
export const specials = [
  "زاوية",
  "نهاية",
  "U",
  "عتبة",
  "قص فتحة",
  "قص زاوية",
  "خاصة",
];
export const mortars = [
  "خفيفة الوزن",
  "حرارية",
  "رقيقة Thin-Bed",
  "لاصق الثرمستون",
];
const factor = (w?: string) => optional(w).div(100).add(1);
const show = (x: Num) => x.toSignificantDigits(10).toFixed();
type Add = (
  name: string,
  u: UnitId,
  net: Num,
  supply: Num,
  grade?: string,
  variant?: string,
  spec?: string,
  waste?: string,
) => void;

// The product envelope is for laying out units, never a concrete volume.
export function product(a: Cells) {
  const L = metric(a.unit),
    l = L(a.bl),
    b = L(a.bw),
    h = L(a.bh);
  const shell = a.shell ? L(a.shell) : null,
    web = a.web ? L(a.web) : null;
  const cells = a.cells ? integer(a.cells, true) : null;
  const envelope = l.mul(b).mul(h);
  if (shell) check(shell.mul(2).lt(b), "راجع سماكة القشرتين");
  if (web && cells)
    check(web.mul(cells.sub(1)).lt(l), "الحواجز تتجاوز طول البلوكة");
  let cell: Num | null = null;
  if (cells?.gt(0)) {
    if (a.cellMode === "volume") cell = positive(a.cellVolume);
    else if (a.cellMode === "size") {
      const x = L(a.cx),
        y = L(a.cy),
        z = L(a.cz);
      check(
        x
          .mul(cells)
          .add((web ?? zero()).mul(cells.sub(1)))
          .lte(l) &&
          y.add((shell ?? zero()).mul(2)).lte(b) &&
          z.lte(h),
        "الخلايا والحواجز تتجاوز أبعاد المنتج",
      );
      cell = x.mul(y).mul(z);
    }
  }
  const solid = cells?.eq(0)
    ? envelope
    : cell && cells
      ? envelope.sub(cell.mul(cells))
      : null;
  check(!solid || solid.gt(0), "حجم الخلايا يتجاوز حجم البلوكة");
  if (a.module === "nominal") {
    for (const [actual, joint, k] of [
      [l, "head", "nl"],
      [b, "back", "nb"],
      [h, "bed", "nh"],
    ] as const)
      check(
        L(a[k]).eq(actual.add(L(a[joint], true))),
        "الأبعاد الاسمية يجب أن تشمل الفاصل مرة واحدة. راجع أبعاد المنتج أو استخدم الفعلية.",
      );
  }
  return { l, b, h, cells, cell, solid, envelope, web, shell };
}
export function blockMass(a: Cells) {
  const p = product(a);
  if (a.mass) return positive(a.mass);
  if (!a.density) return null;
  check(a.densityBasis, "حدد هل الكثافة للمادة الصافية أو للمنتج الظاهري");
  const v = a.densityBasis === "bulk" ? p.envelope : p.solid;
  check(v, "كثافة المادة تحتاج حجم الخلايا أو تصريحاً بأن المنتج مصمت");
  return v.mul(positive(a.density));
}

// Measured contacts exclude joint crossings already assigned to the bed.
export function joints(a: Cells, trace: string[]) {
  const L = metric(a.unit),
    p = product(a);
  const run = a.bedding === "actual" ? zero() : L(a.bedRun, true);
  let area: Num;
  if (a.bedding === "bed") area = run.mul(L(a.bedWidth));
  else if (a.bedding === "actual") area = positive(a.bedArea);
  else {
    check(
      p.shell && ["shell", "web"].includes(a.bedding ?? ""),
      "أدخل القشرة وطريقة الفرش",
    );
    area = run.mul(p.shell).mul(2);
    if (a.bedding === "web") {
      check(p.web, "أدخل سماكة الحاجز");
      const extra = p.b.sub(p.shell.mul(2)).mul(p.web).mul(integer(a.webCount));
      area = area.add(extra);
      check(area.lte(run.mul(p.b)), "مساحة التلامس أكبر من الفرشة");
    }
  }
  check(a.vertical, "حدد طريقة الفواصل الرأسية");
  if (a.vertical !== "dry" && a.orientation === "long")
    check(
      L(a.verticalWidth).lte(p.b),
      "عرض التلامس الرأسي أكبر من عرض البلوكة",
    );
  const vertical =
    a.vertical === "dry"
      ? zero()
      : L(a.verticalRun, true).mul(L(a.verticalWidth));
  if (a.vertical === "dry")
    check(
      L(a.head, true).isZero() || a.dryDetail?.trim(),
      "وثّق الفاصل المفتوح دون مونة",
    );
  const wet = area.mul(L(a.bed, true)).add(vertical.mul(L(a.head, true)));
  trace.push(
    "V = " +
      show(area) +
      " × " +
      show(L(a.bed, true)) +
      " + " +
      show(vertical) +
      " × " +
      show(L(a.head, true)) +
      " = " +
      show(wet) +
      " m³",
  );
  return wet;
}
export function blockTakeoff(
  w: Wall,
  volume: Num,
  quantity: Num | null,
  supply: Num | null,
  add: Add,
  trace: string[],
  notes: string[],
) {
  const { a } = w,
    L = metric(a.unit);
  const seen = new Set<string>();
  function mark(r: Cells, kind: string) {
    const key = kind + ":" + r.mark?.trim().toLowerCase();
    check(r.mark?.trim() && !seen.has(key), "حدد رمزاً فريداً لكل منطقة أو قضيب");
    seen.add(key);
  }
  const p = quantity ? product(a) : null;
  if (p?.cells?.gt(0)) {
    for (const k of ["reinforced", "shaded"])
      if (a[k]?.trim()) {
        const indexes = a[k]!.trim()
          .split(/[,،\s]+/)
          .map((v) => integer(v));
        check(
          indexes.every((i) => i.lte(p.cells!)),
          "رقم خلية الرسم يتجاوز عدد الخلايا",
        );
      }
  }
  if (a.production === "make") {
    check(
      p?.solid && quantity && supply && a.productSource?.trim(),
      "التصنيع يحتاج حجم المادة الصافي وبيانات المنتج",
    );
    check(a.brick !== "ICF", "قوالب ICF وحدات مستقلة عن خرسانة القلب");
    add(
      "مادة تصنيع البلوك · " + a.brick,
      "m3",
      p.solid.mul(quantity),
      p.solid.mul(supply),
      a.grade,
      "",
      a.spec,
    );
    trace.push("تصنيع = " + show(p.solid) + " م³ للوحدة × " + supply);
  }
  if (a.u) positive(a.u);
  if (a.r) positive(a.r);
  if (a.u || a.r || a.fire || a.sound)
    check(a.productSource?.trim(), "أدخل مصدر خصائص النظام");
  const fills = w.fills.map((r) => {
    mark(r, "fill");
    check(
      r.type && r.material?.trim() && r.source?.trim(),
      "حدد نوع الملء ومادته وسند التنفيذ",
    );
    const core = r.type === "قلب ICF";
    let n = integer(r.number);
    if (r.mode === "percent") {
      const percent = positive(r.percent);
      check(percent.lte(100), "نسبة الملء غير صالحة");
      n = n.mul(percent).div(100);
      check(n.isInteger(), "النسبة تعطي كسراً من خلية. أدخل العدد الفعلي");
    }
    check(r.mode && r.section, "حدد طريقة الملء والمقطع");
    if (r.section === "product")
      check(p?.cell && p.cells, "أدخل أبعاد أو حجم خلية المنتج");
    const area =
      r.section === "product"
        ? p!.cell!.div(a.cellMode === "size" ? L(a.cz) : L(r.cellHeight))
        : r.section === "area"
          ? positive(r.area)
          : L(r.x).mul(L(r.y));
    const length = L(r.length),
      net = area.mul(length).mul(n);
    const total = net.mul(factor(r.waste)),
      actual = r.actual ? optional(r.actual) : null;
    add(
      (core ? "خرسانة قلب ICF" : "جراوت") + " · " + r.material,
      "m3",
      net,
      total,
      r.grade,
      "",
      r.spec,
      r.waste,
    );
    trace.push(
      r.mark +
        " · " +
        show(area) +
        " × " +
        show(length) +
        " × " +
        n +
        " = " +
        show(net) +
        " m³",
    );
    return {
      mark: r.mark!,
      type: r.type,
      n,
      net,
      total,
      actual,
      core,
      product: r.section === "product",
    };
  });
  if (p?.cell && p.cells && quantity)
    check(
      sum(fills.filter((r) => r.product).map((r) => r.net)).lte(
        p.cell.mul(p.cells).mul(quantity),
      ),
      "الملء من بيانات المنتج يتجاوز مجموع فراغات الوحدات العادية. افصل ملء القطع الخاصة والفواصل.",
    );
  const fillVolume = sum(fills.map((f) => f.net));
  check(fillVolume.lte(volume), "حجم الملء يتجاوز حجم البناء. راجع التقاطعات");
  if (
    p?.cells?.eq(0) &&
    fills.some((r) => ["مسلحة", "خلايا عادية"].includes(r.type))
  )
    throw Error("منتج مصمت لا يملك خلايا لملئها");
  if (fills.length)
    notes.push(
      "الملء وفق المقاطع الصافية المدخلة. استبعد تقاطع الجسور مع الخلايا الرأسية من أحد الطولين.",
    );
  if (a.brick === "ICF" && !fills.some((f) => f.core))
    notes.push("لم تُدخل كمية خرسانة القلب؛ القوالب وحدها لا تحددها.");
  const bars = w.bars.map((r) => {
    mark(r, "bar");
    check(
      r.type && r.grade?.trim() && r.source?.trim(),
      "أدخل نوع التسليح والدرجة ومرجع التفاصيل",
    );
    const n =
      r.distribution === "spacing"
        ? L(r.span).div(L(r.spacing)).ceil().add(1).mul(integer(r.lines))
        : integer(r.count);
    const length = L(r.length)
      .add(r.hook ? L(r.hook, true) : 0)
      .add(r.anchor ? L(r.anchor, true) : 0)
      .add(r.lap || r.joints ? L(r.lap).mul(integer(r.joints)) : 0);
    const total = length.mul(n);
    const diameter = r.diameter ? positive(r.diameter) : null;
    if (!r.linear) check(diameter, "أدخل قطر القضيب أو الوزن الطولي المعتمد");
    const kgm = r.linear
      ? positive(r.linear)
      : pi.mul(diameter!.div(1000).pow(2)).mul(positive(r.density)).div(4);
    const net = total.mul(kgm),
      purchase = net.mul(factor(r.waste));
    const variant = [
      diameter ? diameter.toFixed() + " mm" : "",
      r.profile,
      r.linear ? r.linear + " kg/m" : r.density + " kg/m³",
    ]
      .filter(Boolean)
      .join(" · ");
    check(diameter || r.profile?.trim(), "أدخل وصف المقطع للوزن الطولي");
    check(variant?.trim(), "حدد مقطع الشبكة أو الرابط");
    add(
      "تسليح البلوك · " + r.type,
      "kg",
      net,
      purchase,
      r.grade,
      variant,
      r.spec,
      r.waste,
    );
    trace.push(
      r.mark +
        " · " +
        n +
        " × " +
        show(length) +
        " m × " +
        show(kgm) +
        " kg/m = " +
        show(net) +
        " kg",
    );
    return {
      mark: r.mark!,
      type: r.type,
      grade: r.grade,
      variant,
      n,
      length,
      total,
      kgm,
      net,
      purchase,
      actual: r.actual ? optional(r.actual) : null,
      spec: r.spec,
    };
  });
  const groups = new Map<string, { net: Num; supply: Num }>();
  for (const bar of bars) {
    const k = [bar.type, bar.grade, bar.variant, bar.spec].join(" · ");
    const old = groups.get(k) ?? { net: zero(), supply: zero() };
    groups.set(k, {
      net: old.net.add(bar.net),
      supply: old.supply.add(bar.purchase),
    });
  }
  const insulation = w.insulation.map((r) => {
    mark(r, "insulation");
    check(r.type?.trim() && r.scope, "حدد مادة العزل وطريقة التوريد");
    const area = positive(r.area),
      net = area.mul(L(r.thick));
    if (r.scope === "separate") {
      check(r.unit === "m3" || r.unit === "m2", "حدد وحدة العزل");
      const q = r.unit === "m3" ? net : area;
      add(
        "عزل · " + r.type,
        r.unit === "m3" ? "m3" : "m2",
        q,
        q.mul(factor(r.waste)),
        r.grade,
        "",
        r.spec,
        r.waste,
      );
    }
    trace.push(
      r.mark + " · " + area + " × " + L(r.thick) + " = " + show(net) + " m³",
    );
    return {
      mark: r.mark,
      type: r.type,
      area,
      net,
      included: r.scope === "included",
    };
  });
  for (const k of ["cutHours", "liftHours"]) if (a[k]) optional(a[k]);
  return { fills, bars, groups: [...groups], insulation, fillVolume };
}
