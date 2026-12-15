import { lookup, type UnitId } from "./catalog.ts";
import type { Rounding } from "./references.ts";
export * from "./catalog.ts";
export * from "./references.ts";

export type Quantity = Readonly<{
  unit: UnitId;
  numerator: bigint;
  denominator: bigint;
}>;
export type Stored = Readonly<{
  unit: UnitId;
  numerator: string;
  denominator: string;
}>;
function exact(unit: UnitId, n: bigint, d: bigint): Quantity {
  const info = lookup(unit);
  if (typeof n !== "bigint" || typeof d !== "bigint" || d <= 0n)
    throw new TypeError("Invalid rational");
  if (info.dimension === "count" && (n < 0n || n % d !== 0n))
    throw new RangeError("Count must be a nonnegative integer");
  let a = n < 0n ? -n : n,
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return Object.freeze({ unit, numerator: n / a, denominator: d / a });
}
export function input(text: string, unit: UnitId): Quantity {
  if (typeof text !== "string" || text.length > 1024)
    throw new TypeError("Expected decimal string up to 1024 characters");
  const normalized = text
    .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
    .replaceAll("٫", ".");
  if (!/^[+-]?[0-9]+(?:\.[0-9]+)?$/.test(normalized))
    throw new TypeError("Invalid decimal");
  const [whole, fraction = ""] = normalized.split(".");
  return exact(unit, BigInt(whole + fraction), 10n ** BigInt(fraction.length));
}

export function compatible(from: UnitId, to: UnitId): boolean {
  const a = lookup(from),
    b = lookup(to);
  return a.dimension === b.dimension && a.kind === b.kind;
}
function scale(value: Quantity, to: UnitId) {
  const { unit, numerator, denominator } = exact(
    value.unit,
    value.numerator,
    value.denominator,
  );
  const a = lookup(unit),
    b = lookup(to);
  return exact(
    to,
    numerator * a.numerator * b.denominator,
    denominator * a.denominator * b.numerator,
  );
}
export function convert(value: Quantity, to: UnitId): Quantity {
  if (!compatible(value.unit, to))
    throw new RangeError("Incompatible dimension or measurement kind");
  return scale(value, to);
}

// Explicit unit mapping only. Never infers deductions, allowances or billable quantities.
export function mapContractUnit(value: Quantity, to: UnitId): Quantity {
  const a = lookup(value.unit),
    b = lookup(to);
  if (
    a.dimension !== b.dimension ||
    a.dimension === "lump" ||
    (a.kind === "contractual") === (b.kind === "contractual")
  )
    throw new RangeError("No contractual mapping");
  return scale(value, to);
}
export function forCalculation(value: Quantity): Quantity {
  const info = lookup(value.unit);
  if (info.dimension === "lump")
    throw new RangeError("No SI equivalent for lump sum");
  return convert(value, info.base);
}
export function store(value: Quantity, unit: UnitId = value.unit): Stored {
  const q = convert(value, unit);
  return Object.freeze({
    unit,
    numerator: q.numerator.toString(),
    denominator: q.denominator.toString(),
  });
}
export function restore(data: Stored): Quantity {
  if (
    !data ||
    typeof data.numerator !== "string" ||
    typeof data.denominator !== "string" ||
    !/^-?[0-9]{1,1100}$/.test(data.numerator) ||
    !/^[1-9][0-9]{0,1099}$/.test(data.denominator)
  )
    throw new TypeError("Invalid stored quantity");
  return exact(data.unit, BigInt(data.numerator), BigInt(data.denominator));
}
export function display(
  value: Quantity,
  unit: UnitId,
  policy: Rounding,
): string {
  const { places, mode } = policy;
  if (!Number.isInteger(places) || places < 0 || places > 100)
    throw new RangeError("Invalid decimal places");
  const { numerator: n, denominator: d } = convert(value, unit);
  const scaled = (n < 0n ? -n : n) * 10n ** BigInt(places);
  let digits = scaled / d;
  const rem = scaled % d;
  let up: boolean;
  switch (mode) {
    case "halfEven":
      up = 2n * rem > d || (2n * rem === d && digits % 2n === 1n);
      break;
    case "halfAway":
      up = 2n * rem >= d;
      break;
    case "floor":
      up = n < 0n && rem !== 0n;
      break;
    case "ceil":
      up = n > 0n && rem !== 0n;
      break;
    case "towardZero":
      up = false;
      break;
    default:
      throw new RangeError("Invalid rounding mode");
  }
  if (up) digits++;
  const chars = digits.toString().padStart(places + 1, "0");
  const sign = n < 0n && digits !== 0n ? "-" : "";
  return (
    sign +
    (places ? chars.slice(0, -places) + "." + chars.slice(-places) : chars)
  );
}
