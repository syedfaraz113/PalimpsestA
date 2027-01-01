const { Client } = require("pg"),
  assert = require("assert/strict");
const client = () => new Client({ connectionString: process.env.DATABASE_URL });
async function run() {
  const a = client(),
    b = client();
  await a.connect();
  await b.connect();
  try {
    const lock = "SELECT pg_advisory_xact_lock(hashtext($1))";
    await a.query("BEGIN");
    await a.query(lock, ["lock1"]);
    await b.query("BEGIN");
    await b.query("SET LOCAL lock_timeout='250ms'");
    await b.query(lock, ["lock2"]);
    const start = performance.now();
    await assert.rejects(b.query(lock, ["lock1"]), { code: "55P03" });
    console.log(
      "Independent lock succeeded. Same folio timed out in ms",
      performance.now() - start,
    );
    await b.query("ROLLBACK");
    await a.query("ROLLBACK");
    await b.query(lock, ["lock1"]);
    console.log("Lock acquired after release");
    await a.query("BEGIN");
    await a.query("CREATE TEMP TABLE sample (LIKE decision INCLUDING ALL)");
    await a.query(
      `INSERT INTO sample(folio,version,actor,key,command,snapshot,"at") SELECT 'id-'||(i/100),i%100+1,'curator',i::text,'{}',json_build_object('version',i%100+1)::text,now()::text FROM generate_series(0,99999)i`,
    );
    await a.query("ANALYZE sample");
    console.log(
      (
        await a.query(
          "EXPLAIN (ANALYZE,BUFFERS) SELECT snapshot FROM sample WHERE folio='id-42' AND version=7",
        )
      ).rows
        .map((x) => x["QUERY PLAN"])
        .join("\n"),
    );
    await a.query("ROLLBACK");
  } finally {
    await a.end();
    await b.end();
  }
}
run();
