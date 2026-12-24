import { D, pi, sum, num, area, row, type Num } from "@bunyan/clearing";
import { units, type UnitId } from "@bunyan/units";
import { z } from "zod";
import { schema, calculate, type Line } from "../foundations/engine.ts";
import {
  library,
  pileItems,
  temporaryCategory,
  foundationCategory,
} from "../library/catalog.ts";
import type { NewEntry, Material } from "../boq/store.ts";

const cells = z.record(z.string(), z.string());
const log = cells.and(z.object({ id: z.uuid() }));
export const register = z.object({
  id: z.uuid(),
  info: cells,
  piles: z.array(log).min(1).max(5000),
  parts: schema.shape.lines,
  billing: z.record(z.string(), cells),
});
export type Group = z.infer<typeof register>;
export type Data = Record<string, string>;
export const instance = () => ({ id: crypto.randomUUID() });
export const start = (): Group => ({
  id: crypto.randomUUID(),
  info: {},
  piles: [instance()],
  parts: [],
  billing: {},
});
export const uid = (id: string) => "piles/" + id;
function requireValue(x: unknown, msg: string): asserts x {
  if (!x) throw Error(msg);
}
const positive = (x?: string) => num(x ?? "");
const zero = (x?: string) => num(x ?? "", true);
const level = (x?: string) => num(x ?? "", true, true);
const circle = (d: Num) => pi.mul(d.pow(2)).div(4);
const count = (s?: string) => {
  const v = positive(s);
  requireValue(v.isInteger(), "أدخل عدداً صحيحاً");
  return v;
};
function section(r: Data) {
  const l = positive(r.length);
  let outer: Num,
    inner = new D(0),
    formula = "";
  if (r.shape === "polygon") {
    const p = area({
      ...row("outline"),
      shape: "polygon",
      points: r.points ?? "",
      confirmed: true,
    });
    outer = p.value.mul(l);
    formula = p.formula + " × " + l;
    if (r.innerArea) inner = positive(r.innerArea).mul(l);
  } else if (r.shape === "rectangle") {
    const w = positive(r.width),
      b = positive(r.breadth);
    outer = w.mul(b).mul(l);
    formula = w + " × " + b + " × " + l;
    if (r.iw || r.ib) {
      const iw = positive(r.iw),
        ib = positive(r.ib);
      requireValue(iw.lt(w) && ib.lt(b), "أبعاد التجويف");
      inner = iw.mul(ib).mul(l);
    }
  } else {
    requireValue(r.shape === "round" || r.shape === "bell", "اختر المقطع");
    const d = positive(r.diameter),
      b = r.shape === "bell" ? positive(r.end) : d;
    outer = pi
      .mul(l)
      .mul(d.pow(2).add(b.pow(2)).add(d.mul(b)))
      .div(12);
    formula = d.eq(b)
      ? "π × " + d + "² × " + l + " / 4"
      : "π × " + l + " × (" + d + "² + " + d + "×" + b + " + " + b + "²) / 12";
    if (r.inner) {
      const i = positive(r.inner);
      requireValue(i.lt(d) && i.lt(b), "قطر التجويف");
      inner = circle(i).mul(l);
    }
  }
  requireValue(inner.lt(outer), "التجويف يتجاوز المقطع");
  return { l, q: outer.minus(inner), formula: formula + " − " + inner };
}
type Work = keyof typeof pileItems;
export type Result = {
  id: string;
  name: string;
  unit: UnitId;
  net: Num;
  actual: Num | null;
  supply: Num;
  formula: string;
  entry: NewEntry;
};
export function takeoff(g: Group) {
  const a = g.info,
    n = new D(g.piles.length),
    rows: Result[] = [],
    warnings: string[] = [];
  requireValue(
    n.gt(0) && new Set(g.piles.map((p) => p.id)).size === g.piles.length,
    "معرّفات الركائز",
  );
  requireValue(
    g.parts.length <= 300 &&
      new Set(g.parts.map((p) => p.id)).size === g.parts.length,
    "عدد أو معرفات السطور",
  );
  let invalidBilling = false;
  const temp = a.function === "مؤقت",
    parent = temp ? temporaryCategory : foundationCategory;
  const ready = a.procurement === "ready";
  const angle = zero(a.angle);
  requireValue(angle.lt(90), "الميل من الرأسي يجب أن يكون أقل من 90°");
  const cosine = pi.mul(angle).div(180).cos();
  const axial = (top: string | undefined, bottom: string | undefined) => {
    const h = level(top).minus(level(bottom));
    requireValue(h.gte(0), "تعارض المناسيب");
    return h.div(cosine);
  };
  const levels = a.cut && a.toe ? axial(a.cut, a.toe) : null;
  const design = a.design ? positive(a.design) : levels;
  requireValue(
    design?.gt(0) && design,
    "أدخل طول التصميم المحوري أو منسوبي القطع والقاعدة",
  );
  if (levels && !design.eq(levels))
    warnings.push(
      "راجع فرق الطول التصميمي عن المناسيب " + design.minus(levels) + " m",
    );
  for (const k of ["platform", "head", "toe", "cut"]) if (a[k]) level(a[k]);
  if (a.direction) requireValue(zero(a.direction).lt(360), "اتجاه الميل");
  if (angle.gt(0) && !a.direction) warnings.push("اتجاه الميل غير مسجل");
  const bore = a.platform && a.toe ? axial(a.platform, a.toe) : null;
  const extra = a.head && a.cut ? axial(a.head, a.cut) : null;
  const protruding =
    a.platform && a.cut
      ? D.max(0, level(a.cut).minus(level(a.platform))).div(cosine)
      : null;
  const records = g.piles.map((p) => {
    const get = (k: string) => (p[k] ? zero(p[k]) : null);
    if (p.date)
      requireValue(
        /^\d{4}-\d{2}-\d{2}$/.test(p.date) &&
          new Date(p.date).toISOString().slice(0, 10) === p.date,
        "تاريخ غير صالح",
      );
    const bySurvey = p.cut && p.toe ? axial(p.cut, p.toe) : null;
    for (const field of ["platform", "head", "cut", "toe"])
      if (p[field]) level(p[field]);
    if (p.head && p.cut) axial(p.head, p.cut);
    if (p.platform && p.toe) axial(p.platform, p.toe);
    if (p.cast && p.removed)
      requireValue(
        zero(p.removed).lte(zero(p.cast)),
        "الخرسانة المزالة تتجاوز المصبوبة",
      );
    if (p.length && bySurvey && !positive(p.length).eq(bySurvey))
      warnings.push((p.code ?? "") + " · راجع الطول المنفذ والمناسيب");
    if (p.pressure) zero(p.pressure);
    return {
      p,
      length: p.length ? positive(p.length) : bySurvey,
      cast: get("cast"),
      bore: get("bore"),
      removed: get("removed"),
      spoil: get("spoil"),
      haul: get("haul"),
      disposal: get("disposal"),
      driven: get("driven"),
      cut: get("trim"),
    };
  });
  function actual(k: Exclude<keyof (typeof records)[number], "p">) {
    const values = records.map((x) => x[k]);
    return values.every((v) => v !== null) ? sum(values) : null;
  }
  function emit(
    id: string,
    k: Work | null,
    net: Num,
    formula: string,
    measured: Num | null = null,
    opts: {
      label?: string;
      unit?: UnitId;
      seed?: NewEntry;
      spec?: string;
      addition?: Num;
      material?: string;
      fixed?: boolean;
    } = {},
  ) {
    const bill = g.billing[id] ?? {},
      def = k ? pileItems[k] : undefined;
    const item = k
      ? library.getItem((temp ? "temp-pile-" : "pile-") + k)
      : undefined;
    const unit = def?.[2] ?? opts.unit ?? opts.seed?.unit;
    requireValue(
      unit && Object.hasOwn(units, unit) && net.gte(0),
      "الوحدة أو الكمية غير صالحة",
    );
    const name = [def?.[0], opts.label].filter(Boolean).join(" · ");
    requireValue(
      name && (!item || (item.unit === unit && item.categoryId === parent.id)),
      "تعارض تعريف البند",
    );
    let rate = new D(0),
      pay: Num | null = null;
    try {
      if (!opts.fixed && bill.waste) rate = zero(bill.waste);
      if (bill.pay) pay = zero(bill.pay);
      if (units[unit].dimension === "count" && pay && !pay.isInteger())
        throw Error();
    } catch {
      invalidBilling = true;
      warnings.push(name + " · تحقق من الدفع والهدر");
    }
    const supply = opts.fixed
      ? new D(opts.seed!.gross)
          .sub(opts.seed!.deductions ?? 0)
          .mul(new D(opts.seed!.waste ?? 0).div(100).add(1))
      : net.add(opts.addition ?? 0).mul(rate.div(100).add(1));

    if (units[unit].dimension === "count")
      requireValue(net.isInteger(), "العدد غير صحيح");
    const spec = [a.spec, opts.spec, opts.seed?.specification]
      .filter(Boolean)
      .join(" · ");
    const materials: Material[] = opts.material
      ? [
          {
            materialId: opts.material,
            name,
            unit,
            netQuantity: net.toFixed(),
            supplyQuantity: supply.toFixed(),
            quantityBasis: "inclusive",
            specification: spec,
          },
        ]
      : (opts.seed?.materials ?? []);
    const waste = opts.fixed
      ? new D(opts.seed!.waste ?? "0")
      : opts.addition?.gt(0)
        ? supply.div(net).sub(1).mul(100)
        : rate;
    const entry: NewEntry = {
      categoryId: parent.id,
      libraryItemId:
        item?.origin === "library"
          ? item.id
          : !temp
            ? (opts.seed?.libraryItemId ?? "")
            : "",
      version: item?.version ?? opts.seed?.version ?? 1,
      calculatorId: "piles",
      recordId: uid(g.id) + "/" + id,
      elementId: g.id,
      ar: [name, a.code, a.type, a.location, a.function]
        .filter(Boolean)
        .join(" · "),
      en: [def?.[1] ?? name, a.code].join(" · "),
      unit,
      gross: opts.seed?.gross ?? net.toFixed(),
      deductions: opts.seed?.deductions ?? "0",
      waste: waste.toFixed(),
      actual: measured?.toFixed() ?? null,
      payable: pay?.toFixed() ?? null,
      reason: bill.reason ?? "",
      evidence: a.source ?? "",
      reference: a.source ?? "",
      status: a.source ? "review" : "unavailable",
      method: "Pile register",
      specification: spec,
      materials,
      formula,
      inputs: "",
      snapshot: JSON.stringify({ id, net, supply, measured }),
    };
    rows.push({
      id,
      name,
      unit,
      net,
      actual: measured,
      supply,
      formula,
      entry,
    });
  }
  const parts = (role: string) => g.parts.filter((r) => r.role === role);
  emit(
    "axis",
    "axis",
    design.mul(n),
    design +
      " × " +
      n +
      (levels ? " · ΔZ / cos(" + angle + "°) = " + levels : ""),
    actual("length"),
  );
  if (extra?.gt(0))
    emit("trim", "head", extra.mul(n), "ΔZ / cos θ × " + n, actual("cut"));
  if (a.drive)
    emit(
      "drive",
      "drive",
      positive(a.drive).mul(n),
      a.drive + " × " + n,
      actual("driven"),
    );
  if (ready) {
    requireValue(
      !g.parts.some((r) =>
        ["shaft", "cage", "prestress", "spiral"].includes(r.role),
      ) &&
        !a.overArea &&
        !a.enlarge &&
        !a.percent,
      "لا تجمع التوريد الجاهز مع التصنيع أو صب الجسم",
    );
    emit("prefab", "prefab", n, "N", null, {
      material: "finished-pile",
      spec: a.grade ?? "",
    });
  }
  const totals = (role: string) =>
    sum(parts(role).map((r) => positive(r.length)));
  for (const r of parts("layer")) {
    const rock = r.medium === "صخر";
    requireValue(r.medium, "صنّف الطبقة");
    emit(
      r.id,
      rock ? "rock" : "bored",
      positive(r.length).mul(n),
      r.length + " × " + n,
      null,
      { label: r.mark, spec: r.medium },
    );
  }
  const drill = parts("bore").map(section);
  if (drill.length) {
    const l = sum(drill.map((x) => x.l));
    if (bore && !l.eq(bore))
      warnings.push("طول مقاطع الحفر يختلف عن طول الحفر من المناسيب");
    emit(
      "drill",
      "drill",
      sum(drill.map((x) => x.q)).mul(n),
      "(" + drill.map((x) => x.formula).join(" + ") + ") × " + n,
      actual("bore"),
    );
  }
  if (parts("layer").length) {
    const target = drill.length ? totals("bore") : bore;
    if (target && !target.eq(totals("layer")))
      warnings.push("مجموع أطوال الطبقات يختلف عن طول الحفر");
  }
  const per = parts("shaft").map(section),
    body = sum(per.map((x) => x.q));
  if (per.length && !totals("shaft").eq(design))
    warnings.push("راجع مجموع أطوال مقاطع الجسم مقابل التصميم");
  requireValue(!(a.percent && a.enlarge), "اختر قياس التوسع أو نسبته فقط");
  if (a.overArea)
    requireValue(extra?.gt(0), "أكمل مناسيب الرأس والقطع لصب الجزء الزائد");
  if (a.overArea || a.percent || a.enlarge || a.deduct)
    requireValue(per.length, "أضف مقاطع صب الركيزة");
  const over = a.overArea ? positive(a.overArea).mul(extra!) : new D(0);
  const enlargement = a.enlarge
    ? zero(a.enlarge)
    : body.mul(zero(a.percent || "0")).div(100);
  if (per.length) {
    const cut = zero(a.deduct || "0");
    requireValue(cut.lt(body), "خصم جسم الركيزة");
    emit(
      "cast",
      "cast",
      body.minus(cut).mul(n),
      "(" +
        per.map((x) => x.formula).join(" + ") +
        " − " +
        cut +
        ") × " +
        n +
        " · ΔV = (" +
        over +
        " + " +
        enlargement +
        ") × " +
        n,
      actual("cast"),
      {
        material: "pile-concrete",
        spec: a.grade ?? "",
        addition: over.add(enlargement).mul(n),
      },
    );
  }
  for (const r of parts("fill")) {
    const x = section(r);
    emit(r.id, "fill", x.q.mul(n), x.formula + " × " + n, null, {
      label: r.mark,
      spec: r.grade ?? "",
      material: "core-concrete",
    });
  }
  const spoil =
    actual("spoil") ??
    (a.swell && drill.length
      ? sum(drill.map((x) => x.q))
          .mul(n)
          .mul(zero(a.swell).div(100).add(1))
      : null);
  for (const k of ["haul", "disposal"] as const) {
    const q = actual(k);
    if (q) emit(k, k === "haul" ? "haul" : "waste", q, "Σ V · سجل التنفيذ", q);
    if (q && spoil && q.gt(spoil))
      warnings.push("كمية نقل أو تخلص أكبر من النواتج");
  }
  const marks = new Set<string>();
  for (const r of g.parts) {
    requireValue(
      r.mark.trim() && !marks.has(r.mark.trim()),
      "أدخل رمزاً مميزاً لكل سطر",
    );
    marks.add(r.mark.trim());
    const put = (
      suffix: string,
      k: Work | null,
      q: Num,
      formula: string,
      u: UnitId,
      label: string,
      material?: string,
    ) =>
      emit(r.id + suffix, k, q.mul(n), "(" + formula + ") × " + n, null, {
        unit: u,
        label: r.mark + " · " + label,
        spec: [r.grade, r.spec].filter(Boolean).join(" · "),
        ...(material ? { material } : {}),
      });
    if (["tube", "casing", "profile", "prestress", "piece"].includes(r.role)) {
      const pieces = count(r.qty),
        length = positive(r.length).mul(pieces);
      const tool = r.role === "casing";
      put(
        "len",
        tool ? "install" : null,
        length,
        r.length + " × " + pieces,
        "m",
        r.kind ?? "مقاطع",
      );
      put("pieces", null, pieces, "N", "each", "قطع");
      if (tool) {
        requireValue(r.kind === "مؤقت" || r.kind === "دائم", "حدد نوع الغلاف");
        if (r.pull) {
          requireValue(
            r.kind === "مؤقت" && zero(r.pull).lte(length),
            "تحقق من السحب",
          );
          put("pull", "pull", zero(r.pull), r.pull, "m", "سحب");
        }
      }
      if (r.role === "tube" || tool) {
        const d = positive(r.diameter),
          inner = d.minus(positive(r.wall).mul(2));
        requireValue(inner.gt(0), "سمك جدار الأنبوب");
        if (r.density)
          put(
            "kg",
            "steel",
            circle(d).minus(circle(inner)).mul(length).mul(positive(r.density)),
            "π(D²−d²)Lρ/4",
            "kg",
            "أنبوب",
            tool && r.kind === "مؤقت" ? undefined : "pile-tube",
          );
        for (const [k, b] of [
          ["outside", d],
          ["inside", inner],
        ] as const)
          if (r[k] === "نعم")
            put(
              k,
              "paint",
              pi.mul(b).mul(length),
              "π × " + b + " × " + length,
              "m2",
              k,
            );
        if (r.fill) {
          requireValue(
            !tool && positive(r.fill).lte(length) && !parts("fill").length,
            "تحقق من طول الملء وازدواج بنوده",
          );
          put(
            "fill",
            "fill",
            circle(inner).mul(positive(r.fill)),
            "πd²L/4",
            "m3",
            "ملء",
            "core-concrete",
          );
        }
      } else if (r.role !== "piece") {
        requireValue(r.ref?.trim(), "سند وزن المتر مطلوب");
        put(
          "kg",
          "steel",
          length.mul(positive(r.mass)),
          length + " × " + r.mass,
          "kg",
          r.kind ?? "فولاذ",
          r.role,
        );
        if (r.perimeter)
          put(
            "coat",
            "paint",
            length.mul(positive(r.perimeter)),
            "P × L",
            "m2",
            "طلاء",
          );
      }
      if (r.weld) put("weld", "weld", zero(r.weld), r.weld, "m", "لحام");
      if (r.joints)
        put("joints", "joints", count(r.joints), r.joints, "each", "وصلات");
    }
    if (r.role === "liquid") {
      const fresh = zero(r.fresh),
        recovered = zero(r.recovered),
        initial = zero(r.initial),
        reject = zero(r.reject);
      const consumed = initial.add(fresh).minus(recovered).minus(reject);
      requireValue(consumed.gte(0), "اتزان سائل الحفر");
      if (r.circulated) zero(r.circulated);
      put(
        "liquid",
        "liquid",
        consumed,
        [initial, "+", fresh, "−", recovered, "−", reject].join(" "),
        "m3",
        r.kind ?? "",
      );
      put("fresh", null, fresh, r.fresh!, "m3", "جديد");
      put("reject", null, reject, r.reject!, "m3", "تخلص ملوث");
    }
    if (r.role === "inject") {
      const theoretical = positive(r.qty);
      if (r.pressure) zero(r.pressure);
      emit(
        r.id,
        "grout",
        theoretical.mul(n),
        r.qty + " × " + n,
        r.actual ? zero(r.actual).mul(n) : null,
        { label: r.mark + " · " + r.kind, spec: r.spec ?? "" },
      );
    }
    if (r.role === "other") {
      requireValue(
        r.scope === "group" || r.scope === "single",
        "حدد نطاق العمل الإضافي",
      );
      const u = r.unit as UnitId;
      requireValue(Object.hasOwn(units, u) && r.kind, "حدد العمل ووحدته");
      const q = positive(r.qty),
        times = r.scope === "group" ? new D(1) : n;
      emit(
        r.id,
        null,
        q.mul(times),
        q + " × " + times,
        r.actual ? zero(r.actual).mul(times) : null,
        {
          unit: u,
          label: r.kind + " · " + r.mark,
          spec: r.spec ?? "",
          ...(r.material === "نعم" ? { material: r.kind } : {}),
        },
      );
    }
  }
  const cage = parts("cage").map((r) => {
    if (r.start || r.length) {
      requireValue(
        zero(r.start).add(positive(r.length)).lte(design),
        "حدود القفص",
      );
    }
    if (r.cageD) positive(r.cageD);
    if (r.use !== "حلزون") return { ...r, role: "bar" };
    const pitch = positive(r.step),
      turns = positive(r.turns),
      d = positive(r.coil);
    zero(r.legs);
    if (r.length)
      requireValue(
        turns.mul(pitch).lte(positive(r.length)),
        "ارتفاع لفات الحلزون أكبر من منطقة القفص",
      );
    return { ...r, role: "bar", shape: "حلزون", layout: "fixed" };
  });
  const cap: Line[] = parts("cap").map((r) => ({ ...r, role: r.component! }));
  const joint = new Map<string, Num>();
  const usedHeads = new Set<string>();
  for (const r of cap)
    if (r.headArea || r.embed || r.heads) {
      const heads = (r.heads ?? "").trim().split(/[ ,،]+/);
      for (const h of heads) {
        requireValue(
          /^\d+$/.test(h) &&
            +h >= 1 &&
            +h <= g.piles.length &&
            !usedHeads.has(String(+h)),
          "تحقق من أرقام الرؤوس وتكرارها بين أجزاء القبعة",
        );
        usedHeads.add(String(+h));
      }
      r.headCount = String(heads.length);
      requireValue(
        r.role === "base" && count(r.headCount).lte(n),
        "اتصال رؤوس الركائز",
      );
      joint.set(
        r.id,
        positive(r.headArea).mul(positive(r.embed)).mul(count(r.headCount)),
      );
    }
  if (sum(cap.filter((r) => r.headCount).map((r) => count(r.headCount))).gt(n))
    throw Error("تكرار رؤوس الركائز");
  const bbs = [];
  for (const [lines, isCap] of [
    [cage, false],
    [cap, true],
  ] as const) {
    if (!lines.length) continue;
    const sub = calculate(
      {
        id: g.id,
        info: {
          ...a,
          unit: "m",
          method: "geometry",
          n: isCap ? "1" : n.toFixed(),
        },
        links: [],
        lines,
      },
      isCap ? joint : undefined,
    );
    for (const result of sub) {
      const { r, entry, net } = result;
      const tag = isCap ? "قبعة" : "قفص";
      const helix =
        r.use === "حلزون"
          ? r.turns + " × √((π × " + r.coil + ")² + " + r.step + "²) + "
          : "";
      const connection = joint.has(r.id)
        ? " · ضمن الخصم V∩ = " +
          r.headArea +
          " × " +
          r.embed +
          " × " +
          r.headCount
        : "";
      emit(
        r.id,
        isCap ? (r.role === "base" ? "cap" : null) : "bar",
        net,
        helix + entry.formula + connection,
        null,
        {
          seed: entry,
          fixed: true,
          label: tag + " · " + r.mark + " · " + entry.ar,
        },
      );
      if (result.bbs)
        bbs.push({ ...result.bbs, r, tag, supply: result.supply });
    }
  }
  if (protruding)
    requireValue(protruding.lte(design), "الجزء البارز أطول من الركيزة");
  const soil = sum(
    parts("layer")
      .filter((r) => r.medium === "تربة")
      .map((r) => positive(r.length)),
  ).mul(n);
  const rock = sum(
    parts("layer")
      .filter((r) => r.medium === "صخر")
      .map((r) => positive(r.length)),
  ).mul(n);
  const codes = new Set<string>();
  for (const p of g.piles) {
    const k = JSON.stringify([p.code?.trim(), p.location?.trim()]);
    if (p.code && p.location && codes.has(k))
      warnings.push("تكرار رمز وموقع " + p.code + " · راجع السجلين المستقلين");
    codes.add(k);
  }
  return {
    rows,
    bbs,
    records,
    design,
    bore,
    extra,
    protruding,
    buried: protruding ? design.minus(protruding) : null,
    body: per.length ? body : null,
    over: a.overArea ? over : null,
    enlargement: a.percent || a.enlarge ? enlargement : null,
    spoil,
    warnings,
    invalidBilling,
    soil: parts("layer").length ? soil : null,
    rock: parts("layer").length ? rock : null,
  };
}
