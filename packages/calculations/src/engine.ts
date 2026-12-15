import {
  convert,
  forCalculation,
  input,
  lookup,
  references,
  restore,
  store,
  type Quantity,
  type Reference,
} from "@bunyan/units";
import { bounded, checkOperation, compare, evaluate } from "./arithmetic.ts";
import type { Field, Formula, Report } from "./model.ts";

function verified(id: string | undefined, registry: readonly Reference[]) {
  if (id === undefined) return null;
  const matches = registry.filter((ref) => ref.id === id);
  const ref = matches[0];
  if (
    matches.length !== 1 ||
    ref?.status !== "verified" ||
    ref.jurisdiction !== "IQ" ||
    ![
      id,
      ref.family,
      ref.number,
      ref.edition,
      ref.source,
      ref.clause,
      ref.scope,
    ].every((v) => typeof v === "string" && v.trim())
  )
    throw new Error(
      "A unique verified Iraqi reference and clause are required",
    );
  return structuredClone(ref);
}

function checkField(field: Field) {
  const { name, unit, basis, exclusiveMin, exclusiveMax } = field;
  if (Object.hasOwn(field, "default") || Object.hasOwn(field, "defaultValue"))
    throw new TypeError("Implicit defaults are not supported");
  if (
    [exclusiveMin, exclusiveMax].some(
      (v) => v !== undefined && typeof v !== "boolean",
    )
  )
    throw new TypeError("Invalid bound flag");
  if (
    !["contractual", "engineering", "estimated"].includes(basis) ||
    (basis === "contractual") !== (lookup(unit).kind === "contractual")
  )
    throw new TypeError("Invalid quantity basis: " + name);
  const min = field.min === undefined ? undefined : input(field.min, unit);
  const max = field.max === undefined ? undefined : input(field.max, unit);
  if ((exclusiveMin && !min) || (exclusiveMax && !max))
    throw new TypeError("Missing bound: " + name);
  if (min && max) {
    const difference = compare(min, max);
    if (
      difference > 0n ||
      (difference === 0n && (exclusiveMin || exclusiveMax))
    )
      throw new RangeError("Empty range: " + name);
  }
  return (value: Quantity) => {
    const local = bounded(convert(bounded(value), unit));
    if (
      min &&
      (exclusiveMin ? compare(local, min) <= 0n : compare(local, min) < 0n)
    )
      throw new RangeError("Lower bound: " + name);
    if (
      max &&
      (exclusiveMax ? compare(local, max) >= 0n : compare(local, max) > 0n)
    )
      throw new RangeError("Upper bound: " + name);
    return basis === "contractual" ? local : bounded(forCalculation(local));
  };
}

function compile(definition: Formula, registry: readonly Reference[]) {
  // Snapshot the trusted module once. Never execute expression strings from a request.
  const rule = structuredClone(definition);
  const { id, version, inputs, steps, outputs } = rule;
  if (
    typeof id !== "string" ||
    !id.trim() ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !inputs.length ||
    !steps.length ||
    !outputs.length
  )
    throw new TypeError("Invalid formula");
  const reference = verified(rule.referenceId, registry);
  const fields = new Map<string, Field>();
  const sources = new Map<string, Reference | null>();
  const checks = new Map<string, ReturnType<typeof checkField>>();
  function add(field: Field) {
    if (
      typeof field.name !== "string" ||
      !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(field.name) ||
      fields.has(field.name)
    )
      throw new TypeError("Invalid or duplicate field name");
    checks.set(field.name, checkField(field));
    fields.set(field.name, field);
  }
  for (const field of inputs) add(field);
  for (const step of steps) {
    const a = fields.get(step.left),
      b = fields.get(step.right);
    if (!a || !b)
      throw new TypeError("Unknown or forward operand: " + step.name);
    add(step);
    checkOperation(a, b, step);
    sources.set(
      step.name,
      step.referenceId === undefined
        ? reference
        : verified(step.referenceId, registry),
    );
  }
  if (
    new Set(outputs).size !== outputs.length ||
    outputs.some((name) => !fields.has(name))
  )
    throw new TypeError("Invalid outputs");

  return (args: Readonly<Record<string, Quantity>>): Report => {
    if (
      !args ||
      typeof args !== "object" ||
      Array.isArray(args) ||
      Object.keys(args).length !== inputs.length ||
      inputs.some(({ name }) => !Object.hasOwn(args, name))
    )
      throw new TypeError("Expected exactly the declared inputs");
    const values = new Map<string, Quantity>();
    const original = inputs.map(({ name, basis }) => {
      const raw = args[name]!;
      const normalized = checks.get(name)!(raw);
      values.set(name, normalized);
      return { name, basis, original: store(raw), value: store(normalized) };
    });
    const trace = steps.map((step) => {
      const { name, basis, op } = step;
      const left = values.get(step.left)!,
        right = values.get(step.right)!;
      const value = checks.get(name)!(evaluate(left, right, step));
      values.set(name, value);
      return {
        name,
        basis,
        reference: structuredClone(sources.get(name)!),
        expression: `${name} = ${step.left} ${op} ${step.right}`,
        left: store(left),
        right: store(right),
        value: store(value),
      };
    });
    const results = outputs.map((name) => {
      const field = fields.get(name)!;
      return {
        name,
        basis: field.basis,
        value: store(bounded(convert(values.get(name)!, field.unit))),
      };
    });
    return {
      id,
      version,
      reference: structuredClone(reference),
      inputs: original,
      steps: trace,
      results,
    };
  };
}

export function createEngine(
  modules: readonly Formula[],
  registry: readonly Reference[] = references,
) {
  const versions = new Map<string, Map<number, ReturnType<typeof compile>>>();
  for (const rule of modules) {
    const group =
      versions.get(rule.id) ?? new Map<number, ReturnType<typeof compile>>();
    if (group.has(rule.version)) throw new Error("Duplicate formula version");
    group.set(rule.version, compile(rule, registry));
    versions.set(rule.id, group);
  }
  function run(
    id: string,
    version: number,
    inputs: Readonly<Record<string, Quantity>>,
  ) {
    const formula = versions.get(id)?.get(version);
    if (!formula) throw new RangeError("Unknown formula or version");
    return formula(inputs);
  }
  function replay(report: Report) {
    const args = Object.fromEntries(
      report.inputs.map(({ name, original }) => [name, restore(original)]),
    );
    const result = run(report.id, report.version, args);
    // Compare JSON by content, including the historical trace and references.
    if (!sameRecord(result, report))
      throw new Error("Replay differs from saved calculation");
    return result;
  }
  return Object.freeze({ run, replay });
}

// Only traverse fields from the fresh report. JSON object key order can change in storage.
function sameRecord(actual: unknown, saved: unknown): boolean {
  if (actual === saved) return true;
  if (
    !actual ||
    !saved ||
    typeof actual !== "object" ||
    typeof saved !== "object" ||
    Array.isArray(actual) !== Array.isArray(saved)
  )
    return false;
  const entries = Object.entries(actual);
  return (
    entries.length === Object.keys(saved).length &&
    entries.every(
      ([k, v]) =>
        Object.hasOwn(saved, k) && sameRecord(v, Reflect.get(saved, k)),
    )
  );
}
