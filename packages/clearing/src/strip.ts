import { D, num, sum, fmt, requireValue as check, type Num } from "./common.ts";
import { model, type Footing } from "./footing.ts";
import {
  loft,
  adjacent,
  cut,
  subtract,
  volume,
  exposed,
  type Cell,
  type P,
} from "./solids.ts";
const zero = new D(0);
const signed = (v: string) => num(v, true, true);
const values = (text: string) =>
  text
    .trim()
    .split(/\n+/)
    .map((line) =>
      line
        .trim()
        .split(/[\s,،]+/)
        .map(signed),
    );
const mean = (a: Num, b: Num) => a.plus(b).div(2);
type Point = { x: Num; y: Num };
function section(f: Footing, p: Point, data: Num[], mapped: boolean) {
  const v = {
    ...f,
    count: "1",
    length: "1",
    leanL: "1",
    work: [...f.work.slice(0, 2), "0", "0"],
    slopes: [...f.slopes.slice(0, 2), "0:1", "0:1"],
  };
  if (f.variable) {
    v.ground = data[0]!.toFixed();
    if (f.byLevel) v.bottom = data[1]!.toFixed();
    else v.depth = data[1]!.toFixed();
    if (f.varyingWidth) v.width = data[2]!.toFixed();
  }
  if (mapped) signed(v.ground);
  const h = (
    v.byLevel ? signed(v.ground).minus(signed(v.bottom)) : num(v.depth)
  ).minus(v.strip ? num(v.strip, true) : zero);
  check(h.gt(0), "عمق صافٍ غير موجب", "Nonpositive net depth");
  if (f.shape === "steps") {
    const steps = values(f.steps);
    let rise = zero;
    v.steps = steps
      .map((r, i) => {
        check(
          r.length === 3,
          "أدخل ارتفاع الدرجة وتوسعتين",
          "Enter rise and two offsets",
        );
        if (f.variable && i === steps.length - 1 && r[0]!.isZero())
          r[0] = h.minus(rise);
        rise = rise.plus(r[0]!);
        return r.map((x) => x.toFixed()).join(" ") + " 0 0";
      })
      .join("\n");
  }
  let depth = h;
  v.layers = f.layers.map((r, i) => {
    const thickness =
      i === f.layers.length - 1 && !r.thickness ? depth : num(r.thickness);
    depth = depth.minus(thickness);
    return { ...r, thickness: thickness.toFixed() };
  });
  // Use a one-metre longitudinal slice. The isolated model's left/right
  // dimension is the transverse axis here.
  v.length = v.width;
  v.leanL = v.leanW;
  v.width = v.leanW = "1";
  const m = model(v, false);
  return {
    ...p,
    m,
    area: m.volume,
    areas: v.layers.map((_, i) =>
      sum(
        m.detail.filter((d) => d.material === v.layers[i]).map((d) => d.volume),
      ),
    ),
  };
}
type Section = ReturnType<typeof section>;
function route(f: Footing, mapped: boolean) {
  const cols = f.variable ? (f.varyingWidth ? 3 : 2) : 0;
  const input = mapped
    ? values(f.locations)
    : [
        [zero, zero],
        [num(f.length), zero],
      ];
  check(
    input.length >= (mapped && f.closed ? 3 : 2) &&
      input.every((r) => r.length === 2 + cols),
    "تحقق من عدد المحطات وحقولها",
    "Check station count and columns",
  );
  check(
    input.length <= 200,
    "الحد 200 محطة لكل مسار",
    "Limit 200 stations per route",
  );
  const stations = input.map(([x, y, ...d]) =>
    section(f, { x: x!, y: y! }, d, mapped),
  );
  if (mapped && f.closed) stations.push(stations[0]!);
  const mids = f.variable && f.midpoint ? values(f.midpoints) : null;
  check(
    !mids ||
      (mids.length === stations.length - 1 &&
        mids.every((r) => r.length === cols)),
    "أدخل مقطعاً وسطياً لكل وصلة",
    "Supply one midsection per segment",
  );
  return stations.slice(1).map((b, i) => {
    const a = stations[i]!;
    const dx = b.x.minus(a.x),
      dy = b.y.minus(a.y),
      length = dx.pow(2).add(dy.pow(2)).sqrt();
    check(
      length.gt(0),
      "محطتان متتاليتان متطابقتان",
      "Repeated consecutive station",
    );
    const mid = mids
      ? section(f, { x: mean(a.x, b.x), y: mean(a.y, b.y) }, mids[i]!, mapped)
      : null;
    const integrate = (get: (s: Section) => Num) =>
      length
        .mul(
          get(a)
            .plus(get(b))
            .plus(mid ? get(mid).mul(4) : zero),
        )
        .div(mid ? 6 : 2);
    const estimate = integrate((s) => s.area);
    const layers = f.layers.map((r, j) => ({
      key: f.id + " / " + (j + 1),
      r,
      estimate: integrate((s) => s.areas[j]!),
    }));
    const side = integrate((s) =>
      s.m.side.minus(s.m.faces[2]!).minus(s.m.faces[3]!),
    );
    const formula =
      fmt(length) +
      " × (" +
      fmt(a.area) +
      (mid ? " + 4 × " + fmt(mid.area) : "") +
      " + " +
      fmt(b.area) +
      ") / " +
      (mid ? 6 : 2) +
      " = " +
      fmt(estimate);
    return {
      f,
      a,
      b,
      mid,
      id: f.id + " · " + (i + 1),
      length,
      estimate,
      side,
      layers,
      formula,
      nx: dy.neg().div(length).toNumber(),
      ny: dx.div(length).toNumber(),
    };
  });
}
type Leg = ReturnType<typeof route>[number];
type Piece = { cell: Cell; key: string };
function cells(leg: Leg, a: Section, b: Section, origin: P) {
  const { nx, ny } = leg;
  const xyz = (s: Section, offset: Num, z: Num): P => [
    s.x.toNumber() - origin[0] + nx * offset.toNumber(),
    s.y.toNumber() - origin[1] + ny * offset.toNumber(),
    s.m.bottom.plus(z).toNumber() - origin[2],
  ];
  function ring(s: Section, i: number) {
    const band = s.m.segments[i]!;
    return [
      xyz(s, band.base[0]!, band.low),
      xyz(s, band.base[1]!.neg(), band.low),
      xyz(s, band.top[1]!.neg(), band.high),
      xyz(s, band.top[0]!, band.high),
    ];
  }
  const parts: Piece[] = [];
  const length = Math.hypot(
    b.x.minus(a.x).toNumber(),
    b.y.minus(a.y).toNumber(),
  );
  const grade = b.m.ground.minus(a.m.ground).toNumber() / length;
  const mag = Math.hypot(1, grade);
  for (let i = 0; i < a.m.segments.length; i++) {
    let rest = loft(ring(a, i), ring(b, i), a === leg.a, b === leg.b);
    let depth = zero;
    for (const [j, l] of leg.layers.entries()) {
      if (!rest.length) break;
      if (j === leg.layers.length - 1) {
        parts.push({ cell: rest, key: l.key });
        break;
      }
      depth = depth.add(num(l.r.thickness));
      const [below, above] = cut(rest, {
        normal: [(-grade * ny) / mag, (grade * nx) / mag, 1 / mag],
        kind: "other",
        points: [xyz(a, zero, a.m.h.minus(depth))],
      });
      if (above.length) parts.push({ cell: above, key: l.key });
      rest = below;
    }
  }
  return parts;
}
export type Prior = { forms: Footing[]; mapped: boolean };
function isolated(prior: Prior[], origin: P) {
  const masks: Cell[] = [];
  for (const group of prior)
    for (const f of group.forms) {
      const m = model(f, true);
      for (const [x, y] of m.places)
        for (const seg of m.segments) {
          function ring(b: Num[], z: Num) {
            const p = (i: number, j: number): P => [
              x!.plus(b[i]!.mul(i === 0 ? -1 : 1)).toNumber() - origin[0],
              y!.plus(b[j]!.mul(j === 2 ? -1 : 1)).toNumber() - origin[1],
              m.bottom.add(z).toNumber() - origin[2],
            ];
            return [p(0, 2), p(1, 2), p(1, 3), p(0, 3)];
          }
          masks.push(loft(ring(seg.base, seg.low), ring(seg.top, seg.high)));
        }
    }
  return masks;
}
export function priorCells(pits: Prior[], strips: Prior[], origin: P) {
  const masks = isolated(
    pits.filter((p) => p.mapped),
    origin,
  );
  for (const group of strips.filter((p) => p.mapped))
    for (const f of group.forms)
      for (const l of route(f, true)) {
        const blocks = l.mid
          ? [...cells(l, l.a, l.mid, origin), ...cells(l, l.mid, l.b, origin)]
          : cells(l, l.a, l.b, origin);
        masks.push(...blocks.map((b) => b.cell));
      }
  return masks;
}
export function stripFootings(
  forms: Footing[],
  mapped: boolean,
  confirmed: boolean,
  prior: Prior[],
  trench?: { previous: Prior[] },
) {
  check(
    forms.length &&
      forms.every((f) => f.id && f.id.trim() === f.id) &&
      new Set(forms.map((f) => f.id)).size === forms.length,
    "معرفات المسارات يجب أن تكون فريدة",
    "Unique route IDs required",
  );
  check(
    confirmed ||
      (mapped && prior.every((p) => p.mapped)) ||
      (!mapped && forms.length === 1 && !prior.length),
    "أكد انفصال المسارات غير المحددة مكانياً",
    "Confirm that unmapped routes and pits are separate",
  );
  const legs = forms.flatMap((f) => route(f, mapped));
  const start = legs[0]!.a;
  const origin: P = [
    start.x.toNumber(),
    start.y.toNumber(),
    start.m.bottom.toNumber(),
  ];
  const masks = mapped
    ? isolated(
        prior.filter((p) => p.mapped),
        origin,
      )
    : [];
  if (trench) masks.push(...priorCells([], trench.previous, origin));
  const parts = mapped
    ? legs.flatMap((l) =>
        l.mid
          ? [...cells(l, l.a, l.mid, origin), ...cells(l, l.mid, l.b, origin)]
          : cells(l, l.a, l.b, origin),
      )
    : [];
  check(
    parts.length + masks.length <= 400,
    "الحد 400 خلية مكانية",
    "Maximum 400 spatial cells",
  );
  const estimates = new Map<string, Num>(),
    net = new Map<string, number>();
  const methods = new Map(
    legs.flatMap((l) => l.layers.map((x) => [x.key, l.f.method] as const)),
  );
  const materials = new Map(
    legs.flatMap((l) => l.layers.map((x) => [x.key, x.r] as const)),
  );
  for (const l of legs)
    for (const layer of l.layers)
      estimates.set(
        layer.key,
        (estimates.get(layer.key) ?? zero).plus(layer.estimate),
      );
  let sides = 0,
    ends = 0,
    isolatedCut = 0,
    shared = 0,
    solid = 0;
  const waterLevels = new Map(
    legs.flatMap((l) =>
      l.layers.map((layer) => [layer.key, l.f.water] as const),
    ),
  );
  const submerged = new Map<string, number>();
  const blockers = [...masks, ...parts.map((p) => p.cell)];
  for (const [i, p] of parts.entries()) {
    const index = i + masks.length;
    const others = blockers.flatMap((cell, j) =>
      j !== index && adjacent(p.cell, cell)
        ? [{ cell, prior: j < index, j }]
        : [],
    );
    const gross = volume(p.cell);
    solid += gross;
    let pieces = [p.cell];
    // Earlier strip cells own shared space. Deduct prior pits only from
    // the remaining pieces, so triple intersections are charged once.
    for (const other of others.filter((o) => o.prior).reverse()) {
      const before = pieces.reduce((v, c) => v + volume(c), 0);
      pieces = pieces.flatMap((c) => subtract(c, other.cell));
      const lost = before - pieces.reduce((v, c) => v + volume(c), 0);
      if (lost > 1e-9) {
        if (other.j < masks.length) isolatedCut += lost;
        else {
          const r = materials.get(p.key)!,
            s = materials.get(parts[other.j - masks.length]!.key)!;
          check(
            r.kind === s.kind &&
              r.name === s.name &&
              r.density === s.density &&
              r.swell === s.swell,
            "وحّد نوع وخصائص المادة عند التقاطع",
            "Reconcile material properties at intersections",
          );
          shared += lost;
        }
      }
    }
    const level = waterLevels.get(p.key);
    if (trench && level) {
      const z = signed(level).toNumber() - origin[2];
      const wet = pieces.reduce(
        (v, c) =>
          v +
          volume(
            cut(c, {
              points: [[0, 0, z]],
              normal: [0, 0, 1],
              kind: "other",
            })[0],
          ),
        0,
      );
      submerged.set(p.key, (submerged.get(p.key) ?? 0) + wet);
    }
    net.set(
      p.key,
      (net.get(p.key) ?? 0) + pieces.reduce((v, c) => v + volume(c), 0),
    );
    for (const face of p.cell) {
      if (face.kind === "side") sides += exposed(face, others);
      if (
        face.kind === "end" &&
        legs.find((l) => l.layers.some((x) => x.key === p.key))!.f.ends
      )
        ends += exposed(face, others);
    }
  }
  const union = shared + isolatedCut > 0;
  const raw = union ? new D(solid) : sum(legs.map((l) => l.estimate));
  const layers = [...materials]
    .map(([key, r]) => {
      const bank = union ? new D(net.get(key) ?? 0) : estimates.get(key)!;
      return {
        key,
        r,
        bank,
        loose: r.swell ? bank.mul(num(r.swell, true).div(100).plus(1)) : null,
        tons: r.density ? bank.mul(num(r.density)).div(1000) : null,
      };
    })
    .filter((l) => l.bank.gt(0));
  const bank = sum(layers.map((l) => l.bank));
  const soil = sum(
    layers.filter((l) => l.r.kind === "soil").map((l) => l.bank),
  );
  // For end-area estimates, apply the clipped wet fraction to each
  // estimated stratum. Spatial unions already use measured solid volumes.
  const water = layers.map((l) => {
    const total = net.get(l.key) ?? 0;
    const below =
      submerged.has(l.key) && total > 0
        ? l.bank.mul(D.min(1, new D(submerged.get(l.key)!).div(total)))
        : null;
    return {
      key: l.key,
      below,
      above: below ? l.bank.minus(below) : null,
      unknown: below ? zero : l.bank,
    };
  });
  const manual = sum(
    layers
      .filter((l) => l.r.kind === "soil" && methods.get(l.key) === "manual")
      .map((l) => l.bank),
  );
  return {
    legs,
    water,
    bank,
    soil,
    manual,
    machine: soil.minus(manual),
    rock: bank.minus(soil),
    raw,
    union,
    shared: new D(shared),
    isolatedCut: new D(isolatedCut),
    overlap: new D(shared + isolatedCut),
    sides: mapped ? new D(sides) : sum(legs.map((l) => l.side)),
    ends: mapped
      ? new D(ends)
      : sum(legs.filter((l) => l.f.ends).map((l) => l.a.area.plus(l.b.area))),
    layers,
    loose: layers.every((l) => l.loose)
      ? sum(layers.map((l) => l.loose!))
      : null,
    tons: layers.every((l) => l.tons) ? sum(layers.map((l) => l.tons!)) : null,
  };
}
