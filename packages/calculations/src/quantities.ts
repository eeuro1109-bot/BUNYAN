import { lookup, type UnitId } from "@bunyan/units";
import type { Field, Formula, Step } from "./model.ts";

// Shared arithmetic only. Deduction eligibility and waste percentages are
// supplied by the caller, not inferred from a construction item or code.
export function quantityRule(unit: UnitId, deductionCount: number): Formula {
  const { kind, dimension } = lookup(unit);
  if (kind === "contractual" || dimension === "ratio")
    throw new RangeError("Expected measurable engineering quantity");
  if (
    !Number.isSafeInteger(deductionCount) ||
    deductionCount < 1 ||
    deductionCount > 1000
  )
    throw new RangeError("Expected 1–1000 deduction fields");
  const measure = { unit, basis: "engineering", min: "0" } as const;
  const inputs: Field[] = [
    { ...measure, name: "gross" },
    { name: "wasteRate", unit: "%", basis: "estimated", min: "0" },
  ];
  const steps: Step[] = [];
  let sum = "";
  for (let i = 1; i <= deductionCount; i++) {
    const name = deductionCount === 1 ? "deductions" : "deduction" + i;
    inputs.push({ ...measure, name });
    if (i === 1) {
      sum = name;
      continue;
    }
    const total = i === deductionCount ? "deductions" : "subtotal" + i;
    steps.push({ ...measure, name: total, left: sum, op: "+", right: name });
    sum = total;
  }
  steps.push(
    { ...measure, name: "net", left: "gross", op: "-", right: "deductions" },
    {
      ...measure,
      name: "waste",
      left: "net",
      op: "*",
      right: "wasteRate",
      basis: "estimated",
    },
    {
      ...measure,
      name: "estimatedTotal",
      left: "net",
      op: "+",
      right: "waste",
      basis: "estimated",
    },
  );
  return {
    id: `quantities:${unit}:${deductionCount}`,
    version: 1,
    inputs,
    steps,
    outputs: [
      "gross",
      "deductions",
      "net",
      "wasteRate",
      "waste",
      "estimatedTotal",
    ],
  };
}
