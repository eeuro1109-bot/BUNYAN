import { test } from "node:test";
import assert from "node:assert/strict";
import {
  input,
  type UnitId,
  type Reference,
} from "../packages/units/src/index.ts";
import {
  createEngine,
  quantityRule,
  type Formula,
  type Operation,
  type Basis,
} from "../packages/calculations/src/index.ts";

// Independent expected fractions, never computed using the engine under test.
function fraction(unit: UnitId, numerator: string, denominator = "1") {
  return { unit, numerator, denominator };
}
function binary(
  a: UnitId,
  op: Operation,
  b: UnitId,
  out: UnitId,
  basis: Basis = "engineering",
): Formula {
  return {
    id: "test",
    version: 1,
    inputs: [
      { name: "x", unit: a, basis },
      { name: "y", unit: b, basis },
    ],
    steps: [{ name: "z", left: "x", op, right: "y", unit: out, basis }],
    outputs: ["z"],
  };
}
test("mixed units, two deductions, explicit Arabic percentage and independent estimate", () => {
  const rule = quantityRule("m3", 2);
  const report = createEngine([rule]).run(rule.id, 1, {
    gross: input("١٢٫٥", "m3"),
    deduction1: input("500", "L"),
    deduction2: input("750000", "cm3"),
    wasteRate: input("٢٫٥", "%"),
  });
  assert.deepEqual(report.results, [
    { name: "gross", basis: "engineering", value: fraction("m3", "25", "2") },
    {
      name: "deductions",
      basis: "engineering",
      value: fraction("m3", "5", "4"),
    },
    { name: "net", basis: "engineering", value: fraction("m3", "45", "4") },
    { name: "wasteRate", basis: "estimated", value: fraction("%", "5", "2") },
    { name: "waste", basis: "estimated", value: fraction("m3", "9", "32") },
    {
      name: "estimatedTotal",
      basis: "estimated",
      value: fraction("m3", "369", "32"),
    },
  ]);
  assert.deepEqual(
    report.inputs.find((i) => i.name === "deduction1")?.original,
    fraction("L", "500"),
  );
  assert.deepEqual(report.steps[2], {
    name: "waste",
    basis: "estimated",
    expression: "waste = net * wasteRate",
    left: fraction("m3", "45", "4"),
    right: fraction("ratio", "1", "40"),
    value: fraction("m3", "9", "32"),
    reference: null,
  });
  assert.equal(report.reference, null);
});
test("exact boundary, excess deductions, negative measures and missing rate", () => {
  const rule = quantityRule("kg", 1);
  const engine = createEngine([rule]);
  const args = {
    gross: input("1", "t"),
    deductions: input("1000", "kg"),
    wasteRate: input("0", "%"),
  };
  const result = engine.run(rule.id, 1, args);
  assert.deepEqual(result.results.at(-1)?.value, fraction("kg", "0"));
  for (const patch of [
    { gross: input("-1", "kg") },
    { deductions: input("-1", "kg") },
    { wasteRate: input("-0.01", "%") },
    { deductions: input("1000.000000000000000001", "kg") },
    { deductions: input("2", "m") },
    { wasteRate: input("1", "each") },
    { extra: input("1", "ratio") },
  ]) {
    assert.throws(() => engine.run(rule.id, 1, { ...args, ...patch }));
  }
  assert.throws(
    () =>
      engine.run(rule.id, 1, {
        gross: args.gross,
        deductions: args.deductions,
      }),
    /declared inputs/,
  );
  assert.throws(() => quantityRule("boq.ls", 1));
  assert.throws(() => quantityRule("kg", 0));
});
test("dimension algebra and SI normalization on manual reference vectors", () => {
  const vectors: [
    string,
    UnitId,
    Operation,
    string,
    UnitId,
    UnitId,
    string,
    string,
  ][] = [
    ["50", "cm", "*", "200", "mm", "m2", "1", "10"],
    ["2.4", "g/cm3", "*", "0.5", "m3", "t", "6", "5"],
    ["10", "kN", "/", "250", "mm2", "MPa", "40", "1"],
    ["1", "kW", "*", "1.5", "h", "J", "5400000", "1"],
    ["1", "m3/h", "*", "1", "min", "L", "50", "3"],
    ["10", "m", "/", "-3", "m", "ratio", "-10", "3"],
    [
      "9007199254740993.000000000000000001",
      "kg",
      "-",
      "9007199254740993",
      "kg",
      "kg",
      "1",
      "1000000000000000000",
    ],
  ];
  for (const [x, a, op, y, b, out, n, d] of vectors) {
    const engine = createEngine([binary(a, op, b, out)]);
    assert.deepEqual(
      engine.run("test", 1, { x: input(x, a), y: input(y, b) }).results[0]
        ?.value,
      fraction(out, n, d),
    );
  }
});
test("intermediate repeating fraction survives multiplication without rounding", () => {
  const rule = binary("ratio", "/", "ratio", "ratio");
  const engine = createEngine([
    {
      ...rule,
      steps: [
        ...rule.steps,
        {
          name: "back",
          unit: "ratio",
          basis: "engineering",
          left: "z",
          op: "*",
          right: "y",
        },
      ],
      outputs: ["back"],
    },
  ]);
  const report = engine.run("test", 1, {
    x: input("1", "ratio"),
    y: input("3", "ratio"),
  });
  assert.deepEqual(report.steps[0]?.value, fraction("ratio", "1", "3"));
  assert.deepEqual(report.results[0]?.value, fraction("ratio", "1"));
});
test("reject invalid dimensions and malformed formulas before execution", () => {
  const valid = binary("m", "+", "m", "m");
  const first = valid.inputs[0]!;
  for (const invalid of [
    binary("kg", "+", "m", "kg"),
    binary("m", "*", "m", "m3"),
    binary("N", "/", "m2", "kg"),
    binary("each", "+", "%", "each"),
    binary("boq.lm", "+", "boq.lm", "boq.lm"),
    binary("ratio", "^" as Operation, "ratio", "ratio"),
    { ...valid, version: 0 },
    { ...valid, inputs: [first, first] },
    { ...valid, outputs: ["unknown"] },
    { ...valid, inputs: [{ ...first, min: "2", max: "1" }, valid.inputs[1]!] },
    { ...valid, inputs: [{ ...first, defaultValue: "3" }, valid.inputs[1]!] },
    { ...valid, steps: [{ ...valid.steps[0]!, right: "z" }] },
  ]) {
    assert.throws(() => createEngine([invalid]));
  }
});
test("exact inclusive and exclusive bounds are checked in declared units", () => {
  const rule = binary("m", "+", "m", "m");
  const engine = createEngine([
    {
      ...rule,
      inputs: [
        { ...rule.inputs[0]!, min: "0", exclusiveMin: true, max: "1" },
        rule.inputs[1]!,
      ],
      steps: [{ ...rule.steps[0]!, max: "2", exclusiveMax: true }],
    },
  ]);
  const run = (x: string, y: string) =>
    engine.run("test", 1, { x: input(x, "mm"), y: input(y, "cm") });
  assert.doesNotThrow(() => run("1000", "99.999"));
  assert.throws(() => run("0", "1"), /Lower bound: x/);
  assert.throws(() => run("1000.001", "1"), /Upper bound: x/);
  assert.throws(() => run("1000", "100"), /Upper bound: z/);
});
test("contractual addition is independent, no implicit estimate promotion or fractional item rounding", () => {
  const contract = binary("boq.t", "+", "boq.kg", "boq.kg", "contractual");
  const engine = createEngine([contract]);
  const x = input("1", "boq.t");
  assert.deepEqual(
    engine.run("test", 1, { x, y: input("125", "boq.kg") }).results[0],
    { name: "z", basis: "contractual", value: fraction("boq.kg", "1125") },
  );
  assert.throws(() => engine.run("test", 1, { x, y: input("125", "kg") }));
  const rule = binary("m", "*", "ratio", "m");
  assert.throws(
    () =>
      createEngine([
        {
          ...rule,
          inputs: [rule.inputs[0]!, { ...rule.inputs[1]!, basis: "estimated" }],
        },
      ]),
    /promote/,
  );
  const count = quantityRule("each", 1);
  assert.throws(
    () =>
      createEngine([count]).run(count.id, 1, {
        gross: input("1", "each"),
        deductions: input("0", "each"),
        wasteRate: input("5", "%"),
      }),
    /integer/,
  );
});
test("zero divisor, malformed fractions and resource limits", () => {
  const engine = createEngine([binary("ratio", "/", "ratio", "ratio")]);
  const x = input("1", "ratio");
  assert.throws(
    () => engine.run("test", 1, { x, y: input("0", "ratio") }),
    /Division by zero/,
  );
  for (const y of [
    { ...x, denominator: -1n },
    { ...x, denominator: 0n },
    { ...x, numerator: NaN },
    { ...x, unit: "fake" },
    null,
  ]) {
    assert.throws(() => engine.run("test", 1, { x, y: y as typeof x }));
  }
  const large = input("9".repeat(1024), "ratio");
  const tiny = input("0." + "0".repeat(999) + "1", "ratio");
  assert.throws(
    () => engine.run("test", 1, { x: large, y: tiny }),
    /storage limit/,
  );
  assert.deepEqual(
    engine.run("test", 1, { x: large, y: large }).results[0]?.value,
    fraction("ratio", "1"),
  );
});
test("version pinning, independent JSON replay, definition mutation and drift detection", () => {
  const v1 = binary("kg", "+", "kg", "kg");
  const v2 = { ...binary("kg", "-", "kg", "kg"), version: 2 };
  const engine = createEngine([v1, v2]);
  const args = { x: input("5", "kg"), y: input("2", "kg") };
  const historical = engine.run("test", 1, args);
  const saved = JSON.parse(JSON.stringify(historical));
  assert.deepEqual(saved.results[0].value, fraction("kg", "7"));
  assert.deepEqual(
    engine.run("test", 2, args).results[0]?.value,
    fraction("kg", "3"),
  );
  assert.throws(() => engine.run("test", 3, args));
  assert.throws(() => createEngine([v1, v1]));
  Object.assign(v1.steps[0]!, { op: "-" });
  assert.deepEqual(engine.replay(saved), historical);
  assert.throws(() => createEngine([v1]).replay(saved), /differs/);
  saved.results[0].value.numerator = "123";
  assert.throws(() => engine.replay(saved), /differs/);
});
test("only trusted, unambiguous Iraqi references with a clause may be linked", () => {
  // Synthetic metadata only, deliberately absent from the production registry.
  const fixture: Reference = {
    id: "fixture",
    status: "verified",
    jurisdiction: "IQ",
    family: "fixture",
    scope: "test",
    source: "test",
    number: "test",
    edition: "test",
    clause: "test",
  };
  const rule = { ...binary("m", "+", "m", "m"), referenceId: fixture.id };
  const args = { x: input("1", "m"), y: input("1", "m") };
  assert.throws(() => createEngine([{ ...rule, referenceId: "iq-codes" }]));
  for (const refs of [
    [fixture, fixture],
    [{ ...fixture, status: "review" as const }],
    [{ ...fixture, source: " " }],
    [{ ...fixture, jurisdiction: "other" }],
    [{ ...fixture, clause: "" }],
  ]) {
    assert.throws(() => createEngine([rule], refs));
  }
  const engine = createEngine([rule], [fixture]);
  const report = engine.run("test", 1, args);
  assert.deepEqual(report.steps[0]?.reference, fixture);
  assert.deepEqual(report.reference, fixture);
  assert.throws(() =>
    createEngine(
      [{ ...rule, steps: [{ ...rule.steps[0]!, referenceId: "iq-boq" }] }],
      [fixture],
    ),
  );
});

test("discrete repetition and division preserve physical dimensions", () => {
  const multiply = createEngine([binary("each", "*", "m", "cm")]);
  const args = { x: input("3", "each"), y: input("2.5", "m") };
  assert.deepEqual(
    multiply.run("test", 1, args).results[0]?.value,
    fraction("cm", "750"),
  );
  const divide = createEngine([binary("m", "/", "each", "m")]);
  assert.deepEqual(
    divide.run("test", 1, { x: args.y, y: args.x }).results[0]?.value,
    fraction("m", "5", "6"),
  );
  assert.throws(() =>
    multiply.run("test", 1, { ...args, x: input("3", "ratio") }),
  );
  assert.throws(() => createEngine([binary("each", "/", "m", "m")]));
  assert.throws(() => createEngine([binary("each", "*", "m", "m2")]));
});
