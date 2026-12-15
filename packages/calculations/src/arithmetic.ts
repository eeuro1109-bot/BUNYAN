import {
  compatible,
  convert,
  lookup,
  type Quantity,
  type UnitId,
} from "@bunyan/units";
import type { Field, Step } from "./model.ts";

// Exponents of metre, kilogram, second and discrete count. Keeping count
// separate from a ratio prevents identifying a percentage with a number of items.
const dimensions = {
  length: [1, 0, 0, 0],
  area: [2, 0, 0, 0],
  volume: [3, 0, 0, 0],
  mass: [0, 1, 0, 0],
  density: [-3, 1, 0, 0],
  force: [1, 1, -2, 0],
  pressure: [-1, 1, -2, 0],
  energy: [2, 1, -2, 0],
  power: [2, 1, -3, 0],
  time: [0, 0, 1, 0],
  volumeFlow: [3, 0, -1, 0],
  massFlow: [0, 1, -1, 0],
  count: [0, 0, 0, 1],
  ratio: [0, 0, 0, 0],
} as const;

function vector(unit: UnitId) {
  const { kind, dimension } = lookup(unit);
  if (kind === "contractual" || dimension === "lump")
    throw new RangeError("Contractual unit in physical product");
  return dimensions[dimension];
}

export function checkOperation(a: Field, b: Field, step: Step) {
  const { op, unit, name } = step;
  const contract = a.basis === "contractual" || b.basis === "contractual";
  const estimate = a.basis === "estimated" || b.basis === "estimated";
  if (contract && (a.basis !== b.basis || step.basis !== "contractual"))
    throw new RangeError(
      "Cannot mix contractual and non-contractual quantities: " + name,
    );
  if (estimate && step.basis !== "estimated")
    throw new RangeError("Cannot promote an estimate: " + name);
  if (op === "+" || op === "-") {
    if (!compatible(a.unit, b.unit) || !compatible(a.unit, unit))
      throw new RangeError("Incompatible addition or subtraction: " + name);
    return;
  }
  if (op !== "*" && op !== "/") throw new TypeError("Unknown operation");
  // A discrete count can repeat or partition a physical quantity. It is
  // never interchangeable with a dimensionless ratio in an input field.
  const repeated = (count: Field, measure: Field) =>
    lookup(count.unit).dimension === "count" &&
    lookup(measure.unit).kind === "physical" &&
    compatible(measure.unit, unit);
  if (repeated(b, a) || (op === "*" && repeated(a, b))) return;
  const l = vector(a.unit),
    r = vector(b.unit),
    out = vector(unit);
  if (
    !out.every(
      (exponent, i) => exponent === l[i]! + (op === "*" ? 1 : -1) * r[i]!,
    )
  )
    throw new RangeError("Incorrect product or quotient dimension: " + name);
}

// Align with the largest value @bunyan/units.restore can read. Intermediates
// of a single operation are reduced before checking the result.
const limit = 10n ** 1100n;
export function bounded(q: Quantity): Quantity {
  if (
    !q ||
    typeof q.numerator !== "bigint" ||
    typeof q.denominator !== "bigint" ||
    q.denominator <= 0n
  )
    throw new TypeError(
      "Expected an exact quantity with a positive denominator",
    );
  if (q.numerator <= -limit || q.numerator >= limit || q.denominator >= limit)
    throw new RangeError("Exact quantity exceeds storage limit");
  return q;
}

export function compare(a: Quantity, b: Quantity) {
  const rhs = convert(b, a.unit);
  return a.numerator * rhs.denominator - rhs.numerator * a.denominator;
}

// Operands have already been checked at registration and normalized to SI.
// Contractual addition/subtraction stays in the explicitly declared BOQ unit.
export function evaluate(a: Quantity, b: Quantity, step: Step): Quantity {
  const unit =
    step.basis === "contractual" ? step.unit : lookup(step.unit).base;
  const sum = step.op === "+" || step.op === "-";
  const { numerator: x, denominator: y } = sum ? convert(a, unit) : a;
  const { numerator: p, denominator: q } = sum ? convert(b, unit) : b;
  let n: bigint, d: bigint;
  switch (step.op) {
    case "+":
      n = x * q + p * y;
      d = y * q;
      break;
    case "-":
      n = x * q - p * y;
      d = y * q;
      break;
    case "*":
      n = x * p;
      d = y * q;
      break;
    case "/":
      if (p === 0n) throw new RangeError("Division by zero: " + step.name);
      n = x * q;
      d = y * p;
      if (d < 0n) {
        n = -n;
        d = -d;
      }
      break;
  }
  return bounded(convert({ unit, numerator: n, denominator: d }, unit));
}
