import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  createLibrary,
  divisions,
  type ItemDefinition,
  type FormulaLink,
} from "../packages/boq-library/src/index.ts";
import { quantityRule } from "../packages/calculations/src/index.ts";
import { references, type Reference } from "../packages/units/src/index.ts";

// Synthetic fixtures live only in this test, never in the central library.
const name = { ar: "اختبار أول", en: "Test one" };
const child = { id: "sample", parentId: "division-04", code: "04.01", name };
function fixture(): ItemDefinition {
  return {
    id: "sample-item",
    code: "04.I0001",
    categoryId: "division-04",
    version: 1,
    origin: "custom",
    name: { ...name },
    description: { ar: "وصف تجريبي", en: "Test description" },
    unit: "boq.m3",
    referenceId: null,
    measurement: { source: "unspecified", method: null, deductions: null },
    calculation: { mode: "manual", link: null },
  };
}
test("all 23 stable divisions are bilingual, unique and empty", () => {
  const library = createLibrary();
  assert.equal(divisions.length, 23);
  assert.deepEqual(library.children(null), divisions);
  for (const [index, root] of divisions.entries()) {
    const code = String(index + 1).padStart(2, "0");
    assert.equal(root.id, "division-" + code);
    assert.equal(root.code, code);
    assert.ok(/\p{Script=Arabic}/u.test(root.name.ar));
    assert.ok(/[a-z]/i.test(root.name.en));
    assert.deepEqual(library.byCode(code), root);
    assert.deepEqual(library.items(root.id), []);
    assert.deepEqual(library.children(root.id), []);
  }
  assert.equal(library.byCode("06")?.name.ar, "أعمال البناء بالطابوق والبلوك");
  assert.equal(library.byCode("23")?.name.ar, "البنود المالية والتعاقدية");
});
test("multiple levels have stable codes and direct parent lookups", () => {
  const lib = createLibrary();
  let parent = lib.addCategory(child);
  for (let i = 0; i < 6; i++) {
    const sub = lib.addCategory({
      ...child,
      id: "sub-" + i,
      parentId: parent.id,
      code: parent.code + ".07",
    });
    assert.deepEqual(lib.children(parent.id), [sub]);
    parent = sub;
  }
  const entry = lib.addItem({
    ...fixture(),
    categoryId: parent.id,
    code: parent.code + ".I0042",
  });
  assert.equal(lib.byCode(entry.code), entry);
  assert.deepEqual(lib.items(parent.id), [entry]);
  assert.deepEqual(lib.items(child.id), []);
  assert.equal(createLibrary().getItem(entry.id), undefined);
});
test("no orphan, root injection, cycle, skipped level or reused category code", () => {
  const lib = createLibrary();
  for (const bad of [
    { ...child, parentId: "unknown" },
    { ...child, parentId: "sample" },
    { ...child, parentId: null },
    { ...child, id: "division-01" },
    { ...child, code: "03.01" },
    { ...child, code: "04.01.02" },
    { ...child, code: "04.00" },
    { ...child, code: "04.I0001" },
  ])
    assert.throws(() => lib.addCategory(bad as typeof child));
  lib.addCategory(child);
  assert.throws(
    () =>
      lib.addCategory({
        ...child,
        id: "another",
        name: { ar: "ثان", en: "Two" },
      }),
    /code/,
  );
  assert.throws(
    () => lib.addCategory({ ...child, id: "another", code: "04.02" }),
    /name/,
  );
  assert.throws(() => lib.addItem({ ...fixture(), id: child.id }), /ID/);
});
test("item IDs and codes cannot conflict with other items or categories", () => {
  const lib = createLibrary(),
    first = fixture();
  lib.addItem(first);
  assert.throws(() => lib.addItem(first));
  assert.throws(() => lib.addItem({ ...first, id: "division-04" }), /ID/);
  assert.throws(() => lib.addCategory({ ...child, id: first.id }), /ID/);
  assert.throws(
    () =>
      lib.addItem({ ...first, id: "another", name: { ar: "ثان", en: "Two" } }),
    /code/,
  );
  assert.throws(
    () => lib.addItem({ ...first, version: 2, code: "04.I0002" }),
    /identity/,
  );
  assert.throws(() =>
    lib.addItem({ ...first, id: "another", code: "04.01.I0002" }),
  );
  assert.throws(() => lib.addItem({ ...first, version: 3 }), /version/);
});
test("deduplication ignores whitespace, Arabic vowel marks, tatweel and English case", () => {
  const lib = createLibrary();
  const second = { ...fixture(), id: "item-two", code: "04.I0002" };
  lib.addItem(fixture());
  for (const similar of [
    { ar: "اخْتـبار   أول", en: "Two" },
    { ar: "ثان", en: "  TEST  one " },
  ]) {
    assert.throws(() => lib.addItem({ ...second, name: similar }), /name/);
  }
  const added = lib.addItem({ ...second, name: { ar: "ثان", en: "Two" } });
  assert.equal(lib.getItem(second.id), added);
});
test("versioned items preserve immutable bilingual snapshots and the current index", () => {
  const lib = createLibrary(),
    draft = fixture();
  const v1 = lib.addItem(draft);
  Object.assign(draft.name, { ar: "تغيير" });
  assert.equal(v1.name.ar, name.ar);
  assert.ok(Object.isFrozen(v1) && Object.isFrozen(v1.name));
  const v2 = lib.addItem({
    ...fixture(),
    version: 2,
    description: { ar: "تعديل", en: "Revision" },
  });
  assert.equal(lib.getItem(v1.id, 1), v1);
  assert.equal(lib.getItem(v1.id), v2);
  assert.equal(lib.byCode(v1.code), v2);
  assert.deepEqual(lib.items(v1.categoryId), [v2]);
  assert.throws(() =>
    lib.addItem({ ...fixture(), origin: "library", version: 3 }),
  );
});
test("reject incomplete metadata, invalid units, modes and invented rules", () => {
  for (const patch of [
    { version: 0 },
    { origin: "unknown" },
    { categoryId: "missing" },
    { code: "04.I0000" },
    { unit: "fake" },
    { id: " " },
    { name: { en: " ", ar: "اختبار" } },
    { description: { ar: "اختبار" } },
    { measurement: { source: "unspecified", method: name, deductions: null } },
    {
      measurement: { source: "project", method: name, deductions: { en: "" } },
    },
    { calculation: { mode: "automatic", link: null } },
    { calculation: { mode: "manual", link: {} } },
    { calculation: { mode: "unknown", link: null } },
  ]) {
    assert.throws(() =>
      createLibrary().addItem({ ...fixture(), ...patch } as ItemDefinition),
    );
  }
});
test("reference status is derived and project instructions do not become official", () => {
  const lib = createLibrary();
  const forged = {
    ...fixture(),
    referenceId: "iq-boq",
    referenceStatus: "verified",
    measurement: { source: "project" as const, method: name, deductions: null },
  };
  const item = lib.addItem(forged);
  assert.equal(item.referenceStatus, "unavailable");
  assert.equal(item.reference?.number, null);
  assert.equal(item.measurement.deductions, null);
  assert.throws(() =>
    lib.addItem({ ...fixture(), version: 2, referenceId: "missing" }),
  );
  assert.throws(
    () =>
      lib.addItem({
        ...forged,
        version: 2,
        measurement: { source: "reference", method: name, deductions: null },
      }),
    /verified/,
  );
  assert.throws(
    () => createLibrary({ registry: [...references, ...references] }),
    /Duplicate/,
  );
});
test("review and verified reference paths use only isolated test metadata", () => {
  const record: Reference = {
    id: "fixture",
    family: "fixture",
    jurisdiction: "TEST",
    scope: "fixture",
    number: "test",
    edition: "test",
    source: "test",
    clause: "test",
    status: "verified",
  };
  const method = {
    source: "reference" as const,
    method: name,
    deductions: name,
  };
  const draft = { ...fixture(), referenceId: record.id };
  const pending = createLibrary({
    registry: [{ ...record, status: "review" }],
  });
  assert.throws(
    () => pending.addItem({ ...draft, measurement: method }),
    /verified/,
  );
  assert.equal(pending.addItem(draft).referenceStatus, "review");
  assert.throws(() =>
    createLibrary({ registry: [{ ...record, clause: "  " }] }),
  );
  const verified = createLibrary({ registry: [record] }).addItem({
    ...draft,
    measurement: method,
  });
  assert.equal(verified.referenceStatus, "verified");
  assert.deepEqual(verified.reference, record);
  assert.deepEqual(verified.measurement, method);
});
test("existing engine bindings require pinned formula, declared output and explicit contractual mapping", () => {
  const rule = quantityRule("m3", 1);
  const lib = createLibrary({ formulas: [rule] });
  const link: FormulaLink = {
    formulaId: rule.id,
    version: rule.version,
    output: "net",
    mapping: "physical-to-contractual",
  };
  const entry = {
    ...fixture(),
    origin: "library" as const,
    calculation: { mode: "both" as const, link },
  };
  for (const patch of [
    { formulaId: "absent" },
    { version: 2 },
    { output: "unknown" },
    { output: "wasteRate" },
    { mapping: "compatible" as const },
  ]) {
    assert.throws(() =>
      lib.addItem({
        ...entry,
        calculation: { mode: "both", link: { ...link, ...patch } },
      }),
    );
  }
  assert.throws(() => lib.addItem({ ...entry, unit: "boq.ls" }));
  assert.throws(() => lib.addItem({ ...entry, unit: "boq.m2" }));
  const item = lib.addItem(entry);
  assert.deepEqual(item.calculation, entry.calculation);
  const v2 = lib.addItem({
    ...entry,
    version: 2,
    unit: "L",
    calculation: {
      mode: "automatic",
      link: { ...link, mapping: "compatible" },
    },
  });
  assert.equal(v2.calculation.mode, "automatic");
});
