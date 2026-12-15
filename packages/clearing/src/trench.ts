import {
  D,
  fmt,
  num,
  sum,
  metres,
  requireValue as check,
  type Num,
} from "./common.ts";
import type { Footing } from "./footing.ts";
import { stripFootings, type Prior } from "./strip.ts";
const zero = new D(0);
const signed = (s: string) => num(s, true, true);
const parse = (s: string, n: number) =>
  s
    .trim()
    .split(/\n+/)
    .map((line) => {
      const a = line.trim().split(/[\s,،]+/);
      check(a.length === n, "تحقق من أعمدة المحطة", "Check station columns");
      return a.map(signed);
    });
const coord = (n: Num) => n.toDecimalPlaces(15).toFixed();
const line = (a: Num[]) => a.map(coord).join(" ");
function chamber(f: Footing) {
  const x = signed(f.cx),
    y = signed(f.cy),
    half = num(f.length).div(2);
  num(f.width);
  return {
    ...f,
    shape: "vertical",
    variable: false,
    closed: false,
    midpoint: false,
    work: ["0", "0"],
    locations: [line([x.minus(half), y]), line([x.plus(half), y])].join("\n"),
  };
}
function alignment(f: Footing) {
  const p = f.pipeline;
  check(
    p.pipes.length > 0 && ["mm", "cm", "m"].includes(p.unit),
    "حدد الأنابيب والوحدات",
    "Choose pipes and units",
  );
  const convert = (s: string) =>
    num(s, true).isZero() ? zero : metres(s, p.unit);
  const pipes = p.pipes.map((r, i) => {
    const d = metres(r.diameter, p.unit),
      wall = metres(r.wall, p.unit);
    check(
      wall.mul(2).lt(d),
      "سماكة الجدار لا تترك قطراً داخلياً موجباً",
      "Wall leaves no positive bore",
    );
    return { d, wall, gap: i ? convert(r.gap) : zero };
  });
  const span = sum(pipes.map((r) => r.d.plus(r.gap)));
  const bedding = convert(p.bedding),
    wall = pipes[0]!.wall;
  const left = p.manualWidth ? zero : num(f.work[0]!, true),
    right = p.manualWidth ? zero : num(f.work[1]!, true);
  const width = p.manualWidth ? num(f.width) : span.plus(left).plus(right);
  check(
    width.gte(span),
    "العرض أقل من عرض صف الأنابيب",
    "Width cannot contain the pipe row",
  );
  const variable = p.mode === "survey",
    varying = variable && f.varyingWidth;
  const fields = varying ? 3 : 2;
  function endpoints() {
    const x = signed(f.cx),
      y = signed(f.cy),
      length = num(f.length);
    const angle = signed(p.bearing);
    check(
      angle.gte(0) && angle.lt(360),
      "الاتجاه من صفر إلى أقل من 360",
      "Bearing must be in [0,360)",
    );
    const radians = angle.mul(D.acos(-1)).div(180);
    const start = signed(f.bottom),
      end = p.useGrade
        ? start.minus(length.mul(signed(p.grade)).div(100))
        : signed(p.endInvert);
    return [
      [x, y, signed(f.ground), start],
      [
        x.plus(length.mul(radians.cos())),
        y.plus(length.mul(radians.sin())),
        signed(p.endGround),
        end,
      ],
    ];
  }
  const coords = variable ? parse(f.locations, fields + 2) : endpoints();
  check(
    coords.length >= 2 && coords.length <= 200,
    "يلزم من محطتين إلى 200 محطة",
    "Use 2–200 stations",
  );
  const mids = f.midpoint ? parse(f.midpoints, fields) : null;
  check(
    !mids || mids.length === coords.length - 1,
    "أدخل مقطعاً وسطياً لكل وصلة",
    "One midpoint per segment required",
  );
  function station(values: Num[], chainage: Num) {
    const ground = values[0]!,
      invert = values[1]!,
      base = values[2] ?? width;
    check(
      base.gte(width),
      "عرض المحطة لا يستوعب الحد المدخل",
      "Station width below specified width",
    );
    const outside = invert.minus(wall),
      bottom = outside.minus(bedding);
    const depth = ground.minus(bottom);
    const levels = pipes.map((r) => {
      const crown = outside.plus(r.d),
        cover = ground.minus(crown);
      check(
        cover.gte(0),
        "تاج الأنبوب أعلى من سطح الأرض",
        "External crown above grade",
      );
      return { invert: outside.plus(r.wall), crown, cover };
    });
    check(depth.gt(0), "عمق غير موجب", "Nonpositive depth");
    return {
      ground,
      invert,
      bottom,
      depth,
      chainage,
      levels,
      base,
      values: [ground, bottom, base.minus(left).minus(right)],
    };
  }
  let chainage = zero;
  const points = coords.map((r, i) => {
    if (i) {
      const last = coords[i - 1]!;
      const len = variable
        ? r[0]!.minus(last[0]!).pow(2).plus(r[1]!.minus(last[1]!).pow(2)).sqrt()
        : num(f.length);
      check(
        len.gt(0),
        "المحطات المتجاورة متطابقة",
        "Coincident adjacent stations",
      );
      chainage = chainage.plus(len);
    }
    return station(r.slice(2), chainage);
  });
  const middle =
    mids?.map((r, i) =>
      station(r, points[i]!.chainage.plus(points[i + 1]!.chainage).div(2)),
    ) ?? [];
  const profile = points.flatMap((s, i) => (middle[i] ? [s, middle[i]!] : [s]));
  const grades = profile.slice(1).map((b, i) => {
    const a = profile[i]!,
      l = b.chainage.minus(a.chainage),
      ratio = a.invert.minus(b.invert).div(l);
    return {
      a,
      b,
      l,
      ratio,
      trace:
        "i = (" +
        fmt(a.invert) +
        " − " +
        fmt(b.invert) +
        ") / " +
        fmt(l) +
        " = " +
        fmt(ratio) +
        " = " +
        fmt(ratio.mul(100)) +
        "%",
    };
  });
  const form = {
    ...f,
    byLevel: true,
    variable: true,
    varyingWidth: true,
    closed: false,
    work: [left.toFixed(), right.toFixed()],
    locations: coords
      .map((r, i) => line([...r.slice(0, 2), ...points[i]!.values]))
      .join("\n"),
    midpoints: middle.map((s) => line(s.values)).join("\n"),
  };
  return {
    id: f.id,
    form,
    pipes,
    span,
    width,
    left,
    right,
    bedding,
    wall,
    profile,
    grades,
    chainage,
    grade: points[0]!.invert.minus(points.at(-1)!.invert).div(chainage),
  };
}
export function trenchExcavation(forms: Footing[], previous: Prior[]) {
  const routes = forms
    .filter((f) => f.pipeline.kind === "route")
    .map(alignment);
  check(routes.length, "يلزم مسار أنابيب", "Add a pipe route");
  const prepared = [
    ...routes.map((r) => r.form),
    ...forms.filter((f) => f.pipeline.kind !== "route").map(chamber),
  ];
  const result = stripFootings(prepared, true, false, [], { previous });
  const known = result.water.filter((w) => w.below !== null);
  return {
    ...result,
    routes,
    prepared,
    above: known.length ? sum(known.map((w) => w.above!)) : null,
    below: known.length ? sum(known.map((w) => w.below!)) : null,
    unknown: sum(result.water.map((w) => w.unknown)),
    length: sum(routes.map((r) => r.chainage)),
  };
}
