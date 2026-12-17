import test from "node:test";
import assert from "node:assert/strict";
import {
  createBOQ,
  type NewEntry,
  type Material,
} from "../apps/web/src/boq/store.ts";
import { earth, construction } from "../apps/web/src/boq/adapters.ts";
import { csv, workbook } from "../apps/web/src/boq/export.ts";
import * as concrete from "../apps/web/src/concrete/model.ts";
import * as masonry from "../apps/web/src/masonry/model.ts";
import { divisions } from "../packages/boq-library/src/categories.ts";
const item: NewEntry = {
  ar: "خرسانة",
  categoryId: "division-04",
  gross: "100",
  unit: "m3",
  waste: "5",
};
test("BOQ cash and quantity independence, ordering, undo and validation", () => {
  const store = createBOQ();
  const [id] = store.addBOQItem(item);
  assert.equal(store.getProjectTotal().unpriced, 1);
  assert.equal(store.getBOQItems()[0]?.supply, "105");
  store.updateBOQItem(id!, { price: "150000" });
  assert.equal(String(store.getProjectTotal().total), "15000000");
  assert.throws(() => store.updateBOQItem(id!, { payable: "105" }));
  store.updateBOQItem(id!, {
    payable: "105",
    reason: "variation",
    evidence: "CO-01",
  });
  assert.equal(String(store.getProjectTotal().total), "15750000");
  for (const gross of ["-1", "NaN", "", "Infinity"])
    assert.throws(() => store.addBOQItem({ ...item, gross }));
  const [copy] = store.duplicateBOQItem(id!);
  store.move(copy!, -1);
  const used = () =>
    store.getCategoryTotals().filter((g) => g.items.length)[0]!.items;
  assert.equal(used()[1]?.number, "04-002");
  assert.equal(used()[1]?.id, id);
  store.removeBOQItem(copy!);
  assert.equal(used()[0]?.number, "04-001");
  store.undo();
  assert.equal(used().length, 2);
});
test("new division, isolated restoration, migration and corruption", () => {
  const map = new Map<string, string>();
  const db = {
    getItem: (k: string) => map.get(k),
    setItem: (k: string, v: string) => map.set(k, v),
  } as unknown as Storage;
  const categories = [
    ...divisions,
    { ...divisions[0]!, id: "new", code: "99", parentId: divisions[0]!.id },
  ];
  const open = () => createBOQ("a", db, categories);
  open().addBOQItem({ ...item, categoryId: "new" });
  assert.equal(
    open()
      .getCategoryTotals()
      .find((g) => g.category.id === "new")?.items[0]?.number,
    "99-001",
  );
  assert.equal(createBOQ("b", db).getBOQItems().length, 0);
  db.setItem(
    "bunyan.boq:a",
    JSON.stringify({ version: 1, items: open().getBOQItems() }),
  );
  assert.equal(open().getBOQItems().length, 1);
  db.setItem("bunyan.boq:a", "{");
  assert.equal(open().warning, "restore");
});
test("compatible units, diameters, specification, assembly and inclusive supply", () => {
  const store = createBOQ();
  const steel: Material = {
    name: "حديد",
    materialId: "bar",
    variant: "12",
    unit: "t",
    netQuantity: "1",
    supplyQuantity: "1.05",
    quantityBasis: "inclusive",
    wastePercentage: "5",
    assembly: "a",
  };
  const x = {
    ...item,
    calculatorId: "test",
    recordId: "a",
    materials: [
      steel,
      { ...steel, unit: "kg" as const },
      { ...steel, variant: "16" },
      { ...steel, specification: "X" },
      { ...steel, role: "composite" as const },
    ],
  };
  store.addBOQItem([x, x]);
  assert.equal(store.getMaterialTotals().length, 3);
  assert.equal(String(store.getMaterialTotals()[0]?.supply), "1051.05");
});
test("adapter coverage for earthworks, masonry and concrete", () => {
  const s = createBOQ();
  const line = {
    id: "x",
    planned: "3",
    actual: "2",
    accepted: "1",
    approval: "A",
    contract: "C",
    unit: "m3",
    exception: "",
    audit: "{}",
    basis: "bank",
    zones: ["z"],
  };
  const keys = [
    "soilLines",
    "footingLines",
    "stripLines",
    "raftLines",
    "trenchLines",
    "bulkLines",
    "fillLines",
    "compactionLines",
  ] as const;
  const batch = [
    earth("lines", { ...line, work: "clearing" }),
    ...keys.map((k) => earth(k, line)),
    earth("bulkLines", { ...line, rock: true }),
    earth("bulkLines", { ...line, grading: true }),
    earth("fillLines", { ...line, grading: true, id: "y" }),
    ...["floor", "imported", "subbase"].map((k) =>
      earth("fillLines", { ...line, [k]: true }),
    ),
  ];
  s.addBOQItem(batch);
  s.addBOQItem(batch);
  assert.equal(s.getBOQItems().length, batch.length);
  for (const item of concrete.items) {
    const d = concrete.start(item);
    Object.assign(d.fields, {
      lengthM: "2",
      widthM: "1",
      heightM: "2",
      thicknessM: "0.1",
      inclinedLengthM: "3",
      stepCount: "2",
      riserM: "0.15",
      treadM: "0.3",
      pieceM3: "1",
      contactAreaM2: "2",
      billing: "separate",
      ...(item.requiredInputs.some((k) => k === "contractClause")
        ? { clause: "C" }
        : {}),
    });
    s.addBOQItem(construction(concrete.calculate(d, item.id)));
  }
  for (const item of masonry.items) {
    const d = masonry.start(item);
    Object.assign(d.f, {
      length: "3",
      height: "2",
      width: "1",
      thickness: d.f.thickness || "12",
      wet: "0.1",
      units: "10",
      clause: "C",
    });
    s.addBOQItem(construction(masonry.calculate(d, item.id)));
  }
  assert.equal(
    s.getBOQItems().length,
    batch.length + concrete.items.length + masonry.items.length,
  );
});
test("BOM, injection protection and XLSX archive", () => {
  const rows = [["=1+2", "العراق", 2]];
  assert.ok(csv(rows).startsWith("\ufeff\"'=1+2"));
  assert.deepEqual(
    [...workbook([{ name: "البناء", rows }], true).slice(0, 2)],
    [80, 75],
  );
});
