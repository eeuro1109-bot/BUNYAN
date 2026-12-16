import clip, { type Pair, type MultiPolygon } from "polygon-clipping";
import {
  D,
  num,
  sum,
  fmt,
  row,
  requireValue as check,
  type Num,
} from "./common.ts";
import { area, clippedArea } from "./geometry.ts";
import { soilTrips } from "./topsoil.ts";
import { footing } from "./footing.ts";
import { raftExcavation } from "./raft.ts";
import { cut, volume, type Cell } from "./solids.ts";
import {
  fillZone,
  solid,
  remove,
  fillBalance,
  type FillMaterial,
} from "./backfill.ts";

export const upperLayer = () => ({ kind: "finish", name: "", thickness: "" });
export const floorBand = () => ({ material: "", thickness: "", occupied: "" });
export const floorZone = () => ({
  id: "",
  shape: "box",
  x: "",
  y: "",
  length: "",
  width: "",
  boundary: "",
  area: "",
  excluded: "",
  confirmed: false,
  finished: "",
  existing: "",
  longitudinal: "",
  transverse: "",
  heightInput: "",
  byHeight: false,
  surface: "constant",
  mesh: "",
  upper: [] as ReturnType<typeof upperLayer>[],
  bands: [floorBand()],
});
export const floorTest = () => ({
  material: "",
  kind: "grading",
  sample: "",
  result: "",
  min: "",
  max: "",
  reference: "",
});
export type FloorZone = ReturnType<typeof floorZone>;
export type FloorTest = ReturnType<typeof floorTest>;
const signed = (s: string) => num(s, true, true);
const zero = new D(0);
const total = (cells: Cell[]) => sum(cells.map((c) => new D(volume(c))));
function polygon(text: string) {
  return area({
    ...row("floor"),
    shape: "polygon",
    points: text,
    confirmed: true,
  }).ring!;
}
const close = (r: Pair[]): MultiPolygon => [[[...r, r[0]!]]];
function plane(z: Num) {
  return {
    normal: [0, 0, 1] as [number, number, number],
    points: [[0, 0, +z] as [number, number, number]],
    kind: "other" as const,
  };
}
// Work in a vertically sheared frame to retain constant vertical course
// thickness. Restore world coordinates before clipping occupied solids.
function gradeFrame(z: FloorZone) {
  if (z.shape === "direct" || (!z.longitudinal && !z.transverse)) return null;
  const [x0, y0] =
    z.shape === "box"
      ? [signed(z.x).toNumber(), signed(z.y).toNumber()]
      : polygon(z.boundary)[0]!;
  const dx = z.longitudinal ? signed(z.longitudinal).div(100) : zero,
    dy = z.transverse ? signed(z.transverse).div(100) : zero;
  const rise = (x: Num, y: Num) => x.minus(x0).mul(dx).add(y.minus(y0).mul(dy));
  const restore = (cell: Cell): Cell =>
    cell.map((face) => {
      const [a, b, c] = face.normal;
      const n = [a - c * dx.toNumber(), b - c * dy.toNumber(), c],
        mag = Math.hypot(...n);
      return {
        ...face,
        normal: [n[0]! / mag, n[1]! / mag, c / mag],
        points: face.points.map(([x, y, h]) => [
          x,
          y,
          h + (x - x0) * dx.toNumber() + (y - y0) * dy.toNumber(),
        ]),
      };
    });
  return { rise, restore };
}
function surveyZone(
  z: FloorZone,
  top: Num,
  frame: ReturnType<typeof gradeFrame>,
) {
  if (z.shape === "direct") {
    const gross = num(z.area),
      deduct = z.excluded ? num(z.excluded, true) : zero;
    check(
      z.confirmed && deduct.lte(gross),
      "أكّد الحصر اليدوي وتحقق من المساحة المستقطعة",
      "Confirm the manual survey and check area deductions",
    );
    const net = gross.minus(deduct),
      delta = top.minus(signed(z.existing));
    return {
      gross,
      net,
      plan: [] as MultiPolygon,
      original: [] as Cell[],
      cut: net.mul(D.max(0, delta.negated())),
      height: D.max(0, delta),
      trace: [] as string[],
      cutCells: [] as Cell[],
    };
  }
  let boundary = z.boundary;
  if (z.shape === "box") {
    const x = signed(z.x),
      y = signed(z.y),
      a = x.add(num(z.length)),
      b = y.add(num(z.width));
    boundary = [
      [x, y],
      [a, y],
      [a, b],
      [x, b],
    ]
      .map((p) => p.map((q) => q!.toFixed()).join(" "))
      .join(";");
  }
  const ring = polygon(boundary),
    outer = close(ring);
  let plan = outer;
  if (z.excluded.trim())
    for (const line of z.excluded.trim().split(/\n+/))
      plan = clip.difference(plan, close(polygon(line)));
  const varying = frame && z.surface === "constant" && !z.byHeight;
  const surface = varying ? "grid" : z.surface;
  let input = z.mesh;
  if (varying) {
    const xs = ring.map((p) => p[0]),
      ys = ring.map((p) => p[1]);
    const a = Math.min(...xs),
      b = Math.max(...xs),
      c = Math.min(...ys),
      d = Math.max(...ys);
    input = [
      [a, c],
      [b, c],
      [b, d],
      [a, d],
    ]
      .map((p) => p.join(" ") + " " + z.existing)
      .join(";");
  }
  const mesh =
    surface === "constant"
      ? ""
      : input
          .trim()
          .split(/\n+/)
          .map((line) =>
            line
              .split(";")
              .map((p) => {
                const v = p.trim().split(/[\s,،]+/);
                check(
                  v.length === 3,
                  "أدخل X Y ومنسوب الأرض لكل رأس",
                  "Enter X Y existing elevation per vertex",
                );
                const bottom = frame
                  ? signed(v[2]!)
                      .minus(frame.rise(signed(v[0]!), signed(v[1]!)))
                      .toFixed()
                  : v[2];
                return [v[0], v[1], top.toFixed(), bottom].join(" ");
              })
              .join(";"),
          )
          .join("\n");
  // The cut side of the common survey model is positive fill here.
  const model = raftExcavation(
    [
      {
        ...footing(z.id),
        raftType: "bulk",
        outline: "polygon",
        projected: true,
        boundary,
        surface,
        mesh,
        ground: top.toFixed(),
        bottom: z.existing,
        byLevel: true,
      },
    ],
    true,
    [],
    [],
    [],
    { exclusions: z.excluded, prior: [] },
  );
  const original = model.netCells;
  const height =
    surface === "constant"
      ? D.max(0, top.minus(signed(z.existing)))
      : D.max(
          0,
          top.minus(
            original.reduce(
              (low, c) =>
                c.reduce(
                  (v, f) => f.points.reduce((k, p) => Math.min(k, p[2]), v),
                  low,
                ),
              +top,
            ),
          ),
        );
  return {
    gross: clippedArea(outer),
    net: clippedArea(plan),
    plan,
    original,
    cut: model.fill,
    height,
    trace: surface === "constant" ? [] : model.zones[0]!.trace,
    cutCells: model.fillCells,
  };
}
export function floorGeometry(
  zones: FloorZone[],
  elements: Parameters<typeof solid>[0][],
  saved: Cell[] = [],
) {
  const plans: MultiPolygon[] = [],
    masks = elements.map(solid);
  check(
    zones.length &&
      new Set(zones.map((z) => z.id.trim())).size === zones.length,
    "معرّفات المناطق متكررة",
    "Duplicate floor zones",
  );
  const floors = zones.map((z) => {
    check(
      z.id.trim() && z.bands.length,
      "أدخل معرّف المنطقة وطبقات الردم",
      "Enter zone ID and fill layers",
    );
    const finished = signed(z.finished),
      upper = sum(z.upper.map((l) => num(l.thickness))),
      top = finished.minus(upper);
    const frame = gradeFrame(z);
    const survey = surveyZone(z, top, frame);
    if (frame) survey.cutCells = survey.cutCells.map(frame.restore);
    for (const plan of plans)
      check(
        !survey.plan.length ||
          clippedArea(clip.intersection(plan, survey.plan)).isZero(),
        "تداخل مناطق الأرضية. استخدم طبقات داخل المنطقة نفسها",
        "Overlapping floor zones. Stack layers in one zone",
      );
    if (survey.plan.length) plans.push(survey.plan);
    const direct = z.shape === "direct";
    let high = top;
    const bands = z.bands.map((band, i) => {
      const last = i === z.bands.length - 1,
        remaining = D.max(0, high.minus(top.minus(survey.height)));
      const h = last ? remaining : D.min(remaining, num(band.thickness)),
        low = high.minus(h);
      check(
        band.material.trim(),
        "حدد رمز المادة لكل طبقة",
        "Assign a material code to each layer",
      );
      const original = h.isZero()
        ? []
        : survey.original
            .map((c) => cut(cut(c, plane(high))[0], plane(low))[1])
            .filter((c) => volume(c) > 1e-10)
            .map((c) => (frame ? frame.restore(c) : c));
      const gross = direct ? survey.net.mul(h) : total(original);
      let cells = original;
      const deductions = masks.map((mask) => {
        const before = total(cells);
        cells = remove(cells, mask);
        return D.max(0, before.minus(total(cells)));
      });
      const manual =
        direct && band.occupied.trim()
          ? band.occupied
              .trim()
              .split(/[\s,،]+/)
              .map((s) => num(s, true))
          : [];
      const occupied = direct
        ? sum(manual)
        : D.max(0, gross.minus(total(cells)));
      check(
        occupied.lte(gross),
        "المشغول يتجاوز حجم الطبقة",
        "Occupied volume exceeds layer volume",
      );
      const net = gross.minus(occupied);
      for (const mask of saved)
        check(
          direct || net.minus(total(remove(cells, mask))).lte("1e-8"),
          "تداخل مع ردم مسجل في الجدول",
          "Overlaps previously booked backfill",
        );
      const result = {
        manual,
        area: survey.net,
        direct,
        z: {
          ...fillZone(),
          id: z.id + " / " + (i + 1),
          material: band.material,
        },
        low,
        high,
        h,
        gross,
        occupied,
        net,
        original,
        cells,
        deductions: direct ? [] : deductions,
      };
      high = low;
      return result;
    });
    const trace = [
      "A = " +
        fmt(survey.gross) +
        " − " +
        fmt(survey.gross.minus(survey.net)) +
        " = " +
        fmt(survey.net) +
        " m²",
      "Z = " + fmt(finished) + " − " + fmt(upper) + " = " + fmt(top) + " m",
    ];
    if (frame)
      trace.push(
        "ΔZ = ΔX × " +
          (z.longitudinal || "0") +
          "/100 + ΔY × " +
          (z.transverse || "0") +
          "/100",
      );
    if (direct || (z.surface === "constant" && (!frame || z.byHeight)))
      trace.push(
        "H = max(0, " +
          fmt(top) +
          " − " +
          z.existing +
          ") = " +
          fmt(survey.height) +
          " m",
        "V = " +
          fmt(survey.net) +
          " × " +
          fmt(survey.height) +
          " = " +
          fmt(survey.net.mul(survey.height)) +
          " m³",
      );
    return {
      z,
      finished,
      top,
      bands,
      ...survey,
      trace: [...trace, ...survey.trace],
    };
  });
  const rows = floors.flatMap((v) => v.bands);
  return {
    masks,
    floors,
    rows,
    cells: rows.flatMap((r) => r.cells),
    gross: sum(rows.map((r) => r.gross)),
    net: sum(rows.map((r) => r.net)),
    occupied: sum(rows.map((r) => r.occupied)),
    cut: sum(floors.map((v) => v.cut)),
  };
}
export type FloorGeometry = ReturnType<typeof floorGeometry>;
export function floorChecks(tests: FloorTest[], materials: FillMaterial[]) {
  return tests.map((test) => {
    const value = num(test.result, true),
      low = test.min ? num(test.min, true) : null,
      high = test.max ? num(test.max, true) : null;
    check(
      materials.some((m) => m.id.trim() === test.material.trim()) &&
        test.sample.trim() &&
        (!low || !high || low.lte(high)),
      "تحقق من المادة والعينة وحدود الفحص",
      "Check test material, sample and limits",
    );
    if (test.kind === "density")
      check(value.gt(0), "الكثافة موجبة", "Density must be positive");
    if (
      [
        "grading",
        "organic",
        "salts",
        "sulfate",
        "gypsum",
        "la",
        "deleterious",
      ].includes(test.kind)
    )
      check(
        [value, low, high].every((v) => !v || v.lte(100)),
        "النسبة لا تتجاوز 100%",
        "Percentage cannot exceed 100%",
      );
    const passed =
      test.reference.trim() && (low || high)
        ? (!low || value.gte(low)) && (!high || value.lte(high))
        : null;
    return { ...test, passed };
  });
}
export function floorBalance(g: FloorGeometry, materials: FillMaterial[]) {
  const codes = g.rows.map((r) => r.z.material.trim());
  check(
    new Set(codes).size === codes.length,
    "خصص رمز دفعة مستقلاً لكل طبقة ومنطقة لمنع تكرار المتاح",
    "Use a separate lot ID per zone and layer to avoid reusing available stock",
  );
  return fillBalance(
    g,
    materials.map((m) => ({ ...m, reuse: m.available ? "100" : "" })),
  ).map((r) => {
    const band = g.rows.find((b) => b.z.material.trim() === r.m.id.trim())!;
    const lift = r.lifts[0]!;
    if (band.manual.length > 1) {
      check(
        band.manual.every((d, i) =>
          d.lte(
            band.area.mul(i === band.manual.length - 1 ? lift.last : lift.lift),
          ),
        ),
        "استقطاع يتجاوز حجم طبقة التنفيذ",
        "Deduction exceeds lift volume",
      );
      check(
        lift.count.eq(band.manual.length),
        "أدخل استقطاعاً لكل طبقة تنفيذية بالترتيب",
        "Enter one deduction per lift in order",
      );
    }
    return r;
  });
}

