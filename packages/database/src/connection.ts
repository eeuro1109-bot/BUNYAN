import { Pool } from "pg";

// Use a private Unix socket or a verified TLS connection. No URL parsing or logging.
export function openPool(max: number) {
  const { PGHOST: host, PGDATABASE: database, PGUSER: user } = process.env;
  if (!host || !database || !user)
    throw new Error("Set PGHOST, PGDATABASE and PGUSER");
  const pool = new Pool({
    host,
    database,
    user,
    max,
    application_name: "bunyan",
    connectionTimeoutMillis: 5000,
    idle_in_transaction_session_timeout: 30000,
    ssl: host.startsWith("/") ? false : { rejectUnauthorized: true },
    options: "-c search_path=pg_catalog",
  });
  pool.on("error", () => console.error("Idle database connection lost"));
  return pool;
}
