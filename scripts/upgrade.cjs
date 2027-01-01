const { Client } = require("pg"),
  fs = require("fs"),
  a = require("assert/strict");
async function run() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const schema = "verify_" + Date.now();
  try {
    await client.query("CREATE SCHEMA " + schema);
    await client.query("SET search_path TO " + schema);
    const sql = (n) =>
      client.query(fs.readFileSync("ops/" + n + ".sql", "utf8"));
    await sql("schema");
    const state = {
      version: 1,
      budget: 4,
      pending: "",
      phase: "Study",
      readings: [],
    };
    await client.query("INSERT INTO folio VALUES ('upgrade',$1)", [state]);
    await client.query(
      "INSERT INTO decision(folio,version,actor,key,command,snapshot,\"at\") VALUES ('upgrade',1,'curator','start',$1,$2,'legacy')",
      [{ action: "open", version: 0, key: "start" }, state],
    );
    await sql("002");
    await sql("002");
    const r = (
      await client.query("SELECT * FROM decision WHERE folio='upgrade'")
    ).rows[0];
    a.deepEqual(JSON.parse(r.snapshot), state);
    a.equal(r.revision, "legacy");
    await a.rejects(
      client.query("UPDATE decision SET actor='examiner'"),
      /Append only/,
    );
    console.log(
      "PASS isolated schema, v1 row preserved after two migrations, legacy flagged, edit rejected",
    );
  } finally {
    await client.query("ROLLBACK");
    await client.query("DROP SCHEMA " + schema + " CASCADE");
    await client.end();
  }
}
run();
