import test from "node:test";
import assert from "node:assert/strict";
import {
  row,
  area,
  site,
  materials,
  waste,
  trees,
  haul,
  resolveScope,
  approve,
  type Line,
  type DocumentRule,
} from "../packages/clearing/src/index.ts";
const base = { ...row("Z"), a: "3", b: "4", c: "5" };
test("direct, field, geometric areas and station integration", () => {
  for (const [shape, value] of Object.entries({
    direct: 3,
    field: 3,
    rectangle: 12,
    road: 12,
    square: 9,
    triangle: 6,
    heron: 6,
    trapezoid: 17.5,
    circle: Math.PI * 9,
    ellipse: Math.PI * 12,
  }))
    assert.ok(
      Math.abs(area({ ...base, shape }).value.toNumber() - value) < 1e-12,
    );
  assert.equal(
    area({ ...base, a: "٠٫١", b: "0.2", shape: "rectangle" }).value.toString(),
    "0.02",
  );
  assert.equal(
    area({
      ...base,
      shape: "stations",
      points: "0,3;10,5;40,7",
    }).value.toString(),
    "220",
  );
  for (const a of ["NaN", "Infinity", "-1", "0", "1e15", "", "1000000000001"])
    assert.throws(() => area({ ...base, a }));
  assert.throws(() => area({ ...base, shape: "heron", c: "7" }));
  assert.throws(() =>
    area({ ...base, shape: "stations", points: "10 4;10 5" }),
  );
});
const poly = (id: string, points: string, reason = "") => ({
  ...row(id),
  points,
  reason,
  confirmed: true,
  shape: "polygon",
});
test("metric polygon union clips overlapping exclusions, closes rings and supports disjoint manual measurements", () => {
  const rows = [
    poly("a", "0,0;10,0;10,10;0,10;0,0"),
    poly("b", "5,0;5,10;15,10;15,0"),
    poly("c", "-2,0;6,0;6,5;-2,5", "road"),
    poly("d", "4,0;8,0;8,5;4,5", "green"),
  ];
  const result = site(rows, false);
  assert.deepEqual(
    [result.gross, result.deduction, result.net].map((n) => n.toNumber()),
    [150, 40, 110],
  );
  assert.throws(() => site([...rows, base], false));
  assert.equal(site([...rows, base], true).net.toNumber(), 113);
  assert.throws(() =>
    site([base, { ...base, id: "e", reason: "other", a: "4" }], true),
  );
  assert.throws(() => site([base, base], true));
});
test("rejects unconfirmed coordinates, self-intersection, edge reversal and duplicate vertices", () => {
  assert.throws(() => area({ ...poly("z", "0 0;1 0;0 1"), confirmed: false }));
  for (const points of [
    "0 0;5 4;0 3;3 0",
    "0 0;2 0;1 0;2 3",
    "0 0;1 2;0 0;1 4",
    "0 0;1 1",
  ])
    assert.throws(() => area(poly("z", points)));
});
const layer = {
  ...base,
  a: "10",
  b: "100",
  thickness: "mm",
  density: "500",
  source: "survey",
};
test("weighted layers, density by measured state, swell applied once, hazards isolated", () => {
  const data = materials([
    { ...layer, state: "original", swell: "20", swellSource: "survey" },
    {
      ...layer,
      id: "2",
      a: "30",
      b: "20",
      thickness: "cm",
      density: "250",
      swell: "80",
    },
    { ...row("3"), kind: "hazard" },
  ]);
  assert.equal(data.hazards.length, 1);
  assert.equal(data.average?.toString(), "0.175");
  assert.equal(data.volume.toNumber(), 7);
  assert.equal(data.kg?.toNumber(), 2000);
  assert.equal(data.loose?.toString(), "7.2");
  assert.equal(waste({ ...layer, state: "original" }).loose, null);
  assert.equal(materials([{ ...layer, density: "" }]).kg, null);
  assert.throws(() => waste({ ...layer, source: "" }));
  assert.throws(() => waste({ ...layer, thickness: "ft" }));
});
test("pile approximations", () => {
  for (const [form, value] of Object.entries({
    cone: 12 * Math.PI,
    frustum: (52 * Math.PI) / 3,
    prism: 12,
  }))
    assert.ok(
      Math.abs(waste({ ...base, form, c: "1" }).volume.toNumber() - value) <
        1e-12,
    );
  assert.throws(() => waste({ ...base, form: "frustum" }));
});
test("hauling separates incompatible loads and respects payload, capacity and asymmetric routes", () => {
  const truck = {
    capacity: "4",
    payload: "1",
    eta: "0.5",
    status: "estimate",
    out: "5",
    back: "7",
    source: "survey",
  };
  const loads = materials([layer, { ...layer, id: "2" }]);
  assert.equal(haul(loads, truck).trips.toNumber(), 2);
  const shared = materials(loads.parts.map((p) => ({ ...p.row, group: "ok" })));
  assert.equal(haul(shared, truck).trips.toNumber(), 1);
  const h = haul(shared, { ...truck, payload: "0.4" });
  assert.deepEqual(
    [h.trips, h.loaded, h.round].map((n) => n.toNumber()),
    [3, 15, 36],
  );
  assert.equal(haul(shared, { ...truck, capacity: "1" }).trips.toNumber(), 4);
  for (const eta of ["0", "1.1", "-1"])
    assert.throws(() => haul(loads, { ...truck, eta }));
});
test("tree counts exclude protected trees, convert circumference and reject duplicates", () => {
  const r = {
    ...base,
    number: "1",
    species: "A",
    count: "2",
    reference: "field",
    size: "circumference",
  };
  const data = trees([r, { ...r, number: "2", id: "b", action: "remove" }]);
  assert.equal(data.total.toNumber(), 2);
  assert.equal(data.entries[0]?.diameter.toNumber(), 3 / Math.PI);
  assert.throws(() => trees([r, { ...r, id: "b" }]));
});
test("contract precedence, conflicting clauses and project boundaries", () => {
  const a: DocumentRule = {
    source: "roads",
    clause: "test",
    priority: "2",
    scope: "haul",
    decision: "included",
  };
  const b: DocumentRule = {
    ...a,
    source: "boq",
    priority: "1",
    decision: "separate",
  };
  assert.throws(() => resolveScope(false, "haul", [a]));
  assert.throws(() => resolveScope(true, "haul", [a, { ...b, priority: "2" }]));
  assert.equal(resolveScope(true, "haul", [a, b]), b);
});
test("approval gates, whole trips, documented exception and duplicate protection", () => {
  const line: Line = {
    id: "B",
    work: "haul",
    unit: "trip",
    planned: "4",
    actual: "3",
    accepted: "2",
    contract: "B-1",
    approval: "signed",
    exception: "",
  };
  assert.throws(() => approve(line, [], true));
  for (const patch of [
    { accepted: "4" },
    { approval: "" },
    { accepted: "1.5" },
    { work: "plants" as const },
    { unit: "unknown" },
  ])
    assert.throws(() => approve({ ...line, ...patch }, [], false));
  const saved = approve({ ...line, exception: "variation" }, [], true);
  assert.throws(() => approve({ ...line, id: "C" }, [saved], false));
  assert.equal(saved.accepted, "2");
});
test("road-only classification uses confirmed project criteria, never payment rules", () => {
  const r = {
    ...base,
    number: "1",
    species: "A",
    count: "1",
    reference: "test",
    clause: "R2-01",
    classification: "test class",
    minDiameter: "2",
    maxDiameter: "3",
  };
  assert.equal(trees([r]).entries[0]?.classification, "");
  assert.throws(() => trees([r], true));
  assert.throws(() =>
    trees([{ ...r, confirmed: true, maxDiameter: "2" }], true),
  );
  assert.equal(
    trees([{ ...r, confirmed: true }], true).entries[0]?.classification,
    "R2-01 · test class",
  );
});
test("manual measured volume and full precision transfer", () => {
  assert.equal(waste({ ...base, form: "manual" }).volume.toString(), "3");
  const value = area({ ...base, shape: "circle" }).value.toFixed();
  const saved = approve(
    {
      id: "SC",
      work: "clearing",
      unit: "m2",
      planned: value,
      actual: value,
      accepted: value,
      contract: "a",
      approval: "b",
      exception: "",
    },
    [],
    false,
  );
  assert.equal(saved.actual, value);
});
