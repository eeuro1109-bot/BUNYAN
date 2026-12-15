import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { openPool } from "./connection.ts";
const folder = new URL("../migrations/", import.meta.url);
const pool = openPool(1);
async function migrate() {
  const files = (await readdir(folder))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  if (!files.length) throw new Error("Missing migrations");
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout='10s'");
    await db.query("SELECT pg_advisory_xact_lock(62019,1)");
    const {
      rows: [role],
    } =
      await db.query(`SELECT current_user=pg_get_userbyid(datdba) AND NOT rolsuper
 AND NOT rolbypassrls AND NOT pg_has_role(current_user,'bunyan_runtime','MEMBER') AS allowed
 FROM pg_database JOIN pg_roles ON rolname=current_user WHERE datname=current_database()`);
    if (!role?.allowed)
      throw new Error("Dedicated non-superuser database owner required");
    await db.query(`CREATE SCHEMA IF NOT EXISTS bunyan_meta;
 REVOKE ALL ON SCHEMA bunyan_meta FROM PUBLIC;
 CREATE TABLE IF NOT EXISTS bunyan_meta.migrations(
 name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
 )`);
    const history = (
      await db.query(
        "SELECT name,sha256 FROM bunyan_meta.migrations ORDER BY name",
      )
    ).rows;
    if (history.length > files.length)
      throw new Error("Incomplete migration history");
    for (const [i, file] of files.entries()) {
      if (
        !/^\d{4}_[a-z0-9_]+\.sql$/.test(file) ||
        Number(file.slice(0, 4)) !== i + 1
      )
        throw new Error("Invalid migration sequence");
      const sql = await readFile(new URL(file, folder), "utf8");
      const hash = createHash("sha256").update(sql).digest("hex");
      if (i < history.length) {
        if (history[i].name !== file || history[i].sha256 !== hash)
          throw new Error("Migration history mismatch");
        continue;
      }
      await db.query(sql);
      await db.query(
        "INSERT INTO bunyan_meta.migrations(name,sha256) VALUES ($1,$2)",
        [file, hash],
      );
    }
    await db.query("COMMIT");
    console.log("Migrations applied:", files.length - history.length);
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
try {
  await migrate();
} catch (error) {
  console.error(
    "Migration failed",
    error instanceof Error && "code" in error
      ? error.code
      : "Check configuration, ownership and migration integrity",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
