import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createDatabase, decimal } from "../src/index.ts";
import { openPool } from "../src/connection.ts";

if (
  !process.env.PGHOST?.startsWith("/tmp/bunyan-test.") ||
  process.env.PGUSER !== "test_owner"
)
  throw new Error("Run test:db");
const owner = openPool(1);
const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
// Synthetic fixtures in disposable clusters only.
await owner.query(`
 CREATE TABLE bunyan.fixture_parent(tenant_id uuid NOT NULL,id int NOT NULL,PRIMARY KEY(tenant_id,id));
 CREATE TABLE bunyan.fixture(
 tenant_id uuid NOT NULL,id int NOT NULL,qty bunyan.quantity NOT NULL,
 price bunyan.amount NOT NULL, code bunyan.currency_code NOT NULL,rev bunyan.revision NOT NULL,
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,id) REFERENCES bunyan.fixture_parent(tenant_id,id));
 INSERT INTO bunyan.fixture_parent VALUES ('${a}',1),('${a}',2),('${b}',1);
 CALL bunyan_meta.secure_tenant_table('fixture_parent');
 CALL bunyan_meta.secure_tenant_table('fixture');
 GRANT SELECT,INSERT,UPDATE ON bunyan.fixture TO bunyan_runtime;
`);
await owner.end();
const privileged = createDatabase(1);
await assert.rejects(
  privileged.withTenant(a, (q) => q("SELECT 1")),
  /Unsafe runtime role/,
);
await privileged.close();
process.env.PGUSER = "test_app";
const db = createDatabase(1);
after(() => db.close());
const qty = decimal(
  "123456789012345678901234567890.000000000000000000000000000123",
);
const price = decimal("-98765432101234567890.123456789012345678901234567890");
const insert = "INSERT INTO bunyan.fixture VALUES ($1,$2,$3,$4,$5,$6)";
const put = (
  tenant: string,
  rowTenant: string,
  id: number,
  q = qty,
  p = price,
  c = "USD",
  r = 1,
) =>
  db.withTenant(tenant, (query) => query(insert, [rowTenant, id, q, p, c, r]));
const read = (tenant: string) =>
  db.withTenant(tenant, (query) =>
    query("SELECT qty,price FROM bunyan.fixture"),
  );
test("limited runtime connection and tenant context", async () => {
  const [row] = await db.withTenant(a, (q) =>
    q("SELECT current_user, bunyan.tenant_id() AS id"),
  );
  assert.deepEqual(row, { current_user: "test_app", id: a });
  for (const sql of [
    "SELECT * FROM bunyan_meta.migrations",
    "CREATE TABLE bunyan.forbidden(i int)",
  ]) {
    await assert.rejects(
      db.withTenant(a, (q) => q(sql)),
      { code: "42501" },
    );
  }
  await assert.rejects(read("invalid"), TypeError);
});
test("exact decimal round trip with more than 50 significant digits", async () => {
  await put(a, a, 1);
  assert.deepEqual(await read(a), [{ qty, price }]);
  assert.throws(() => decimal("1e2"));
});
test("same pooled connection isolates concurrent callers and denies tenant reassignment", async () => {
  assert.deepEqual(await read(b), []);
  await put(b, b, 1, "0.01", "1.20");
  const [left, right] = await Promise.all([read(a), read(b)]);
  assert.deepEqual(left, [{ qty, price }]);
  assert.deepEqual(right, [{ qty: "0.01", price: "1.20" }]);
  await assert.rejects(put(b, a, 2), { code: "42501" });
  await assert.rejects(
    db.withTenant(a, (q) => q("UPDATE bunyan.fixture SET tenant_id=$1", [b])),
    { code: "42501" },
  );
});
test("missing context returns no rows", async () => {
  const bare = openPool(1);
  try {
    assert.deepEqual(
      (await bare.query("SELECT * FROM bunyan.fixture")).rows,
      [],
    );
  } finally {
    await bare.end();
  }
});
test("composite FK and uniqueness protect tenant boundaries", async () => {
  await assert.rejects(put(b, b, 2), { code: "23503" });
  await assert.rejects(put(a, a, 1), { code: "23505" });
});
test("reject nonfinite numbers, malformed currency and invalid revision", async () => {
  for (const bad of ["NaN", "Infinity", "-Infinity"]) {
    await assert.rejects(put(a, a, 2, bad), { code: "23514" });
    await assert.rejects(put(a, a, 2, qty, bad), { code: "23514" });
  }
  await assert.rejects(put(a, a, 2, qty, price, "us"), { code: "23514" });
  await assert.rejects(put(a, a, 2, qty, price, "USD", 0), { code: "23514" });
});
test("rollback on callback failure and transaction handle expiry", async () => {
  let stale: () => Promise<unknown> = async () => {};
  await assert.rejects(
    db.withTenant(a, async (query) => {
      stale = () => query("SELECT 1");
      await query(insert, [a, 2, qty, price, "USD", 1]);
      throw new Error("cancel");
    }),
    /cancel/,
  );
  await assert.rejects(stale(), /closed/);
  assert.equal((await read(a)).length, 1);
});
