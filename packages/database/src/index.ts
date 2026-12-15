import { openPool } from "./connection.ts";
import type { QueryResultRow } from "pg";

export function decimal(value: string): string {
  if (typeof value !== "string" || !/^-?[0-9]+(?:\.[0-9]+)?$/.test(value))
    throw new TypeError("Expected decimal text");
  return value;
}

// SQL statements are owned by server repositories. Never accept SQL from clients.
type Query = <T extends QueryResultRow = QueryResultRow>(
  sql: string,
  parameters?: unknown[],
) => Promise<T[]>;
export function createDatabase(max = 5) {
  const pool = openPool(max);
  return {
    close: () => pool.end(),
    async withTenant<T>(
      tenantId: string,
      work: (query: Query) => Promise<T>,
    ): Promise<T> {
      if (
        typeof tenantId !== "string" ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(tenantId)
      )
        throw new TypeError("Invalid tenant ID");
      const client = await pool.connect();
      let active = true,
        discard = false;
      const query: Query = async (sql, values = []) => {
        if (!active) throw new Error("Transaction closed");
        const result = await client.query({
          text: sql,
          values,
          queryMode: "extended",
        } as import("pg").QueryConfig);
        return result.rows;
      };
      try {
        await client.query("BEGIN");
        const context = await client.query(
          `SELECT set_config('bunyan.tenant_id', $1, true)
 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls
 AND NOT rolcreaterole AND NOT rolcreatedb
 AND pg_has_role(current_user,'bunyan_runtime','USAGE')
 AND NOT has_schema_privilege('bunyan','CREATE')
 AND NOT has_schema_privilege('bunyan_meta','USAGE')`,
          [tenantId],
        );
        if (context.rowCount !== 1) throw new Error("Unsafe runtime role");
        const result = await work(query);
        active = false;
        const end = await client.query("COMMIT");
        if (end.command !== "COMMIT") throw new Error("Transaction aborted");
        return result;
      } catch (error) {
        active = false;
        try {
          await client.query("ROLLBACK");
        } catch {
          discard = true;
        }
        throw error;
      } finally {
        client.release(discard);
      }
    },
  };
}
