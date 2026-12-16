import {
  masonryWorks,
  initialMasonryWorksState,
  concreteWorks,
  initialConcreteWorksState,
  createLibrary,
  type Category,
  type Item,
  type Calculation,
} from "@bunyan/boq-library";
import { calculationUnits, lookup, type UnitId } from "@bunyan/units";
import { quantityRule } from "@bunyan/calculations";

// Reuse the shared quantity definition with one aggregate deduction field.
// No quantities are calculated in the library.
const rules = Object.values(calculationUnits)
  .filter((u) => u !== "ratio" && u !== "boq.ls")
  .map((u) => quantityRule(u, 1));
export const library = createLibrary({ formulas: rules });

export function ruleFor(unit: UnitId) {
  return rules.find(
    (r) =>
      r.inputs.find((field) => field.name === "gross")?.unit ===
      lookup(unit).base,
  );
}
export function bind(
  mode: Calculation["mode"],
  unit: UnitId,
  output: string,
): Calculation {
  if (mode === "manual") return { mode, link: null };
  const rule = ruleFor(unit);
  if (!rule) throw new Error("No matching rule");
  return {
    mode,
    link: {
      formulaId: rule.id,
      version: rule.version,
      output,
      mapping:
        lookup(unit).kind === "contractual"
          ? "physical-to-contractual"
          : "compatible",
    },
  };
}
export function nextCode(parent: Category, category: boolean) {
  const prefix = parent.code + (category ? "." : ".I");
  const width = category ? 2 : 4;
  for (let n = 1; n < 10 ** width; n++) {
    const code = prefix + String(n).padStart(width, "0");
    if (!library.byCode(code)) return code;
  }
  return null;
}
export type Editor = { kind: "category" | "item"; previous?: Item };

export const divisionModels = {
  [masonryWorks.categoryId]: {
    schema: masonryWorks,
    initialState: initialMasonryWorksState,
  },
  [concreteWorks.categoryId]: {
    schema: concreteWorks,
    initialState: initialConcreteWorksState,
  },
} as const;
