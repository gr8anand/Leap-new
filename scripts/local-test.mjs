#!/usr/bin/env node
// Local end-to-end test database: spins up an embedded Postgres, applies the
// schema and seeds demo data. Used for development/testing only.
import EmbeddedPostgres from "embedded-postgres";

const PORT = Number(process.env.LEAP_TEST_PORT || 55432);
const DIR = process.env.LEAP_TEST_DIR || "/tmp/leap-pg-data";

const pg = new EmbeddedPostgres({
  databaseDir: DIR,
  user: "postgres",
  password: "postgres",
  port: PORT,
  persistent: true,
});

console.log(`Initialising embedded Postgres in ${DIR}…`);
await pg.initialise();
console.log("Starting…");
await pg.start();
await pg.createDatabase("leap");
console.log(`✅ Postgres ready at postgres://postgres:postgres@localhost:${PORT}/leap`);
// keep alive
setInterval(() => {}, 1 << 30);
