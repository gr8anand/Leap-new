// Shared DB helper for scripts (push / seed). Mirrors src/lib/db.ts.
import { neon } from "@neondatabase/serverless";
import pg from "pg";

export function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set. Copy .env.example to .env and add your Neon connection string.");
    process.exit(1);
  }
  const isLocal = /@?(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
  const usePg = process.env.LEAP_DB_DRIVER === "pg" || isLocal;

  if (usePg) {
    const pool = new pg.Pool({ connectionString: url, max: 3 });
    const fn = async (query, params) => (await pool.query(query, params ?? [])).rows;
    fn.end = () => pool.end();
    return fn;
  }
  const httpSql = neon(url);
  const fn = async (query, params) => httpSql(query, params ?? []);
  fn.end = () => {};
  return fn;
}
