import { blockMass, blockTakeoff, joints } from "./block.ts";
import { D, sum, type Num } from "@bunyan/clearing";
import { masonryWorks } from "@bunyan/boq-library";
import { units, type UnitId } from "@bunyan/units";
import { library } from "../library/catalog.ts";
import type { NewEntry, Material } from "../boq/store.ts";
import {
  check,
  geometry,
  integer,
  metric,
  optional,
  positive,
  zero,
  type Wall,
} from "./brickwork.ts";

export const fmt = (x?: Num | null) =>
  x == null ? "—" : x.toSignificantDigits(10).toFixed();
const value = (x: Num) => x.toSignificantDigits(48).toFixed();
const rate = (s?: string) => optional(s).div(100).add(1);
export const materialsUnits = [
  "kg",
  "m3",
  "m2",
  "m",
  "each",
  "t",
  "L",
] as const;
export const orientations = {
  long: "طولي",
  short: "عرضي",
  edge: "على الحافة",
  upright: "قائم",
};
function layout(w: Wall, g: ReturnType<typeof geometry>) {
  const { a } = w,
    L = metric(a.unit);
  if (a.method === "none" || a.action === "إزالة") return null;
  const l = L(a.bl),
    b = L(a.bw),
    h = L(a.bh),
    solid = l.mul(b).mul(h);
  const j = L(a.head, true),
    bed = L(a.bed, true),
    back = L(a.back, true);
  function oriented(key?: string) {
    check(key && Object.hasOwn(orientations, key), "حدد اتجاه الطابوقة");
    const [x, y, z] =
      key === "short"
        ? [b, l, h]
        : key === "edge"
          ? [l, h, b]
          : key === "upright"
            ? [h, b, l]
            : [l, b, h];
    return {
      x: x!,
      y: y!,
      z: z!,
      pitch: x!.add(j),
      course: z!.add(bed),
      depth: y!.add(back),
    };
  }
  const rows = w.courses;
  let installed = zero(),
    equivalent = zero(),
    special = zero(),
    specialVolume = zero(),
    whole = zero(),
    half = zero(),
    quarter = zero();
  const steps: string[] = [];
  const layers = g.layers.length
    ? g.layers
    : [{ layer: "1", area: g.area, volume: g.volume }];
  const details: {
    layer: string;
    courses: Num;
    pieces: Num;
    count: Num;
    offset: Num;
    orientation: string;
    length: Num;
  }[] = [];
  let cutStock = zero();
  if (a.method === "linear") {
    check(
      g.parts.length &&
        g.parts.every((p) => p.shape === "wall" && !p.holes.length),
      "التوليد يتطلب أجزاء مستطيلة صافية دون فتحات. استخدم جدول المداميك لبقية الأشكال.",
    );
    check(
      a.bond && ["Stretcher", "Running", "Header", "Stack"].includes(a.bond),
      "للتوزيع المختلط أدخل صفوف المداميك الفعلية",
    );
    const dir =
      a.bond === "Header"
        ? "short"
        : a.bond === "Stack"
          ? a.orientation
          : "long";
    const o = oriented(dir);
    const shift = a.bond === "Stack" ? zero() : L(a.shift, true);
    check(shift.lt(o.x), "الإزاحة يجب أن تقل عن طول القطعة");
    const copies = integer(a.count);
    const cuts = new Map<string, Num>();
    for (const p of g.parts) {
      check(
        p.t.eq(o.y),
        "التوليد لورقة واحدة بسماكة الطابوقة حسب الاتجاه. افصل الأوراق أو أدخل الجدول.",
      );
      const courses = p.height.add(bed).div(o.course).floor();
      check(
        courses.gt(0) && p.height.sub(courses.mul(o.course).sub(bed)).lte(bed),
        "ارتفاع الجزء يحتاج مدماكاً مقصوصاً. استخدم جدول القطع.",
      );
      for (const odd of [false, true]) {
        const repeat = odd ? courses.div(2).floor() : courses.div(2).ceil();
        if (!repeat.gt(0)) continue;
        const times = repeat.mul(copies);
        const offset = odd ? shift : zero();
        const first = offset.gt(0) ? D.min(p.length, o.x.sub(offset)) : zero();
        const remaining = D.max(
          0,
          p.length.minus(first).minus(first.gt(0) ? j : 0),
        );
        const full = remaining.add(j).div(o.pitch).floor();
        const last = D.max(0, remaining.minus(full.mul(o.pitch)));
        const fragments = [first, last].filter((x) => x.gt(0));
        const pieces = full.add(fragments.length);
        whole = whole.add(full.mul(times));
        installed = installed.add(pieces.mul(times));
        equivalent = equivalent.add(
          full.add(sum(fragments).div(o.x)).mul(times),
        );
        for (const piece of fragments) {
          const k = piece.toFixed();
          cuts.set(k, (cuts.get(k) ?? zero()).add(times));
        }
        steps.push(
          "جزء " +
            (p.i + 1) +
            " · " +
            repeat +
            " مدماك × (" +
            full +
            " كامل؛ قصّات م " +
            (fragments.map(fmt).join(" + ") || "—") +
            ") × " +
            copies,
        );
        details.push({
          layer: p.layer,
          courses: repeat,
          pieces,
          count: pieces.mul(times),
          offset,
          orientation: dir!,
          length: p.length,
        });
      }
    }
    if (cuts.size) check(a.reuse, "حدد إمكانية إعادة استخدام بقايا القص");
    // Pair complementary end cuts only. Do not treat all scraps as interchangeable.
    for (const [k] of cuts) {
      const count = cuts.get(k)!;
      if (count.isZero()) continue;
      const match = o.x.minus(k).toFixed();
      cutStock = cutStock.add(count);
      cuts.set(k, zero());
      if (a.reuse === "yes") {
        if (match === k) cutStock = cutStock.sub(count.div(2).floor());
        else if (cuts.has(match))
          cuts.set(match, D.max(0, cuts.get(match)!.minus(count)));
      }
    }
  } else if (a.method === "schedule") {
    check(rows.length, "أضف توزيع المداميك لكل طبقة");
    const copies = a.mode === "direct" ? new D(1) : integer(a.count);
    for (const c of rows) {
      const layer = integer(c.layer).toFixed();
      check(
        layers.some((x) => x.layer === layer),
        "طبقة غير موجودة في جدول المداميك",
      );
      const o = oriented(c.orientation),
        courses = integer(c.repeat),
        times = courses.mul(copies);
      const cut = (s?: string) => (s ? integer(s, true) : zero());
      const full = cut(c.full),
        halves = cut(c.half),
        quarters = cut(c.quarter),
        specials = cut(c.special);
      const pieces = full.add(halves).add(quarters).add(specials);
      check(pieces.gt(0), "أدخل قطع المدماك");
      const offset = c.offset ? L(c.offset, true) : zero();
      const length = full
        .add(halves.div(2))
        .add(quarters.div(4))
        .mul(o.x)
        .add(pieces.sub(1).mul(j))
        .add(specials.gt(0) ? specials.mul(L(c.specialLength)) : 0);
      if (specials.gt(0))
        specialVolume = specialVolume.add(
          specials
            .mul(times)
            .mul(L(c.specialLength))
            .mul(L(c.specialWidth))
            .mul(L(c.specialHeight)),
        );
      whole = whole.add(full.mul(times));
      half = half.add(halves.mul(times));
      quarter = quarter.add(quarters.mul(times));
      special = special.add(specials.mul(times));
      details.push({
        layer,
        courses,
        pieces,
        count: pieces.mul(times),
        offset,
        orientation: c.orientation!,
        length,
      });
    }
    for (const layer of layers)
      check(
        details.some((d) => d.layer === layer.layer),
        "أكمل جدول كل طبقة",
      );
    installed = whole.add(half).add(quarter).add(special);
    equivalent = whole.add(half.div(2)).add(quarter.div(4));
    steps.push(
      "مكافئ كامل = " +
        whole +
        " + " +
        half +
        "/2 + " +
        quarter +
        "/4 · خاصة " +
        special,
    );
  } else {
    const o = oriented(a.orientation);
    for (const layer of layers) {
      const count =
        a.method === "face"
          ? layer.area?.div(o.pitch.mul(o.course))
          : layer.volume.div(o.pitch.mul(o.course).mul(o.depth));
      check(count, "تقدير الوجه يحتاج مساحة معلومة");
      equivalent = equivalent.add(count);
      steps.push(
        "طبقة " +
          layer.layer +
          " · " +
          (a.method === "face" ? "A / (L+j)(H+s)" : "V / (L+j)(H+s)(B+k)") +
          " ≈ " +
          fmt(count),
      );
    }
    for (const p of g.parts) {
      const courses = D.max(p.height, p.other).add(bed).div(o.course).ceil();
      const pieces = p.length.add(j).div(o.pitch);
      details.push({
        layer: p.layer,
        courses,
        pieces,
        count:
          a.method === "face"
            ? p.netArea.mul(integer(a.count)).div(o.pitch.mul(o.course))
            : p.netVolume
                .mul(integer(a.count))
                .div(o.pitch.mul(o.course).mul(o.depth)),
        offset: zero(),
        orientation: a.orientation!,
        length: p.length,
      });
    }
    installed = equivalent;
  }
  const base =
    a.method === "linear"
      ? whole.add(cutStock)
      : a.method === "schedule" && a.reuse === "no"
        ? whole.add(half).add(quarter)
        : equivalent;
  if (half.add(quarter).gt(0))
    check(a.reuse, "حدد إمكانية إعادة استخدام بقايا القص");
  const supply = base.mul(rate(a.breakage)).ceil(),
    specialSupply = special.mul(rate(a.breakage)).ceil();
  const pallets = a.pack ? supply.div(integer(a.pack)).ceil() : null;
  const weight =
    a.kind === "block"
      ? blockMass(a)
      : a.mass
        ? positive(a.mass)
        : a.density
          ? positive(a.density).mul(solid)
          : null;
  steps.push(
    "التجهيز = ⌈" + fmt(base) + " × " + rate(a.breakage) + "⌉ = " + supply,
  );
  return {
    installed,
    equivalent,
    whole,
    half,
    quarter,
    special,
    specialSupply,
    supply,
    pallets,
    weight,
    solid: solid.mul(equivalent).add(specialVolume),
    steps,
    details,
    base,
  };
}

