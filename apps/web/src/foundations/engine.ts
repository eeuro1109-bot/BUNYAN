import { D, pi, num, sum, row, site, area, type Num } from "@bunyan/clearing";
import { concreteMix } from "@bunyan/boq-library";
import { units, convert, input, type UnitId } from "@bunyan/units";
import {
  foundationItems,
  foundationCategory,
  library,
} from "../library/catalog.ts";
import type { Material, NewEntry } from "../boq/store.ts";
import { z } from "zod";

const cells = z.record(z.string(), z.string());
const line = cells.and(
  z.object({
    id: z.uuid(),
    role: z.string(),
    mark: z.string(),
    shape: z.string(),
  }),
);
export const schema = z.object({
  id: z.uuid(),
  info: cells,
  lines: z.array(line).max(300),
  links: z.array(z.string()),
});
export type Foundation = z.infer<typeof schema>;
export type Line = Foundation["lines"][number];
export const volumeRoles = [
  "base",
  "blind",
  "neck",
  "beam",
  "thick",
  "grout",
  "masonry",
];
export const shapes = [
  "box",
  "square",
  "polygon",
  "trapezoid",
  "circle",
  "ring",
  "frustum",
  "taper",
  "triangle",
  "section",
];
export const fresh = (): Foundation => ({
  id: crypto.randomUUID(),
  info: { unit: "m", type: "isolated", method: "geometry" },
  lines: [],
  links: [],
});
export function newLine(role: string): Line {
  return {
    id: crypto.randomUUID(),
    role,
    mark: "",
    shape: role === "form" ? "face" : role === "bar" ? "straight" : "box",
  };
}
function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg);
}
function integer(v: string) {
  const x = num(v);
  check(x.isInteger() && x.lte(1e8), "العدد الصحيح مطلوب");
  return x;
}
const value = (v: Num) => v.toFixed();
export function changeUnit(x: Num, from: UnitId, to: UnitId) {
  const q = convert(input(value(x), from), to);
  return new D(String(q.numerator)).div(String(q.denominator));
}
function radius(r: Line, L: (k: string) => Num) {
  return r.measure === "diameter" ? L("diameter").div(2) : L("radius");
}
function height(r: Line, scale: Num) {
  const h =
    r.levels === "yes"
      ? num(r.top!, true, true).minus(num(r.bottom!, true, true))
      : num(r.h!);
  check(h.gt(0), "منسوب الأعلى يجب أن يتجاوز الأسفل");
  return h.mul(scale);
}
function footprint(r: Line, s: Num) {
  const m = (x: string) => num(x, true, true).mul(s);
  let points: string;
  if (r.shape === "polygon") {
    points = (r.points ?? "")
      .trim()
      .split(/[;؛\n]/)
      .map((p) => {
        const pair = p.trim().split(/[\s,،]+/);
        check(pair.length === 2, "أدخل x,y لكل رأس");
        return pair.map((v) => m(v).toFixed()).join(",");
      })
      .join(";");
  } else {
    const x = m(r.x!),
      y = m(r.y!),
      l = num(r.l!).mul(s),
      w = r.shape === "square" ? l : num(r.w!).mul(s);
    const end = r.shape === "trapezoid" ? num(r.w2!).mul(s) : w;
    points = [
      [x, y.minus(w.div(2))],
      [x.plus(l), y.minus(end.div(2))],
      [x.plus(l), y.plus(end.div(2))],
      [x, y.plus(w.div(2))],
    ]
      .map((p) => p.map(value).join(","))
      .join(";");
  }
  return { ...row(r.id), shape: "polygon", confirmed: true, points };
}
// Horizontal slices: allocate shared volume once, in the documented row order.
function solids(lines: Line[], scale: Num) {
  const bodies = lines
    .filter((r) => r.role === "void" || volumeRoles.includes(r.role))
    .filter((r) => ["box", "square", "polygon", "trapezoid"].includes(r.shape))
    .map((r) => {
      const z = num(r.bottom!, true, true).mul(scale),
        h = height(r, scale),
        p = footprint(r, scale),
        gross = area(p).value.mul(h);
      return { r, p, z, end: z.add(h), gross, net: new D(0), h };
    });
  check(bodies.length <= 100, "قسّم المجموعة إلى أقل من 101 مجسم محدد الموقع");
  const touched = new Set<string>();
  const levels = Array.from(
    new Set(bodies.flatMap((b) => [value(b.z), value(b.end)])),
  )
    .map((v) => new D(v))
    .sort((a, b) => a.cmp(b));
  for (let i = 1; i < levels.length; i++) {
    const z = levels[i - 1]!,
      dz = levels[i]!.minus(z),
      active = bodies.filter((b) => b.z.lte(z) && b.end.gt(z));
    const excluded = active
      .filter((b) => b.r.role === "void")
      .map((b) => ({ ...b.p, reason: "void" }));
    const included = active.filter((b) => b.r.role !== "void").map((b) => b.p);
    if (included.length)
      for (const hole of excluded) {
        if (
          !touched.has(hole.id) &&
          site([...included, hole], true).deduction.gt(0)
        )
          touched.add(hole.id);
      }
    const taken = [...excluded];
    for (const b of active) {
      if (b.r.role === "void") continue;
      const slice = site([b.p, ...taken], true);
      b.net = b.net.plus(slice.net.mul(dz));
      taken.push({ ...b.p, reason: "occupied" });
    }
  }
  for (const b of bodies)
    if (b.r.role === "void")
      check(
        touched.has(b.r.id),
        b.r.mark + " · لا تقاطع حجمي للفتحة مع مجسم محدد الموقع",
      );
  return new Map(bodies.map((b) => [b.r.id, b]));
}
function volume(r: Line, L: (k: string) => Num, s: Num) {
  if (r.shape === "section")
    return { q: num(r.area!).mul(L("l")), formula: "A (m²) × L" };
  if (r.shape === "triangle") {
    const a = area(footprint({ ...r, shape: "polygon" }, s)).value;
    check(
      r.points!.trim().split(/[;؛\n]/).length === 3,
      "المثلث يحتاج ثلاثة رؤوس",
    );
    return {
      q: a.mul(sum(["h", "h2", "h3"].map(L))).div(3),
      formula: "A × (h₁+h₂+h₃)/3",
    };
  }
  const h = height(r, s);
  if (r.shape === "frustum") {
    const l = L("l"),
      w = L("w"),
      a = L("l2"),
      b = L("w2");
    return {
      q: h
        .mul(
          l
            .mul(w)
            .add(l.add(a).mul(w.add(b)))
            .add(a.mul(b)),
        )
        .div(6),
      formula: "H(Ab+4Am+At)/6",
    };
  }
  if (r.shape === "taper") {
    const w = L("w"),
      b = L("w2"),
      t = L("h2");
    return {
      q: L("l")
        .mul(
          w
            .mul(h)
            .add(w.add(b).mul(h.add(t)))
            .add(b.mul(t)),
        )
        .div(6),
      formula: "L(A₁+4Am+A₂)/6",
    };
  }
  check(["circle", "ring"].includes(r.shape), "شكل غير صالح");
  const R = radius(r, L),
    inner = r.shape === "ring" ? L("inner") : new D(0);
  check(inner.lt(R), "نصف القطر الداخلي كبير");
  return {
    q: pi.mul(R.pow(2).minus(inner.pow(2))).mul(h),
    formula: "π(R²−r²)H",
  };
}
function steel(r: Line, s: Num, n: Num, cover: string | undefined) {
  const d = num(r.d!),
    mm = d.div(1000),
    opt = (v?: string) => (v ? num(v, true).mul(s) : new D(0));
  let count: Num,
    spacing = "";
  if (r.layout === "fixed") count = integer(r.count!);
  else {
    check(["max", "pitch", "radial"].includes(r.layout!), "حدد التوزيع");
    const closed = r.layout === "radial";
    const span = closed
      ? pi.mul(2).mul(num(r.pathRadius!)).mul(s)
      : num(r.span!).mul(s).minus(num(cover!, true).mul(s).mul(2)).minus(mm);
    check(span.gt(0), "العرض الصافي بين مراكز القضبان غير صالح");
    const pitch = num(r.pitch!).mul(s),
      gaps = span.div(pitch);
    count = closed
      ? gaps.ceil()
      : r.layout === "max"
        ? gaps.ceil().add(1)
        : gaps.floor().add(1);
    spacing = " · " + span + " / " + pitch + " → " + count;
  }
  if (r.shape === "منحني" || r.shape === "حلقة")
    check(r.arcs?.trim(), "أدخل أقواس القضيب");
  if (r.shape === "مستقيم")
    check(!r.arcs, "اختر قضيباً منحنياً أو مركباً للأقواس");
  const legs = sum(
    (r.legs ?? "").split(/[+;؛]/).map((x) => num(x, true).mul(s)),
  );
  const arc = r.arcs
    ? sum(
        r.arcs.split(/[;؛]/).map((a) => {
          const pair = a.split("@");
          check(pair.length === 2, "القوس نصف قطر المحور @ الزاوية");
          const deg = num(pair[1]!);
          check(deg.lte(360), "زاوية غير صالحة");
          return num(pair[0]!).mul(s).mul(pi).mul(deg).div(180);
        }),
      )
    : new D(0);
  const lap =
    r.laps || r.lap ? integer(r.laps!).mul(num(r.lap!)).mul(s) : new D(0);
  const spiral =
    r.shape === "حلزون"
      ? pi
          .mul(num(r.coil!))
          .pow(2)
          .add(num(r.step!).pow(2))
          .sqrt()
          .mul(num(r.turns!))
      : new D(0);
  const length = legs
    .add(spiral)
    .add(arc)
    .add(opt(r.hooks))
    .add(opt(r.anchor))
    .add(lap);
  check(
    r.weight === "approx" || r.weight === "density",
    "اختر طريقة وزن الحديد",
  );
  check(length.gt(0), "طول القص يجب أن يكون موجباً");
  const kg =
    r.weight === "approx"
      ? d.pow(2).div(162)
      : pi.mul(mm.pow(2)).div(4).mul(num(r.density!));
  const pieces = count.mul(n),
    total = pieces.mul(length);
  return {
    q: total.mul(kg).div(1000),
    formula:
      "ΣL + ΣπRθ/180 + hooks + anchors + laps = " +
      length +
      " m · " +
      (r.weight === "approx" ? "d²/162" : "πd²ρ/4") +
      " × " +
      total +
      " /1000" +
      spacing,
    bbs: { d, pieces, length, total, kg },
  };
}
function contact(r: Line, L: (k: string) => Num) {
  check(
    r.contact === "yes" && r.system && r.life,
    "حدد القالب وأكد التلامس الفعلي",
  );
  const h = L("h");
  if (r.shape === "round")
    return { q: pi.mul(2).mul(radius(r, L)).mul(h), formula: "2πRh" };
  if (r.shape === "slope")
    return {
      q: L("l")
        .add(L("l2"))
        .div(2)
        .mul(h.pow(2).add(L("offset").pow(2)).sqrt()),
      formula: "(a+b)√(h²+x²)/2",
    };
  check(r.shape === "face", "وجه غير صالح");
  return { q: L("l").mul(h), formula: "L × H" };
}
export function calculate(
  f: Foundation,
  sharedVolumes: ReadonlyMap<string, Num> = new Map(),
) {
  const a = f.info,
    n = integer(a.n!),
    unit = a.unit as UnitId;
  check(
    ["mm", "cm", "m", "ft"].includes(unit) && Object.hasOwn(units, unit),
    "حدد الوحدة",
  );
  const s = changeUnit(new D(1), unit, "m"),
    manual = a.method === "manual";
  check(manual || a.method === "geometry", "حدد طريقة القياس");
  const active = f.lines.filter((r) => r.mode === a.method);
  check(
    new Set(active.map((r) => r.id)).size === active.length,
    "معرّف سطر مكرر",
  );
  const mapped = solids(manual ? [] : active, s);
  if (a.cover) num(a.cover, true);
  const marks = new Set<string>();
  for (const r of active) {
    const k = r.mark.trim().toLowerCase();
    check(k && !marks.has(k), "أدخل رمزاً فريداً لكل سطر");
    marks.add(k);
  }
  const results = active
    .filter((r) => r.role !== "void")
    .map((r) => {
      try {
        const def = Object.hasOwn(foundationItems, r.role)
          ? foundationItems[r.role as keyof typeof foundationItems]
          : null;
        check(def || r.role === "extra", "بند غير معروف");
        const registered = def
          ? library.getItem("shallow-" + r.role)
          : undefined;
        const item = registered?.origin === "library" ? registered : undefined;
        if (item)
          check(
            item.unit === def?.[2] && item.categoryId === foundationCategory.id,
            "وحدة الإصدار الحالي لا تطابق الحاسبة",
          );
        const u = def?.[2] ?? (r.unit as UnitId);
        check(Object.hasOwn(units, u), "حدد وحدة الفقرة");
        const L = (k: string) => num(r[k]!).mul(s);
        const b = mapped.get(r.id);
        if (!manual && r.role === "bar")
          check(r.shape && r.use, "حدد شكل القضيب وموضعه");
        if (!manual && volumeRoles.includes(r.role))
          check(shapes.includes(r.shape), "اختر الشكل");
        const steelRow =
          !manual && r.role === "bar" ? steel(r, s, n, a.cover) : undefined;
        const simple = manual || r.role === "extra" || r.role === "coupler";
        const out = simple
          ? {
              q: units[u].dimension === "count" ? integer(r.qty!) : num(r.qty!),
              formula: "Q",
            }
          : b
            ? {
                q: b.gross,
                formula:
                  "A × H = " + b.gross.div(b.h) + " × " + b.h + " · − V ∩",
              }
            : (steelRow ??
              (r.role === "form" ? contact(r, L) : volume(r, L, s)));
        const repeat =
          r.role === "form" && !manual ? integer(r.faces!) : new D(1);
        const factor = steelRow ? new D(1) : n.mul(repeat);
        const gross = out.q.mul(factor);
        check(!b || !r.cut, "لا تجمع الخصم اليدوي والهندسي");
        const deductions = (
          b ? b.gross.minus(b.net) : r.cut ? num(r.cut, true) : new D(0)
        )
          .mul(factor)
          .add(sharedVolumes.get(r.id) ?? 0);
        const net = gross.minus(deductions);
        check(net.gt(0) && deductions.gte(0), "خصم زائد أو جزء متداخل بالكامل");
        if (units[u].dimension === "count")
          check(net.isInteger(), "عدد غير صحيح");
        check(
          !(r.supplyFactor && r.waste),
          "أدخل الهدر أو معامل التوريد مرة واحدة",
        );
        const waste = r.supplyFactor
          ? num(r.supplyFactor).minus(1).mul(100)
          : r.waste
            ? num(r.waste, true)
            : new D(0);
        check(waste.gte(0), "معامل توريد أقل من واحد");
        const mult = waste.div(100).add(1),
          supply = net.mul(mult);
        if (r.role === "form")
          check(
            r.contact === "yes" && r.system && r.life,
            "يلزم تأكيد تلامس القالب وتحديد نوعه",
          );
        const pay = r.pay ? num(r.pay, true) : null;
        if (pay && units[u].dimension === "count")
          check(pay.isInteger(), "عدد الدفع غير صحيح");
        const materials: Material[] = [];
        function add(
          id: string,
          name: string,
          unit: UnitId,
          q: Num,
          variant = "",
          m = mult,
        ) {
          materials.push({
            materialId: id,
            name,
            unit,
            netQuantity: value(q),
            supplyQuantity: value(q.mul(m)),
            quantityBasis: "inclusive",
            grade: r.grade ?? "",
            specification: r.spec ?? "",
            variant,
          });
        }
        let detail = "";
        if (r.role === "bar") {
          const d = num(r.d!);
          check(r.grade?.trim() && r.kind?.trim(), "أكمل درجة ونوع الحديد");
          add("rebar", "حديد تسليح", "t", net, r.kind + " Ø" + d);
        } else if (r.role === "form" && r.panel) {
          const reuse = integer(r.reuse!),
            panel = num(r.panel!),
            panels = net.div(panel).div(reuse).ceil();
          check(
            r.life !== "دائم" || reuse.eq(1),
            "القالب الدائم لا يعاد استخدامه",
          );
          add("form-panel", r.system!, "each", panels, panel + " m²", new D(1));
          detail =
            " · ceil(" +
            net +
            "/" +
            panel +
            "/" +
            reuse +
            ") = " +
            panels +
            " لوح تقديري";
        } else if (volumeRoles.includes(r.role)) {
          if (r.role === "masonry")
            add("masonry", r.kind || "مباني", "m3", net);
          else if (r.mix === "approved") {
            check(
              r.mixRef?.trim() && (r.dry === "1.52" || r.dry === "1.54"),
              "أدخل سند الخلطة ومعامل الحجم الجاف",
            );
            const mix = concreteMix(
              value(net),
              r.ratio!,
              r.dry === "1.52" ? 1.52 : 1.54,
            );
            add("cement", "سمنت", "kg", mix.cementKg);
            add("sand", "رمل", "m3", mix.sandM3);
            add("gravel", "حصى", "m3", mix.gravelM3);
            detail =
              " · " + mix.ratio + " × " + mix.dryFactor + " · 1400 kg/m³";
          } else if (r.mix === "ready")
            add("ready-concrete", "خرسانة جاهزة", "m3", net, r.kind ?? "");
          if (r.density) detail += " · M = " + net.mul(num(r.density)) + " kg";
        }
        const desc = item?.name.ar ?? def?.[0] ?? r.description?.trim();
        check(desc, "وصف الفقرة مطلوب");
        const args = Object.entries(r)
          .filter(
            ([k, v]) =>
              v &&
              [
                "l",
                "w",
                "h",
                "l2",
                "w2",
                "h2",
                "h3",
                "radius",
                "diameter",
                "inner",
                "area",
                "top",
                "bottom",
                "offset",
                "legs",
                "arcs",
                "lap",
                "laps",
                "anchor",
                "hooks",
                "d",
                "density",
              ].includes(k),
          )
          .map(([k, v]) => k + "=" + v)
          .join(", ");
        const formula =
          (simple ? "" : args + " · " + unit + " → SI · ") +
          out.formula +
          " · " +
          out.q +
          " × " +
          factor +
          " − " +
          deductions +
          " = " +
          net +
          " " +
          u +
          " · Qs = " +
          net +
          " × " +
          mult +
          " = " +
          supply +
          detail;
        const entry: NewEntry = {
          categoryId: foundationCategory.id,
          libraryItemId: item?.id ?? "",
          version: item?.version ?? 1,
          calculatorId: "shallow",
          recordId: f.id + "/" + r.id,
          elementId: f.id,
          source: manual ? "manual" : "calculator",
          ar: [
            desc,
            a.code,
            a.zone,
            a.floor,
            a.axes,
            r.mark,
            r.kind,
            r.grade,
            r.d && r.role === "bar" ? "Ø" + r.d : "",
            r.role === "extra" ? "" : r.description,
          ]
            .filter(Boolean)
            .join(" · "),
          en: [item?.name.en ?? def?.[1] ?? desc, a.code, r.mark].join(" · "),
          unit: u,
          gross: value(gross),
          deductions: value(deductions),
          waste: value(waste),
          payable: pay ? value(pay) : null,
          reason: r.reason ?? "",
          evidence: a.source ?? "",
          reference: a.source ?? "",
          status: a.source ? "review" : "unavailable",
          method: a.method!,
          formula,
          specification: r.spec ?? "",
          materials,
          inputs: JSON.stringify({
            foundationId: f.id,
            ...a,
            links: f.links,
            line: r,
            geometry: b ? active.filter((x) => mapped.has(x.id)) : undefined,
          }),
          snapshot: JSON.stringify({ net, supply, pay, bbs: steelRow?.bbs }),
        };
        return { r, entry, net, supply, pay, bbs: steelRow?.bbs };
      } catch (err) {
        throw Error(
          r.mark +
            " · " +
            (err instanceof Error ? err.message : "تحقق من المدخلات"),
        );
      }
    });
  return results;
}
