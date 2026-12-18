import test from "node:test";
import assert from "node:assert/strict";
import {
  empty,
  blank,
  validate,
  jsonSchema,
} from "../apps/web/src/drawings/schema.ts";
import {
  extract,
  openFile,
  titleBlock,
} from "../apps/web/src/drawings/reader.ts";
import {
  identity,
  conflicts,
  uncertain,
} from "../apps/web/src/drawings/review.ts";
import { earthKeys, earthResult } from "../apps/web/src/drawings/earth.ts";
import { sanitize } from "../apps/api/src/drawing-server.ts";
const pos = { page: 1, x: 0.32, y: 0.1 };
const mark = {
  ...pos,
  kind: "dimension",
  text: "C1 length=٤٠٠٠mm width=٣٠cm height=3m count=2",
};
test("written dimensions retain evidence, unknown units are not guessed", () => {
  const e = extract(mark);
  assert.equal(e.dimensions_m.length, 4);
  assert.equal(e.dimensions_m.width, 0.3);
  assert.equal(e.count, 2);
  assert.equal(e.dimensions_m.diameter, null);
  assert.deepEqual(uncertain(e), []);
  assert.equal(
    extract({ ...mark, text: "C1 width=50" }).dimensions_m.width,
    null,
  );
  assert.deepEqual(titleBlock([{ ...mark, text: "Sheet: A-3" }]), {
    sheet_number: "A-3",
  });
  e.field_evidence[0]!.method = "inferred";
  assert.deepEqual(uncertain(e), ["length"]);
});
test("reject malformed and oversized drawing records, spoofed types and authority", async () => {
  assert(jsonSchema.properties);
  const d = empty("a.pdf"),
    e = extract(mark);
  d.extracted_elements = [e];
  e.calculation_status = "transferred";
  e.review_status = "approved";
  e.additional_properties.waste = 10;
  const clean = sanitize(d, 1).extracted_elements[0]!;
  assert.equal(clean.review_status, "pending");
  assert.equal(clean.calculation_status, "pending");
  assert.equal(clean.additional_properties.waste, undefined);
  assert.throws(() => validate({ ...d, extracted_elements: [e, e] }, 1));
  assert.throws(() =>
    validate({ ...d, drawing: { ...d.drawing, original_unit: "unknown" } }, 1),
  );
  assert.throws(() => sanitize(d, 2));
  e.dimensions_m.width = -1;
  assert.throws(() => validate(d, 1));
  await assert.rejects(
    openFile(new File(["<svg/>"], "scan.png", { type: "image/png" })),
  );
});
test("same tag on plans and details conflicts until reconciled", () => {
  const a = empty("a.pdf"),
    b = empty("b.pdf"),
    e = extract(mark),
    f = extract(mark);
  b.extracted_elements = [f];
  f.tag_or_name = "c1";
  f.dimensions_m.width = 1;
  assert.equal(identity(a, e), identity(b, f));
  assert.match(conflicts(a, e, [b])[0]!, /width/);
  f.review_status = "rejected";
  assert.deepEqual(conflicts(a, e, [b]), []);
});
test("earthwork adapters consume independent envelopes and preserve occupied volume", () => {
  const expected: Record<string, string> = {
    topsoil: "2.4",
    footings: "24",
    strip: "24",
    raft: "24",
    bulk: "24",
    rock: "12",
    trench: "25.32",
    backfill: "2.4",
    underfloor: "2.4",
    imported: "2.4",
    subbase: "2.4",
    compaction: "2.4",
    grading: "12",
  };
  for (const key of earthKeys) {
    const e = blank(pos);
    Object.assign(e, {
      tag_or_name: "F1",
      count: 1,
      library_item_id: key,
      dimensions_m: {
        length: 4,
        width: 3,
        thickness: 0.2,
        depth: 2,
        diameter: 0.2,
      },
      additional_properties: {
        profile: "vertical",
        ground: "10",
        rockTop: "9",
        rockBottom: "7",
        material: "A",
        occupied: "0.1",
        existing: "10",
        design: "9",
        slopeX: "0",
        slopeY: "0",
        direction: "cut",
        wall: "0.01",
        bedding: "0.1",
        invert: "8",
        endGround: "10",
        endInvert: "8",
      },
    });
    const r = earthResult(e, key, key);
    assert.equal(r.gross, expected[key], key);
    if (["backfill", "underfloor", "imported", "subbase"].includes(key))
      assert.equal(r.deductions, "0.1");
    e.count = 2;
    assert.throws(() => earthResult(e, key, key));
  }
});