export function junctions(w: Wall) {
  if (w.a.mode === "direct") return [];
  const keys = w.holes
    .filter((h) => h.kind === "تقاطعات وزوايا")
    .map((h) => h.junction?.trim().toLowerCase() || "");
  check(
    keys.every(Boolean) && keys.length === new Set(keys).size,
    "لكل تداخل معرّف فريد في الجزء الذي يُخصم منه",
  );
  return keys;
}
export function takeoff(w: Wall) {
  const { a } = w,
    g = geometry(w),
    trace = [...g.trace],
    bricks = layout(w, g);
  const items: Material[] = [],
    notes: string[] = [];
  const spec = [
    a.spec,
    a.strength,
    a.absorption,
    a.origin,
    a.density,
    a.productSource,
    a.system,
  ]
    .filter(Boolean)
    .join(" · ");
  const material = (
    name: string,
    unit: UnitId,
    net: Num,
    supply: Num,
    grade = "",
    variant = "",
    specification = "",
    waste?: string,
  ) => {
    check(
      name.trim() && net.gte(0) && supply.gte(net),
      "راجع اسم المادة وكمياتها",
    );
    items.push({
      materialId: name.trim().normalize("NFKC").toLowerCase(),
      name,
      unit,
      grade,
      variant,
      specification,
      netQuantity: value(net),
      supplyQuantity: value(supply),
      quantityBasis: "inclusive",
      wastePercentage: value(optional(waste)),
    });
  };
  const block = a.kind === "block" && a.action !== "إزالة";
  const rawTitle = a.brick === "مخصص" ? a.custom : a.brick;
  const title = a.kind === "block" && rawTitle ? "بلوك " + rawTitle : rawTitle;
  if (block && ["contact", "contactGlue"].includes(a.mortarMode ?? ""))
    check(bricks, "أدخل أبعاد الوحدة والفواصل باختيار حصر الوحدات");
  if (block && a.application === "ساند")
    check(a.design?.trim(), "أدخل مرجع التصميم المعتمد للجدار الساند");
  for (const k of ["strength", "density", "mass"]) if (a[k]) positive(a[k]);
  if (a.absorption) optional(a.absorption);
  let specialKg: Num | null = zero();
  if (bricks) {
    check(title?.trim(), "حدد نوع الطابوق");
    const L = metric(a.unit);
    const size = [a.bl, a.bw, a.bh].map((s) => L(s).toFixed()).join("×") + " m";
    if (bricks.equivalent.gt(0) && !(block && a.production === "make"))
      material(
        title!,
        "each",
        bricks.equivalent,
        bricks.supply,
        a.grade,
        size,
        spec,
        a.breakage,
      );
    if (bricks.special.gt(0)) {
      const specials = new Map<string, Num>();
      const masses = new Map<string, Num>();
      for (const c of w.courses.filter((c) => optional(c.special).gt(0))) {
        const key = [
          c.specialName,
          ...[c.specialLength, c.specialWidth, c.specialHeight].map((x) =>
            L(x).toFixed(),
          ),
        ].join(" · ");
        if (block) {
          check(c.specialName?.trim(), "حدّد نوع القطعة الخاصة");
          if (c.specialMass) {
            const unitMass = positive(c.specialMass);
            check(
              !masses.has(key) || masses.get(key)!.eq(unitMass),
              "تعارض وزن القطع الخاصة المتطابقة",
            );
            masses.set(key, unitMass);
          }
        }
        specials.set(
          key,
          (specials.get(key) ?? zero()).add(
            integer(c.special)
              .mul(integer(c.repeat))
              .mul(a.mode === "direct" ? 1 : integer(a.count)),
          ),
        );
      }
      for (const [k, q] of specials) {
        const mass = masses.get(k);
        specialKg =
          specialKg && mass
            ? specialKg.add(mass.mul(q.mul(rate(a.breakage)).ceil()))
            : null;
        material(
          title + " · خاصة",
          "each",
          q,
          q.mul(rate(a.breakage)).ceil(),
          a.grade,
          k,
          spec,
          a.breakage,
        );
      }
      bricks.specialSupply = sum(
        items
          .filter((m) => m.name.endsWith("· خاصة"))
          .map((m) => new D(m.supplyQuantity!)),
      );
    }
    trace.push(...bricks.steps);
    if (a.method === "linear")
      notes.push(
        "توليد المدماك بأبعاد الطابوقة والفواصل، والإزاحة للصفوف الزوجية. يشمل إعادة استعمال القصّات المتكاملة فقط عند تفعيلها.",
      );
    else if (a.method !== "schedule")
      notes.push(
        "تقدير وحداتي فقط. المداميك المعروضة لأعلى ارتفاع والقطع لطول المدماك قبل الخصم. الرباط المختلط يحتاج جدول قطع.",
      );
    else
      notes.push(
        "توزيع القطع والرباط وفق الجدول المدخل بعد الفتحات. تحقق من توافقه مع التفصيلة التنفيذية.",
      );
    if (a.method === "schedule" && a.reuse === "yes")
      notes.push(
        "يفترض استغلال البواقي بين القطع المتوافقة دون فاقد قص إضافي.",
      );
  }
  if (g.parts.some((p) => p.holes.some((h) => h.path.length > 90)))
    notes.push(
      "حدود الفتحات المنحنية مقطّعة عند تقاطعها؛ مساحات الدوائر والأقواس المنفصلة محسوبة تحليلياً.",
    );
  if (g.parts.length > 1)
    notes.push(
      "أدخل الأجزاء بأطوال صافية عند التقاء الجدران أو حدّد تقاطعاً للخصم في جزء واحد فقط.",
    );
  let wet: Num | null = null,
    dry: Num | null = null;
  const blockResult = block
    ? blockTakeoff(
        w,
        g.volume,
        bricks?.equivalent ?? null,
        bricks?.supply ?? null,
        material,
        trace,
        notes,
      )
    : null;
  let adhesive: Num | null = null;
  const adhesiveMode =
    block && ["adhesive", "contactGlue"].includes(a.mortarMode ?? "");
  if (adhesiveMode) {
    check(a.recipe?.trim(), "أدخل مصدر استهلاك اللاصق أو كثافته");
    if (a.mortarMode === "adhesive") {
      const area = a.glueArea ? positive(a.glueArea) : g.area;
      check(area, "أدخل مساحة اللصق الفعلية");
      adhesive = area.mul(positive(a.glueRate));
      trace.push("لاصق = " + fmt(area) + " m² × " + a.glueRate + " kg/m²");
    } else {
      wet = joints(a, trace);
      adhesive = wet.mul(positive(a.glueDensity));
      trace.push("لاصق = " + fmt(wet) + " m³ × " + a.glueDensity + " kg/m³");
    }
    material(
      "لاصق البلوك",
      "kg",
      adhesive,
      adhesive.mul(rate(a.mortarWaste)),
      "",
      a.recipe,
      a.spec,
      a.mortarWaste,
    );
  } else if (
    a.action !== "إزالة" &&
    a.mortarMode !== "none" &&
    a.mortarMode !== "dry"
  ) {
    check(a.mortar, "حدد المونة");
    check(
      a.mortar !== "جاهزة" || a.basis === "ready",
      "اختر توريد المونة الجاهزة فقط",
    );
    if (block && a.mortarMode === "contact") wet = joints(a, trace);
    else if (a.mortarMode === "direct") wet = positive(a.wet);
    else {
      check(bricks, "حساب فرق الحجم يتطلب أبعاد الطابوق وعدده");
      const voids = optional(a.voids);
      const coverage = positive(a.coverage);
      check(coverage.lte(100), "نسبة ملء الفواصل لا تتجاوز 100%");
      const residual = g.volume.sub(bricks.solid).sub(voids);
      check(
        residual.gte(0),
        "حجم الطابوق والفراغات يتجاوز البناء. راجع طبقات الرباط والقص.",
      );
      wet = residual.mul(coverage).div(100);
      trace.push(
        "Vwet = (" +
          fmt(g.volume) +
          " − " +
          fmt(bricks.solid) +
          " − " +
          voids +
          ") × " +
          coverage +
          "/100",
      );
    }
    check(wet.lte(g.volume), "حجم المونة أكبر من البناء");
    const supply = wet.mul(rate(a.mortarWaste));
    if (a.basis === "ready") {
      material(
        "مونة " + a.mortar,
        "m3",
        wet,
        supply,
        "",
        a.recipe,
        a.spec,
        a.mortarWaste,
      );
    } else {
      check(
        a.basis === "volume" || a.basis === "mass",
        "حدد أساس الوصفة أو التوريد الجاهز",
      );
      check(a.recipe?.trim() && w.mix.length, "أدخل الوصفة ومصدرها");
      const dryMix = w.mix.filter((m) => m.basis === "part");
      check(dryMix.length, "أدخل أجزاء الخلطة الجافة");
      const total = sum(dryMix.map((m) => positive(m.ratio)));
      if (a.factor) dry = wet.mul(positive(a.factor));
      if (a.basis === "volume") check(dry, "أدخل معامل الحجم الجاف");
      const mixMass = a.basis === "mass" ? wet.mul(positive(a.dosage)) : null;
      if (dry)
        trace.push("Vdry = " + fmt(wet) + " × " + a.factor + " = " + fmt(dry));
      for (const m of w.mix) {
        check(m.name?.trim(), "أدخل اسم المكوّن");
        const fraction = positive(m.ratio);
        const q =
          m.basis === "part"
            ? (mixMass ?? dry!).mul(fraction).div(total)
            : wet.mul(fraction);
        const mass = m.basis === "part" ? !!mixMass : m.basis === "kg";
        const density = m.density ? positive(m.density) : null;
        const kg = mass ? q : density ? q.mul(density) : null;
        const volume = mass ? (density ? q.div(density) : null) : q;
        const isCement = m.name === "إسمنت" || m.name === "سمنت";
        if (isCement || m.bag)
          check(kg, "تحويل الحجم إلى وزن يتطلب كثافة المكوّن");
        const unit = kg && (mass || isCement || m.bag) ? "kg" : "m3";
        const amount = unit === "kg" ? kg! : q;
        material(
          m.name!,
          unit,
          amount,
          amount.mul(rate(a.mortarWaste)),
          m.grade,
          "",
          m.spec,
          a.mortarWaste,
        );
        const supplied = kg?.mul(rate(a.mortarWaste));
        trace.push(
          m.name +
            " · " +
            fmt(q) +
            (m.basis === "part"
              ? " = " + fmt(mixMass ?? dry) + " × " + fraction + "/" + total
              : " = " + fmt(wet) + " × " + fraction) +
            (volume ? " · " + fmt(volume) + " م³" : "") +
            (kg
              ? " · " + fmt(kg) + " كغم / " + fmt(kg.div(1000)) + " طن"
              : "") +
            (m.bag
              ? " · " + supplied!.div(positive(m.bag)).ceil() + " كيس تجهيز"
              : ""),
        );
      }
    }
  }
  if (blockResult)
    check(
      blockResult.fillVolume.add(wet ?? 0).lte(g.volume),
      "مجموع الملء والمونة يتجاوز حجم الجدار",
    );
  for (const m of w.extras) {
    check(
      m.unit && Object.hasOwn(units, m.unit) && m.name?.trim(),
      "راجع المادة الإضافية ووحدتها",
    );
    const q = positive(m.qty);
    check(
      !items.some(
        (x) =>
          x.name === m.name?.trim() &&
          x.grade === (m.grade ?? "") &&
          x.variant === (m.variant ?? "") &&
          x.specification === (m.spec ?? ""),
      ),
      "المادة مسجلة مسبقاً. اجمع الكمية أو ميّز المواصفة.",
    );
    if (a.basis === "ready" && wet)
      check(
        !/^(سمنت|إسمنت|اسمنت|رمل|جير|ماء|cement|sand|lime|water)$/i.test(
          m.name!.trim(),
        ) || m.spec?.trim(),
        "المونة الجاهزة شاملة مكوناتها. وثّق الاستخدام المستقل في مواصفة المادة.",
      );
    material(
      m.name!,
      m.unit as UnitId,
      q,
      q.mul(rate(m.waste)),
      m.grade,
      m.variant,
      m.spec,
      m.waste,
    );
    if (m.actual) optional(m.actual);
  }
  const waste = optional(a.waste),
    supply = g.net.mul(rate(a.waste));
  const hours = a.output ? g.net.div(positive(a.output)) : null;
  if (a.equipment) optional(a.equipment);
  const kg = bricks?.weight ? bricks.supply.mul(bricks.weight) : null;
  const shipped =
    block && bricks && specialKg && (kg || bricks.supply.isZero())
      ? specialKg.add(kg ?? 0)
      : null;
  const haul = a.transport ? positive(a.transport) : block ? shipped : kg;
  const trips = a.payload
    ? haul
      ? haul.div(positive(a.payload)).ceil()
      : null
    : null;
  if (!block && kg && !a.transport && a.payload)
    notes.push(
      "نقل الطابوق الكامل فقط. أدخل وزن الحمولة الإجمالي لشمول القطع الخاصة وباقي المواد.",
    );
  if (hours)
    trace.push(
      "ساعات العمل = " + fmt(g.net) + " / " + a.output + " = " + fmt(hours),
    );
  if (trips)
    trace.push(
      "النقل = ⌈" + fmt(haul) + " / " + a.payload + "⌉ = " + fmt(trips),
    );
  if (a.payload) check(trips, "أدخل وزن النقل أو أوزان الوحدات والقطع الخاصة");
  if (a.output) check(a.outputSource?.trim(), "وثّق معدل الإنتاج");
  trace.push(
    "Q = " +
      fmt(g.gross) +
      " − " +
      fmt(g.gross.sub(g.net)) +
      " = " +
      fmt(g.net) +
      " · تجهيز " +
      fmt(supply),
  );
  const actual = a.actual ? optional(a.actual) : null,
    pay = a.pay ? optional(a.pay) : null;
  const unit = a.measure === "m2" ? "boq.m2" : "boq.m3";
  const item =
    a.item && a.item !== "custom" ? library.getItem(a.item) : undefined;
  const model = masonryWorks.items.find((i) => i.id === a.item);
  const ref = [a.reference, a.edition, a.clause, a.refSource]
    .filter(Boolean)
    .join(" · ");
  const description = [
    a.description || model?.arabicName || item?.name.ar,
    a.code,
    a.action,
    title,
    a.application,
    a.location,
    a.floor,
    a.zone,
    a.axes,
    a.bond,
    a.note,
  ]
    .filter(Boolean)
    .join(" · ");
  const entry: NewEntry = {
    categoryId: item?.categoryId ?? masonryWorks.categoryId,
    libraryItemId: item?.id ?? model?.id ?? "",
    version: item?.version ?? masonryWorks.version,
    unit: item?.unit ?? unit,
    calculatorId: "masonry",
    recordId: w.id,
    elementId: w.id,
    workClaims: [
      {
        zone: JSON.stringify(
          [a.code, a.zone, a.floor, a.axes, a.location].map(
            (x) => x?.trim() || "",
          ),
        ),
        work: "brickwork",
        stage: a.action || "بناء",
      },
      ...junctions(w).map((zone) => ({
        zone,
        work: "brick-junction",
        stage: a.action || "بناء",
      })),
    ],
    ar: description,
    en: model?.englishName ?? item?.name.en,
    source: "calculator",
    specification: spec,
    gross: value(g.gross),
    deductions: value(g.gross.sub(g.net)),
    waste: value(waste),
    actual: actual?.toFixed() ?? null,
    payable: pay?.toFixed() ?? null,
    reason: a.paymentRule,
    evidence: a.source,
    formula: trace.join("\n"),
    method: a.measurement,
    inputs: JSON.stringify(w),
    materials: items,
    snapshot: JSON.stringify({
      supply,
      wet,
      dry,
      kg,
      hours,
      trips,
      blockResult,
      adhesive,
    }),
    status: ref ? "review" : "unavailable",
    reference: ref,
  };
  return {
    g,
    blockResult,
    shipped,
    adhesive,
    trace,
    notes,
    items,
    entry,
    bricks,
    supply,
    wet,
    dry,
    hours,
    trips,
    kg,
    actual,
    pay,
  };
}