// Lift boundaries follow the local base, including where a course pinches out.
// Offset all lower half-spaces before subtracting occupied solids.
export function floorLifts(
  g: FloorGeometry,
  r: ReturnType<typeof fillBalance>[number],
) {
  const band = g.rows.find((b) => b.z.material.trim() === r.m.id.trim())!;
  const { count, lift } = r.lifts[0]!;
  check(
    count.lte(1000),
    "قسّم الدفعة لعرض تفاصيل أكثر من 1000 طبقة",
    "Split the lot to detail more than 1000 lifts",
  );
  check(
    !band.direct || band.occupied.isZero() || count.eq(band.manual.length),
    "لفصل الطبقات أدخل المشغول لكل طبقة من الأسفل بما فيه الصفر",
    "To split lifts, enter occupancy for each lift from bottom up, including zeros",
  );
  let remaining = band.net,
    stock = r.reusable;
  return Array.from({ length: +count }, (_, i) => {
    const depth = lift.mul(i + 1);
    let next = zero;
    if (i + 1 < +count) {
      if (band.direct)
        next = band.area
          .mul(band.h.minus(depth))
          .minus(sum(band.manual.slice(i + 1)));
      else {
        const above = band.original
          .map((c) => {
            let cell = c;
            for (const face of c)
              if (face.normal[2] < -1e-10) {
                const [x, y, z] = face.points[0]!;
                cell = cut(cell, {
                  ...face,
                  points: [[x, y, z + depth.toNumber()]],
                })[0];
              }
            return cell;
          })
          .filter((c) => c.length);
        next = total(g.masks.reduce((cells, m) => remove(cells, m), above));
      }
    }
    check(
      next.gte("-1e-8") && next.minus(remaining).lte("1e-8"),
      "استقطاع يتجاوز حجم طبقة التنفيذ",
      "Deduction exceeds lift volume",
    );
    next = D.max(0, D.min(next, remaining));
    const v = remaining.minus(next);
    remaining = next;
    const mass = v.mul(r.m.compacted ? num(r.m.compacted) : r.target!),
      loose = mass.div(num(r.m.loose)),
      bank = mass.div(num(r.m.bank));
    const used = stock ? D.min(stock, mass) : null,
      imported = used ? mass.minus(used) : null;
    if (stock && used) stock = stock.minus(used);
    const cargo =
      r.m.haul === "import"
        ? imported
        : r.m.haul === "reuse"
          ? used
          : r.m.haul === "all"
            ? mass
            : null;
    const trips = cargo
      ? soilTrips(
          cargo.div(num(r.m.loose)),
          cargo.mul(num(r.m.haulMoisture, true).div(100).add(1)).div(1000),
          r.m.truck,
        ).trips
      : null;
    return {
      v,
      mass,
      loose,
      bank,
      imported,
      trips,
      water:
        r.waterVolume && r.mass.gt(0)
          ? r.waterVolume.mul(mass).div(r.mass)
          : null,
    };
  });
}
