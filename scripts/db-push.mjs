#!/usr/bin/env node
// Pushes db/schema.sql to the Neon database in DATABASE_URL.
// Usage: DATABASE_URL=... npm run db:push
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { getSql } from "./_db.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sql = getSql();
const schema = readFileSync(join(here, "..", "db", "schema.sql"), "utf8");

console.log("Applying schema…");
await sql(schema);
console.log("✅ Schema applied. All Leap tables are ready.");
await sql.end();
