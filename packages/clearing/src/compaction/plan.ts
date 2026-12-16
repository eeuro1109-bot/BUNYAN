import { D, num, sum, requireValue as check, type Num } from "../common.ts";
import { validatePayment, type Line } from "../contract.ts";
import {
  compactionBalance,
  liftLayout,
  looseThickness,
  positive,
  type SoilBalanceInput,
} from "./physics.ts";
import {
  compactionQuality,
  documented,
  type ProctorInput,
  type CompactionLimits,
  type Evidence,
  type FieldReading,
  type Acceptance,
} from "./laboratory.ts";

export type Roller = {
  id: string;
  type: string;
  width: string;
  overlap: string;
  speedKmh: string;
  efficiency: string;
  passes: string;
  basis: string;
};
export type RollerAssignment = {
  rollerId: string;
  area: string;
  passes?: string;
};
export type LayerWork = { layer: string; assignments: RollerAssignment[] };
export type CompactionPlan = {
  zone: string;
  lot: string;
  soil: string;
  classification: string;
  source: string;
  project: "roads" | "civil" | "other";
  references: Evidence[];
  balance: SoilBalanceInput;
  lift: string;
  lab: ProctorInput;
  limits: CompactionLimits;
  tests: FieldReading[];
  rollers: Roller[];
  work: LayerWork[];
};
export function rollerProduction(
  machine: Roller,
  area: Num,
  thickness: Num,
  passes = machine.passes,
) {
  const width = num(machine.width),
    overlap = num(machine.overlap, true),
    speed = num(machine.speedKmh);
  const eta = num(machine.efficiency),
    n = num(passes),
    effectiveWidth = width.minus(overlap);
  check(
    machine.id.trim() &&
      machine.type.trim() &&
      effectiveWidth.gt(0) &&
      eta.lte(1) &&
      n.isInteger() &&
      area.gt(0) &&
      thickness.gt(0),
    "تحقق من الحادلة والتداخل والكفاءة وعدد المرور الصحيح ومساحة التنفيذ",
    "Check roller, overlap, efficiency, whole passes and assigned area",
  );
  const areaRate = speed.mul(1000).mul(effectiveWidth).mul(eta).div(n);
  const volume = area.mul(thickness),
    volumeRate = areaRate.mul(thickness),
    hours = volume.div(volumeRate);
  return {
    rollerId: machine.id,
    area,
    volume,
    passes: n,
    effectiveWidth,
    areaRate,
    volumeRate,
    hours,
    trace: [
      "B effective = " +
        width +
        " − " +
        overlap +
        " = " +
        effectiveWidth +
        " m",
      "Q area = 1000 × " +
        speed +
        " × " +
        effectiveWidth +
        " × " +
        eta +
        " / " +
        n +
        " = " +
        areaRate +
        " m²/h",
      "Q volume = " +
        areaRate +
        " × " +
        thickness +
        " = " +
        volumeRate +
        " m³/h",
      "T = " + volume + " / " + volumeRate + " = " + hours + " h",
    ],
  };
}
function unique(ids: string[]) {
  check(
    ids.every((s) => s.trim() && s === s.trim()) &&
      new Set(ids).size === ids.length,
    "رمز مفقود أو مكرر",
    "Missing or duplicate ID",
  );
}
export function compactionPlan(p: CompactionPlan) {
  check(
    p.zone.trim() &&
      p.lot.trim() &&
      p.lot === p.lab.lot &&
      p.soil.trim() &&
      p.classification.trim() &&
      p.source.trim(),
    "أكمل المنطقة والدفعة وتصنيف التربة ومصدرها",
    "Complete zone, lot, soil classification and source",
  );
  const quality = compactionQuality(p.lab, p.limits, p.tests);
  const balance = compactionBalance(p.balance, quality.target);
  const { area, height, states } = balance;
  const lift = positive(p.lift);
  check(
    area && height && (lift || height.isZero()),
    "أدخل المساحة والارتفاع أو الحجم المحدول وسماكة التنفيذ",
    "Enter area and height or compacted volume, and lift thickness",
  );
  const { count, last } = lift
    ? liftLayout(height, lift)
    : { count: new D(0), last: new D(0) };
  check(
    count.lte(10000),
    "قسّم خطة التنفيذ إلى دفعات لا تتجاوز 10000 طبقة",
    "Split plans larger than 10000 lifts",
  );
  unique(p.rollers.map((r) => r.id));
  unique(p.work.map((r) => r.layer));
  unique(p.tests.map((t) => t.id));
  const machines = new Map(p.rollers.map((m) => [m.id, m]));
  for (const roller of p.rollers) {
    check(
      roller.basis.trim(),
      "وثق أساس عدد المرور وإعدادات الحادلة",
      "Record the basis for passes and roller settings",
    );
  }
  const work = new Map(p.work.map((w) => [w.layer, w.assignments]));
  const byLayer = new Map<string, typeof quality.tests>();
  for (const test of quality.tests) {
    const id = test.record.layer;
    check(
      /^[1-9]\d*$/.test(id) && count.gte(id),
      "اربط كل فحص برقم طبقة ضمن الخطة",
      "Assign each test to a numbered lift in the plan",
    );
    const group = byLayer.get(id) ?? [];
    group.push(test);
    byLayer.set(id, group);
  }
  for (const id of work.keys())
    check(
      /^[1-9]\d*$/.test(id) && count.gte(id),
      "رقم طبقة الحادلة خارج الخطة",
      "Roller lift outside plan",
    );
  const trace = [...balance.trace, ...quality.lab.trace];
  const assumptions = {
    constantDryMass: true,
    constantArea: true,
    settlementIncluded: false,
    passesDetermineAcceptance: false,
    parallelWithinLift: true,
    sequentialLifts: true,
  };
  if (lift) trace.push("N = ceil(" + height + " / " + lift + ") = " + count);
  if (count.gt(0))
    trace.push(
      "t last = " +
        height +
        " − (" +
        count +
        " − 1) × " +
        lift +
        " = " +
        last +
        " m",
    );
  const density = states.compacted.dry,
    loose = states.loose.dry;
  const layers = Array.from({ length: count.toNumber() }, (_, i) => {
    const id = String(i + 1),
      thickness = i + 1 === count.toNumber() ? last : lift!;
    const volume = area.mul(thickness),
      mass = density ? volume.mul(density) : null;
    const spread =
      density && loose ? looseThickness(thickness, density, loose) : null;
    const lower = lift!.mul(i),
      upper = lower.add(thickness);
    const assignments =
      work.get(id) ??
      (p.rollers.length === 1
        ? [{ rollerId: p.rollers[0]!.id, area: area.toFixed() }]
        : []);
    check(
      !p.rollers.length || assignments.length,
      "وزّع أعمال كل طبقة على المعدات المحددة",
      "Assign equipment to every lift",
    );
    unique(assignments.map((r) => r.rollerId));
    const production = assignments.map((a) => {
      const roller = machines.get(a.rollerId);
      check(roller, "الحادلة غير مسجلة", "Unknown roller");
      return rollerProduction(
        roller,
        num(a.area),
        thickness,
        a.passes || roller.passes,
      );
    });
    if (production.length)
      check(
        sum(production.map((r) => r.area)).eq(area),
        "وزّع مساحة الطبقة مرة واحدة بالكامل بين الحادلات",
        "Allocate each lift area exactly once across rollers",
      );
    const tests = byLayer.get(id) ?? [];
    const status: Acceptance = tests.some((r) => r.status === "fail")
      ? "fail"
      : tests.length && tests.every((r) => r.status === "pass")
        ? "pass"
        : "insufficient";
    const ratio = thickness.div(height);
    return {
      id,
      lower,
      upper,
      thickness,
      volume,
      mass,
      spread,
      looseVolume: spread?.mul(area) ?? null,
      water: balance.water?.water.mul(ratio) ?? null,
      waterVolume: balance.water?.waterVolume.mul(ratio) ?? null,
      tests,
      status,
      production,
      machineHours: production.length
        ? sum(production.map((r) => r.hours))
        : null,
      parallelHours: production.length
        ? production.reduce((v, r) => D.max(v, r.hours), new D(0))
        : null,
      trace: spread
        ? [
            "t loose = " +
              thickness +
              " × " +
              density +
              " / " +
              loose +
              " = " +
              spread +
              " m",
          ]
        : [],
    };
  });
  const status: Acceptance =
    quality.status === "fail"
      ? "fail"
      : layers.length && layers.every((l) => l.status === "pass")
        ? "pass"
        : "insufficient";
  const complete = layers.every((l) => l.production.length > 0);
  const machinesTotal = p.rollers.map((m) => {
    const rows = layers.flatMap((l) =>
      l.production.filter((r) => r.rollerId === m.id),
    );
    return {
      id: m.id,
      hours: sum(rows.map((r) => r.hours)),
      volume: sum(rows.map((r) => r.volume)),
      area: sum(rows.map((r) => r.area)),
    };
  });
  return {
    version: "1.0.0",
    assumptions,
    balance,
    quality,
    count,
    last,
    layers,
    status,
    trace,
    machinesTotal,
    machineHours: complete ? sum(machinesTotal.map((m) => m.hours)) : null,
    sequentialLiftHours: complete
      ? sum(layers.map((l) => l.parallelHours!))
      : null,
  };
}

