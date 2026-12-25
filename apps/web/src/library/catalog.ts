import { relatedSeeds } from "../masonry/relatedCatalog.ts";
import { families } from "../foundations/ancillaryCatalog.ts";
import {
  divisions,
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
export const foundationCategory = divisions.find((c) => c.code === "03")!;
export const foundationItems = {
  base: ["خرسانة الأسس السطحية", "Shallow footing concrete", "m3", 9301],
  blind: ["خرسانة النظافة للأسس", "Foundation blinding", "m3", 9302],
  neck: ["رقاب الأعمدة للأسس", "Foundation pedestals", "m3", 9303],
  beam: [
    "جسور الربط والموازنة والحصيرة",
    "Strap, tie and raft beams",
    "m3",
    9304,
  ],
  thick: [
    "تغليظات ودرجات الأسس",
    "Foundation thickening and steps",
    "m3",
    9305,
  ],
  grout: ["ملء التجاويف والحقن", "Filling and grouting", "m3", 9306],
  masonry: ["أسس حجرية ومبنية", "Stone and masonry footings", "m3", 9307],
  bar: ["حديد تسليح الأسس", "Foundation reinforcement", "t", 9308],
  form: ["قوالب الأسس", "Foundation formwork", "m2", 9309],
  coupler: ["وصلات التسليح الميكانيكية", "Mechanical couplers", "each", 9310],
} as const;
export const pileItems = {
  axis: ["الطول المحوري للركائز", "Pile axis", "m", 9401],
  bored: ["حفر الركائز", "Pile drilling", "m", 9402],
  rock: ["حفر الركائز بالصخر", "Rock socket drilling", "m", 9403],
  drill: ["حجم حفر الركائز", "Pile bore volume", "m3", 9404],
  drive: ["دق الركائز", "Driving", "m", 9405],
  cast: ["خرسانة الركائز", "Pile concrete", "m3", 9406],
  prefab: ["توريد ركيزة جاهزة", "Finished pile supply", "each", 9407],
  fill: ["ملء الركائز", "Pile core filling", "m3", 9408],
  install: ["تركيب أغلفة الركائز", "Casing installation", "m", 9409],
  pull: ["سحب أغلفة الركائز", "Casing withdrawal", "m", 9410],
  steel: ["مقاطع الركائز الفولاذية", "Pile sections", "kg", 9411],
  paint: ["طلاء الركائز", "Pile coatings", "m2", 9412],
  grout: ["حقن الركائز", "Pile grouting", "m3", 9413],
  bar: ["تسليح الركائز", "Pile reinforcement", "t", 9414],
  head: ["قطع رؤوس الركائز", "Pile trimming", "m", 9415],
  haul: ["نقل نواتج الركائز", "Pile arisings haul", "m3", 9416],
  waste: ["التخلص من نواتج الركائز", "Pile spoil disposal", "m3", 9417],
  weld: ["لحام الركائز", "Pile welds", "m", 9418],
  joints: ["وصلات قطع الركائز", "Pile segment joints", "each", 9419],
  cap: ["خرسانة قبعات الركائز", "Pile cap concrete", "m3", 9420],
  liquid: [
    "استهلاك سائل حفر الركائز",
    "Drilling fluid consumption",
    "m3",
    9421,
  ],
} as const;
export const temporaryCategory = divisions.find((c) => c.code === "22")!;
const ancillarySeeds = Object.values(families).map(({ division, items }) => {
  const entries: Record<string, readonly [string, string, UnitId, number]> = {};
  for (const [id, ar, en, unit = "each"] of items)
    entries[id] = [ar, en, unit, id];
  return [
    "ancillary",
    entries,
    divisions.find((c) => c.code === division)!,
  ] as const;
});
function seed(base: Base) {
  for (const [prefix, entries, parent] of [
    ["shallow", foundationItems, foundationCategory],
    ["pile", pileItems, foundationCategory],
    ["temp-pile", pileItems, temporaryCategory],
    ...ancillarySeeds,
    ...relatedSeeds,
  ] as const) {
    for (const [role, [ar, en, unit, n]] of Object.entries(entries)) {
      const id = prefix + "-" + role,
        code = parent.code + ".I" + n;
      if (base.getItem(id) || base.byCode(code)) continue;
      try {
        base.addItem({
          id,
          code,
          categoryId: parent.id,
          version: 1,
          origin: "library",
          name: { ar, en },
          description: { ar, en },
          unit,
          measurement: {
            source: "unspecified",
            method: null,
            deductions: null,
          },
          referenceId: null,
          calculation: bind(ruleFor(unit) ? "both" : "manual", unit, "net"),
        });
      } catch (error) {
        if (
          !base
            .items(parent.id)
            .some(
              (i) => i.unit === unit && (i.name.ar === ar || i.name.en === en),
            )
        )
          throw error;
      }
    }
  }
  return base;
}
export let library = seed(createLibrary({ formulas: rules }));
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
  function restore(target: Base) {
    // Restore pre-existing custom codes first, then revisions of built-in items.
    const revisions: Addition[] = [];
    for (const a of additions) {
      if (
        a.kind === "item" &&
        a.data.origin === "library" &&
        /^(shallow|pile|temp-pile|ancillary|wallwork)-/.test(a.data.id) &&
        a.data.version > 1
      )
        revisions.push(a);
      else apply(target, a);
    }
    seed(target);
    for (const a of revisions) apply(target, a);
  }
  restore(base);
  catalogueVersion = additions.length;
  let saved = raw;
  function save(a: Addition) {
    if (localStorage.getItem(key) !== saved) throw Error("Reload catalogue");
    const check = createLibrary({ formulas: rules });
    restore(check);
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
