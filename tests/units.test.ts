import { test } from "node:test";
import assert from "node:assert/strict";
import {
  units,
  lookup,
  stressUnit,
  input,
  convert,
  compatible,
  forCalculation,
  mapContractUnit,
  store,
  restore,
  display,
  roundingFor,
  references,
  referenceStates,
  type UnitId,
  type Rounding,
  type Reference,
} from "../packages/units/src/index.ts";

const ids = Object.keys(units) as UnitId[];
test("registry has bilingual metadata and positive exact scales", () => {
  for (const id of ids) {
    const u = lookup(id);
    assert.ok(u.name.ar && u.name.en && u.symbol.ar && u.symbol.en);
    assert.ok(u.numerator > 0n && u.denominator > 0n);
    assert.equal(lookup(u.base).dimension, u.dimension);
    if (u.kind === "physical" || u.kind === "scalar")
      assert.equal(forCalculation(input("1", id)).unit, u.base);
  }
});
test("known scale factors across the measurement families", () => {
  const cases: [UnitId, UnitId, string, string][] = [
    ["mm", "m", "1234", "1.234"],
    ["km", "cm", "1", "100000"],
    ["cm2", "m2", "1", "0.0001"],
    ["ha", "m2", "2", "20000"],
    ["km2", "m2", "1", "1000000"],
    ["mm3", "m3", "1", "0.000000001"],
    ["cm3", "L", "1000", "1"],
    ["g", "kg", "1", "0.001"],
    ["t", "kg", "1.002", "1002"],
    ["g/cm3", "kg/m3", "2.4", "2400"],
    ["t/m3", "kg/m3", "1", "1000"],
    ["kN", "N", "12", "12000"],
    ["MPa", "N/mm2", "30", "30"],
    ["N/mm2", stressUnit, "-3", "-3000000"],
    ["bar", "kPa", "1", "100"],
    ["GPa", "MPa", "1", "1000"],
    ["kN/m2", "Pa", "1", "1000"],
    ["kWh", "J", "1", "3600000"],
    ["kJ", "J", "1", "1000"],
    ["kW", "W", "1", "1000"],
    ["min", "s", "1", "60"],
    ["h", "s", "1", "3600"],
    ["L/min", "m3/s", "60", "0.001"],
    ["L/s", "m3/h", "1", "3.6"],
    ["kg/h", "kg/s", "900", "0.25"],
    ["%", "ratio", "12.5", "0.125"],
    ["boq.t", "boq.kg", "1.5", "1500"],
  ];
  for (const [from, to, value, want] of cases)
    assert.deepEqual(convert(input(value, from), to), input(want, to), from);
});
test("all unit pairs round trip exactly or reject incompatible conversions", () => {
  for (const from of ids) {
    const original = input("12345678901234567890123456789", from);
    for (const to of ids) {
      if (compatible(from, to))
        assert.deepEqual(convert(convert(original, to), from), original);
      else assert.throws(() => convert(original, to), RangeError);
    }
  }
});
test("contractual mapping is explicit and lump sums have no physical equivalent", () => {
  for (const [from, to] of [
    ["m", "boq.lm"],
    ["m2", "boq.m2"],
    ["m3", "boq.m3"],
    ["kg", "boq.kg"],
    ["t", "boq.t"],
    ["each", "boq.each"],
  ] as const) {
    assert.throws(() => convert(input("2", from), to));
    assert.deepEqual(mapContractUnit(input("2", from), to), input("2", to));
  }
  assert.deepEqual(
    mapContractUnit(input("1200", "mm"), "boq.lm"),
    input("1.2", "boq.lm"),
  );
  assert.throws(() => mapContractUnit(input("1", "boq.ls"), "each"));
  assert.throws(() => forCalculation(input("1", "boq.ls")));
  assert.throws(() => forCalculation(input("1", "boq.lm")));
  assert.throws(() => mapContractUnit(input("1", "m2"), "boq.lm"));
  for (const [a, b] of [
    ["kg", "N"],
    ["m", "m2"],
    ["m2", "m3"],
    ["kg/s", "m3/s"],
    ["W", "J"],
    ["each", "%"],
    ["boq.each", "boq.ls"],
  ] as const)
    assert.equal(compatible(a, b), false);
});
test("independent input, SI, JSON storage and rounded display keep recurring fractions exact", () => {
  const original = input("١٫٠", "m3/h");
  const si = forCalculation(original);
  assert.deepEqual(si, { unit: "m3/s", numerator: 1n, denominator: 3600n });
  const loaded = restore(JSON.parse(JSON.stringify(store(si, "L/s"))));
  assert.equal(
    display(loaded, "L/min", { places: 3, mode: "halfEven" }),
    "16.667",
  );
  assert.deepEqual(convert(loaded, "m3/h"), original);
  const large = input(
    "987654321098765432109876543210.000000000000000000000000000000001",
    "m",
  );
  assert.deepEqual(convert(restore(store(large, "km")), "m"), large);
});
test("tie breaking, signed rounding, carry and negative zero", () => {
  const show = (v: string, mode: Rounding["mode"]) =>
    display(input(v, "m"), "m", { places: 2, mode });
  assert.equal(show("1.245", "halfEven"), "1.24");
  assert.equal(show("-1.245", "halfAway"), "-1.25");
  assert.equal(show("9.995", "halfEven"), "10.00");
  assert.equal(show("-0.001", "ceil"), "0.00");
  assert.equal(show("-0.001", "floor"), "-0.01");
  assert.equal(show("-1.999", "towardZero"), "-1.99");
  assert.equal(
    display(input("۹۹٫۵", "%"), "%", { places: 0, mode: "halfEven" }),
    "100",
  );
});
test("invalid input and malformed stored fractions fail closed", () => {
  for (const value of [
    "",
    null,
    NaN,
    1,
    {},
    " 1",
    "1e3",
    "1,000",
    "NaN",
    "Infinity",
    "1.",
    "٢٫٣٫٥",
    "۹".repeat(1025),
  ])
    assert.throws(() => input(value as string, "m"));
  for (const id of ["constructor", "__proto__", "KM", "", null])
    assert.throws(() => input("1", id as UnitId));
  assert.throws(() => input("1.1", "each"));
  assert.throws(() => input("-1", "boq.each"));
  for (const denominator of ["0", "-1", "x"])
    assert.throws(() => restore({ unit: "m", numerator: "1", denominator }));
  for (const places of [-1, 0.5, 101, NaN])
    assert.throws(() =>
      display(input("1", "m"), "m", { places, mode: "ceil" }),
    );
  assert.throws(() =>
    display(input("1", "m"), "m", {
      places: 2,
      mode: "other",
    } as unknown as Rounding),
  );
});
test("references require verification, exact scope and unambiguous identity", () => {
  assert.equal(Object.keys(referenceStates).length, 3);
  for (const r of references) assert.throws(() => roundingFor(r.id, "m"));
  const sample: Reference = {
    id: "fixture",
    family: "test",
    jurisdiction: "test",
    scope: "test",
    source: "test",
    clause: "test",
    number: "test",
    edition: "test",
    status: "verified",
    rounding: { m: { places: 2, mode: "floor" } },
  };
  assert.equal(roundingFor("fixture", "m", [sample]).places, 2);
  assert.throws(() => roundingFor("fixture", "m2", [sample]));
  assert.throws(() => roundingFor("fixture", "m", [sample, sample]));
  assert.throws(() => roundingFor("fixture", "m", [{ ...sample, source: "" }]));
  assert.throws(() =>
    roundingFor("fixture", "m", [{ ...sample, status: "review" }]),
  );
});
