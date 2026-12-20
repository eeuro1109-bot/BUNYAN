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
type Base = ReturnType<typeof createLibrary>;
type Addition =
  | { kind: "category"; data: Parameters<Base["addCategory"]>[0] }
  | { kind: "item"; data: Parameters<Base["addItem"]>[0] };
export let library = createLibrary({ formulas: rules });
export let catalogueVersion = 0;
export function openCatalogue(scope: string) {
  const key = "bunyan.library:" + encodeURIComponent(scope);
  const base = createLibrary({ formulas: rules });
  const raw = localStorage.getItem(key);
  const additions: Addition[] = raw === null ? [] : JSON.parse(raw);
  function apply(target: Base, a: Addition) {
    if (a.kind === "category") return target.addCategory(a.data);
    if (a.kind === "item") return target.addItem(a.data);
    throw Error("Unknown definition");
  }
  for (const a of additions) apply(base, a);
  catalogueVersion = additions.length;
  let saved = raw;
  function save(a: Addition) {
    if (localStorage.getItem(key) !== saved) throw Error("Reload catalogue");
    const check = createLibrary({ formulas: rules });
    for (const old of additions) apply(check, old);
    apply(check, a);
    const next = JSON.stringify([...additions, a]);
    localStorage.setItem(key, next);
    saved = next;
    additions.push(a);
    catalogueVersion++;
  }
  library = {
    ...base,
    addCategory(data) {
      save({ kind: "category", data });
      return base.addCategory(data);
    },
    addItem(data) {
      save({ kind: "item", data });
      return base.addItem(data);
    },
  };
}
export function allCategories(parent: string | null = null): Category[] {
  return library.children(parent).flatMap((c) => [c, ...allCategories(c.id)]);
}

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
