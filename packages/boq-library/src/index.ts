import { createEngine, type Formula } from "@bunyan/calculations";
import { references, type Reference } from "@bunyan/units";
import { divisions } from "./categories.ts";
import type { Bilingual, Category, Item, ItemDefinition } from "./model.ts";
import {
  bilingual,
  calculation,
  citation,
  measurement,
  nameKey,
} from "./validation.ts";

export { divisions };
export { earthworksDivision } from "./categories.ts";
export type * from "./model.ts";

type Sources = Readonly<{
  formulas?: readonly Formula[];
  registry?: readonly Reference[];
}>;

function checkId(id: string) {
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]*$/.test(id))
    throw new TypeError("Invalid canonical ID");
}

function checkCode(parent: Category, code: string, kind: "item" | "category") {
  const prefix = parent.code + ".";
  const pattern =
    kind === "category" ? /^(?!00)[0-9]{2}$/ : /^I(?!0000)[0-9]{4}$/;
  if (
    typeof code !== "string" ||
    !code.startsWith(prefix) ||
    !pattern.test(code.slice(prefix.length))
  )
    throw new TypeError("Code does not match parent or record type");
}

// One in-memory catalogue per scope. Register parents before children and
// append item revisions in order. Existing snapshots never change.
export function createLibrary({
  formulas = [],
  registry = references,
}: Sources = {}) {
  const sources = new Map<string, Reference>();
  for (const record of registry) {
    const ref = citation(record);
    if (sources.has(ref.id)) throw new Error("Duplicate reference ID");
    sources.set(ref.id, ref);
  }
  const modules = structuredClone(formulas);
  // Compile supplied definitions for validation only, without running a calculation.
  createEngine(modules, registry);

  const categories = new Map<string, Category>();
  const revisions = new Map<string, Item[]>();
  const codes = new Map<string, string>();
  const names = new Map<string, string>();

  function reserve(id: string, code: string, scope: string, name: Bilingual) {
    const keys = (["ar", "en"] as const).map((locale) => {
      const key = nameKey(name[locale]);
      if (!key) throw new TypeError("Empty normalized name");
      return JSON.stringify([scope, locale, key]);
    });
    for (const key of keys) {
      const owner = names.get(key);
      if (owner !== undefined && owner !== id)
        throw new Error("Duplicate name within scope");
    }
    const owner = codes.get(code);
    if (owner !== undefined && owner !== id)
      throw new Error("Duplicate classification code");
    // Mutate indexes only after all checks succeed.
    codes.set(code, id);
    for (const key of keys) names.set(key, id);
  }

  function requireCategory(id: string) {
    const parent = categories.get(id);
    if (!parent) throw new Error("Unknown category");
    return parent;
  }

  function registerCategory({ id, code, parentId, name }: Category) {
    checkId(id);
    if (categories.has(id) || revisions.has(id))
      throw new Error("Duplicate ID");
    if (parentId !== null)
      checkCode(requireCategory(parentId), code, "category");
    const category = Object.freeze({
      id,
      code,
      parentId,
      name: bilingual(name),
    });
    reserve(id, code, "category:" + (parentId ?? ""), category.name);
    categories.set(id, category);
    return category;
  }
  for (const root of divisions) registerCategory(root);

  function addCategory(category: Category & { parentId: string }) {
    if (typeof category.parentId !== "string")
      throw new TypeError("A subcategory requires a parent");
    return registerCategory(category);
  }

  function addItem(definition: ItemDefinition) {
    const { id, categoryId, code, version, origin, unit, referenceId } =
      definition;
    checkId(id);
    if (categories.has(id)) throw new Error("Duplicate ID");
    if (origin !== "library" && origin !== "custom")
      throw new TypeError("Invalid origin");
    const history = revisions.get(id) ?? [];
    const first = history[0];
    if (
      first &&
      (first.code !== code ||
        first.categoryId !== categoryId ||
        first.origin !== origin)
    )
      throw new Error("Cannot change item identity");
    if (version !== history.length + 1)
      throw new Error("Expected next item version");
    checkCode(requireCategory(categoryId), code, "item");
    const reference = referenceId === null ? null : sources.get(referenceId);
    if (reference === undefined) throw new Error("Unknown reference");
    const item: Item = Object.freeze({
      id,
      code,
      categoryId,
      version,
      origin,
      unit,
      name: bilingual(definition.name),
      description: bilingual(definition.description),
      referenceId,
      reference,
      referenceStatus: reference?.status ?? "unavailable",
      measurement: measurement(definition.measurement, reference),
      calculation: calculation(definition.calculation, unit, modules),
    });
    reserve(id, code, "item:" + categoryId + ":" + unit, item.name);
    history.push(item);
    revisions.set(id, history);
    return item;
  }

  function getItem(id: string, version?: number) {
    if (
      version !== undefined &&
      (!Number.isSafeInteger(version) || version < 1)
    )
      throw new RangeError("Invalid item version");
    const history = revisions.get(id);
    return version === undefined ? history?.at(-1) : history?.[version - 1];
  }
  return Object.freeze({
    addCategory,
    addItem,
    getItem,
    getCategory: (id: string) => categories.get(id),
    byCode(code: string) {
      const id = codes.get(code);
      return id === undefined ? undefined : (categories.get(id) ?? getItem(id));
    },
    children(parentId: string | null) {
      if (parentId !== null) requireCategory(parentId);
      return [...categories.values()].filter((c) => c.parentId === parentId);
    },
    items(categoryId: string) {
      requireCategory(categoryId);
      return [...revisions.values()]
        .map((history) => history.at(-1)!)
        .filter((item) => item.categoryId === categoryId);
    },
  });
}
export {
  concreteWorks,
  initialConcreteWorksState,
  type ConcreteWorksState,
} from "./concrete.ts";
export * from "./concrete-engine.ts";
export {
  masonryWorks,
  initialMasonryWorksState,
  type MasonryWorksState,
} from "./masonry.ts";
export * from "./masonry-engine.ts";