// Use the existing BOQ audit records for previously billed fill and subbase.
export type CompactionPrior = {
  id: string;
  zones: string[];
  audit: string;
  compaction?: boolean;
};
export type CompactionPayment = {
  line: Omit<Line, "work">;
  layers: string[];
  related: string[];
  scope: "included" | "independent";
  scopeEvidence: Evidence;
};
export function compactionEntry(
  p: CompactionPlan,
  payment: CompactionPayment,
  prior: CompactionPrior[],
  reserved: string[] = [],
) {
  const result = compactionPlan(p);
  check(
    payment.scope === "included" || payment.scope === "independent",
    "حدّد نطاق بند الحدل",
    "Specify compaction payment scope",
  );
  unique(payment.layers);
  unique(payment.related);
  check(
    payment.layers.length &&
      documented(payment.scopeEvidence) &&
      p.references.some(
        (r) =>
          documented(r) &&
          (!/roads|طرق/i.test(r.number) || p.project === "roads"),
      ),
    "وثّق سند الكيل ومرجع المشروع والطبقات",
    "Document contract basis, project reference and lifts",
  );
  const selected = result.layers.filter((l) => payment.layers.includes(l.id));
  check(
    selected.length === payment.layers.length &&
      selected.every((l) => l.status === "pass"),
    "الطبقات المطلوبة غير مطابقة أو بياناتها ناقصة",
    "Only documented passing lifts can be billed",
  );
  const matches = prior.filter(
    (r) => r.zones.includes(p.zone) || payment.related.includes(r.id),
  );
  check(
    payment.related.every((id) => matches.some((r) => r.id === id)),
    "تحقق من البنود المرتبطة",
    "Unknown linked item",
  );
  let included = payment.scope === "included";
  for (const r of matches) {
    const audit = JSON.parse(r.audit);
    if (r.compaction) {
      check(
        Array.isArray(audit.layers) &&
          !payment.layers.some((l) => audit.layers.includes(l)),
        "طبقة حدل منقولة سابقاً",
        "Compaction lift already billed",
      );
    } else {
      check(
        payment.related.includes(r.id),
        "اربط جميع بنود الردم والسبيس لنفس المنطقة",
        "Link every fill or subbase item in this zone",
      );
      if (audit.parts?.compact !== "separate") included = true;
    }
  }
  const line = payment.line;
  check(
    ["m2", "m3", "ls"].includes(line.unit),
    "وحدة كيل الحدل غير مدعومة",
    "Unsupported compaction payment unit",
  );
  validatePayment({ ...line, work: "compaction" }, included, [
    ...reserved,
    ...prior.map((r) => r.id),
  ]);
  return {
    ...line,
    compaction: true as const,
    zones: [p.zone],
    basis: line.unit,
    engineeringVolume: sum(selected.map((l) => l.volume)),
    areaPerLift: result.balance.area,
    audit: JSON.stringify({
      version: result.version,
      plan: p,
      payment,
      layers: payment.layers,
    }),
  };
}
