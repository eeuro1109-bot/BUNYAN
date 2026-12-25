import { z } from "zod";
import {
  D,
  pi,
  sum,
  num,
  site,
  row,
  validatePolygon,
  type Num,
} from "@bunyan/clearing";
import { input, convert } from "@bunyan/units";

export const brickTypes = [
  "طيني مفخور",
  "مصمت",
  "مثقب",
  "مجوف",
  "مكبوس",
  "هندسي",
  "واجهات",
  "مزجج",
  "زخرفي",
  "حراري",
  "مقاوم للأحماض والكيماويات",
  "رملي جيري",
  "ترابي مثبت",
  "ترابي غير مفخور",
  "زجاجي",
  "متشابك",
  "أقواس وزوايا",
  "معاد الاستخدام",
  "مخصص",
];
export const applications = [
  "خارجي",
  "داخلي",
  "حامل",
  "غير حامل",
  "قاطع",
  "ملء هيكل خرساني",
  "ملء هيكل معدني",
  "مفرد",
  "مزدوج",
  "ذو تجويف هوائي",
  "سور",
  "قبو",
  "سترة سطح",
  "منحني",
  "مائل",
  "متدرج",
  "متغير الارتفاع والسماكة",
  "مثقب أو زخرفي",
  "عمود طابوقي",
  "دعامة",
  "بروز أو كتف",
  "قوس أو عقد",
  "قبة",
  "مدخنة",
  "فرن أو منشأة حرارية",
  "منهل أو غرفة تفتيش",
  "بطانة خزان",
  "بطانة صناعية",
  "تحت الأرض",
  "ترميم",
  "إعادة بناء",
  "مخصص",
];
export const bonds = [
  "Stretcher",
  "Header",
  "English",
  "Flemish",
  "Stack",
  "Running",
  "Garden Wall",
  "Rat Trap",
  "متشابك",
  "زخرفي",
  "مخصص",
];
export const mortarTypes = [
  "إسمنتية",
  "إسمنتية جيرية",
  "جيرية",
  "طينية",
  "حرارية",
  "مقاومة للأحماض",
  "جاهزة",
  "ملونة",
  "لاصقة خاصة",
  "جص",
  "مخصصة",
];
export const openingTypes = [
  "باب",
  "شباك",
  "تهوية",
  "كهرباء",
  "صحي",
  "ميكانيك",
  "تجويف",
  "عمود",
  "جسر",
  "عتبة",
  "عنصر مدمج",
  "تقاطعات وزوايا",
  "فراغ زخرفي",
  "أخرى",
];
const data = z.record(z.string(), z.string());
export const schema = z.object({
  id: z.uuid(),
  a: data,
  parts: data.array(),
  holes: data.array(),
  courses: data.array(),
  mix: data.array(),
  extras: data.array(),
  fills: data.array().default([]),
  bars: data.array().default([]),
  insulation: data.array().default([]),
});
export type Wall = z.infer<typeof schema>;
export type Cells = Wall["a"];
export const fresh = (): Wall => ({
  id: crypto.randomUUID(),
  a: {
    mode: "geometry",
    unit: "mm",
    measure: "m3",
    count: "1",
    method: "none",
    action: "بناء",
    mortarMode: "none",
  },
  parts: [{ id: crypto.randomUUID(), shape: "wall", layer: "1" }],
  holes: [],
  courses: [],
  mix: [],
  extras: [],
  fills: [],
  bars: [],
  insulation: [],
});
export const shapes: Record<string, string> = {
  wall: "مستطيل / عمود / كتف",
  slope: "متغير الارتفاع والسماكة",
  triangle: "مثلث",
  curve: "جدار منحني / حلقة",
  arch: "عقد حلقي",
  dome: "قبة كروية",
  incline: "مائل بسماكة عمودية على الوجه",
};
export const id = () => crypto.randomUUID();
export function check(v: unknown, msg: string): asserts v {
  if (!v) throw Error(msg);
}
export const zero = () => new D(0);
export const optional = (s?: string) => (s ? num(s, true) : zero());
export const positive = (s?: string) => num(s ?? "");
export function integer(s?: string, allowZero = false) {
  const n = num(s ?? "", allowZero);
  check(n.isInteger(), "العدد يجب أن يكون صحيحاً");
  return n;
}
export function metric(u?: string) {
  check(u === "mm" || u === "cm" || u === "m", "حدد وحدة الأطوال");
  const factor = convert(input("1", u), "m");
  return (s?: string, allowZero = false) =>
    num(s ?? "", allowZero)
      .mul(String(factor.numerator))
      .div(String(factor.denominator));
}
type Point = [number, number];
const point = (x: Num, y: Num): Point => [x.toNumber(), y.toNumber()];
const poly = (ring: Point[], i: number) => ({
  ...row(String(i)),
  shape: "polygon",
  reason: i ? "opening" : "",
  confirmed: true,
  points: ring
    .map((p) =>
      p.map((x) => new D(x).toSignificantDigits(14).toFixed(14)).join(" "),
    )
    .join(";"),
});
function opening(r: Cells, L: ReturnType<typeof metric>, t: Num) {
  const d = r.depth ? L(r.depth) : t,
    offset = r.offset ? L(r.offset, true) : zero();
  check(offset.add(d).lte(t), "عمق الخصم يتجاوز سماكة الجزء");
  let path: Point[] = [],
    exact: Num | undefined;
  if (r.shape === "polygon") {
    path = (r.points ?? "")
      .trim()
      .split(/[;\n]/)
      .map((line) => {
        const v = line.trim().split(/[\s,،]+/);
        check(v.length === 2, "كل رأس يتطلب إحداثيين");
        return point(L(v[0], true), L(v[1], true));
      });
    check(path.length <= 500, "حد المضلع 500 رأس");
    validatePolygon(path);
  } else {
    const x = L(r.x, true),
      y = L(r.y, true),
      w = L(r.width),
      radius = w.div(2);
    const h = r.shape === "circle" ? zero() : L(r.height);
    const right = x.add(w),
      top = y.add(h);
    if (r.shape === "rect") {
      path = [point(x, y), point(right, y), point(right, top), point(x, top)];
      exact = w.mul(h);
    } else {
      const circle = r.shape === "circle";
      check(circle || r.shape === "arch", "حدد شكل الفتحة");
      const centerX = x.add(radius).toNumber(),
        centerY = circle ? y.add(radius).toNumber() : top.toNumber();
      if (!circle) path.push(point(x, y), point(right, y));
      const steps = circle ? 192 : 96;
      for (let k = 0; k < (circle ? steps : steps + 1); k++) {
        const angle = (k * Math.PI) / 96;
        path.push([
          centerX + radius.toNumber() * Math.cos(angle),
          centerY + radius.toNumber() * Math.sin(angle),
        ]);
      }
      exact = pi
        .mul(radius.pow(2))
        .div(circle ? 1 : 2)
        .add(w.mul(h));
    }
  }
  return {
    path,
    exact,
    offset,
    end: offset.add(d),
    through: d.eq(t),
    kind: r.kind,
  };
}
type Hole = ReturnType<typeof opening>;
function union(holes: Hole[], boundary: Point[]) {
  if (!holes.length) return zero();
  const result = site(
    [poly(boundary, 0), ...holes.map((h, i) => poly(h.path, i + 1))],
    true,
  );
  const areas = result.all.slice(1).map((v) => v.value);
  check(
    areas.every((v, i) =>
      site([poly(boundary, 0), poly(holes[i]!.path, 1)], true)
        .deduction.minus(v)
        .abs()
        .lte(v.mul("1e-9")),
    ),
    "فتحة خارج حدود الجزء",
  );
  if (sum(areas).sub(result.deduction).abs().lte("1e-12"))
    return sum(areas.map((v, i) => holes[i]!.exact ?? v));
  return result.deduction;
}
export function geometry(w: Wall) {
  const { a } = w,
    L = metric(a.unit),
    n = integer(a.count);
  check(a.measure === "m2" || a.measure === "m3", "حدد وحدة القياس");
  const byArea = a.measure === "m2";
  if (a.mode === "direct") {
    const net = positive(a.qty),
      volume = byArea ? net.mul(L(a.thick)) : net;
    return {
      gross: net,
      net,
      volume,
      grossVolume: volume,
      area: byArea ? net : null,
      grossArea: byArea ? net : null,
      openingArea: null,
      parts: [],
      layers: [],
      trace: ["كمية صافية مباشرة لجميع النسخ · " + net + " " + a.measure],
    };
  }
  check(w.parts.length, "أضف جزء بناء");
  check(
    w.holes.every((h) => w.parts.some((p) => p.id === h.part)),
    "عيّن الجزء أو الطبقة لكل خصم",
  );
  const parts = w.parts.map((p, i) => {
    const layer = integer(p.layer).toFixed(),
      shape = p.shape;
    check(shape && Object.hasOwn(shapes, shape), "اختر شكل الجزء");
    let length: Num,
      height: Num,
      area: Num,
      volume: Num,
      t: Num,
      other: Num,
      formula: string;
    if (["curve", "arch", "dome"].includes(shape)) {
      const ri = L(p.inner, true),
        ro = L(p.outer),
        deg = positive(p.angle);
      check(
        ro.gt(ri) && deg.lte(shape === "dome" ? 180 : 360),
        "راجع أنصاف الأقطار والزاوية",
      );
      const theta = deg.mul(pi).div(180);
      length = theta.mul(ri.add(ro)).div(2);
      if (shape === "dome") {
        const solid = pi.mul(2).mul(new D(1).minus(theta.cos()));
        t = ro.sub(ri);
        area = solid.mul(ri.add(ro).div(2).pow(2));
        volume = solid.mul(ro.pow(3).sub(ri.pow(3))).div(3);
        height = area.div(length);
        formula = "2π(1−cos θ)(R³−r³)/3";
      } else {
        height = shape === "curve" ? L(p.height) : ro.sub(ri);
        t = shape === "curve" ? ro.sub(ri) : L(p.thick);
        area = length.mul(height);
        volume = area.mul(t);
        formula = "θ(R+r)/2 × H × t";
      }
      other = height;
    } else {
      length = L(p.length);
      height = L(p.height);
      t = L(p.thick);
      other =
        shape === "triangle"
          ? zero()
          : shape === "slope"
            ? L(p.endHeight, true)
            : height;
      if (shape === "incline")
        height = other = height.pow(2).add(L(p.lean).pow(2)).sqrt();
      const endT = shape === "slope" ? L(p.endThick) : t;
      area = length.mul(height.add(other)).div(2);
      volume = length
        .mul(
          height
            .mul(t)
            .add(height.add(other).mul(t.add(endT)))
            .add(other.mul(endT)),
        )
        .div(6);
      formula =
        shape === "slope" ? "L/6 × (H₁t₁ + 4Hₘtₘ + H₂t₂)" : "L × (H₁+H₂)/2 × t";
    }
    const ring: Point[] = [
      [0, 0],
      [length.toNumber(), 0],
      ...(other.gt(0) ? [point(length, other)] : []),
      [0, height.toNumber()],
    ];
    const hs = w.holes.filter((h) => h.part === p.id);
    check(
      !hs.length ||
        (shape !== "dome" && (shape !== "slope" || L(p.endThick).eq(t))),
      "قسّم الجزء متغير السمك أو القبة إلى قطاعات قبل إدخال الفتحات أو استخدم الصافي المباشر",
    );
    const holes = hs.map((h) => opening(h, L, t));
    const projected = union(holes, ring);
    const depths = [
      ...new Set(holes.flatMap((h) => [h.offset.toFixed(), h.end.toFixed()])),
    ]
      .map((x) => new D(x))
      .sort((x, y) => x.cmp(y));
    let removed = zero();
    for (const [j, b] of depths.entries()) {
      if (!j) continue;
      const start = depths[j - 1]!;
      const active = holes.filter((h) => h.offset.lte(start) && h.end.gte(b));
      const A =
        active.length === holes.length ? projected : union(active, ring);
      const depth =
        shape === "curve"
          ? L(p.inner, true)
              .add(b.add(start).div(2))
              .mul(2)
              .div(L(p.inner, true).add(L(p.outer)))
              .mul(b.sub(start))
          : b.sub(start);
      removed = removed.add(A.mul(depth));
    }
    const face = holes.filter((h) => h.offset.isZero());
    const deduction =
      face.length === holes.length ? projected : union(face, ring);
    check(
      volume.gte(removed) && area.gte(deduction),
      "تجاوز الخصم حدود البناء",
    );
    return {
      key: p.id,
      i,
      layer,
      shape,
      length,
      height,
      other,
      t,
      ring,
      holes,
      area,
      volume,
      projected,
      deduction,
      netArea: area.sub(deduction),
      netVolume: volume.sub(removed),
      formula,
    };
  });
  const layers = [...new Set(parts.map((p) => p.layer))].map((layer) => {
    const rows = parts.filter((p) => p.layer === layer);
    return {
      layer,
      volume: sum(rows.map((p) => p.netVolume)).mul(n),
      area: sum(rows.map((p) => p.netArea)).mul(n),
    };
  });
  const volume = sum(layers.map((l) => l.volume)),
    grossVolume = sum(parts.map((p) => p.volume)).mul(n);
  const face =
    byArea && layers.length > 1
      ? parts.filter((p) => p.layer === a.faceLayer)
      : parts;
  check(face.length, "حدد طبقة مرجع قياس المساحة دون تكرار الوجه");
  const grossArea = sum(face.map((p) => p.area)).mul(n),
    area = sum(face.map((p) => p.netArea)).mul(n);
  if (a.cavity) L(a.cavity, true);
  return {
    gross: byArea ? grossArea : grossVolume,
    net: byArea ? area : volume,
    area,
    grossArea,
    volume,
    grossVolume,
    openingArea: sum(face.map((p) => p.projected)).mul(n),
    parts,
    layers,
    trace: parts.map(
      (p) =>
        "#" +
        (p.i + 1) +
        " · " +
        p.formula +
        " · L=" +
        p.length.toSignificantDigits(10) +
        " · " +
        p.volume.toSignificantDigits(10) +
        " − " +
        p.volume.sub(p.netVolume).toSignificantDigits(10) +
        " = " +
        p.netVolume.toSignificantDigits(10) +
        " م³ × " +
        n,
    ),
  };
}
