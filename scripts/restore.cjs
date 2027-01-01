// Logical data-only backup into a second empty, disposable PostgreSQL instance.
const { Client } = require("pg"),
  fs = require("fs"),
  assert = require("assert/strict"),
  { execFileSync } = require("child_process");
async function run() {
  if (
    !process.env.RESTORE_URL ||
    !process.env.DATABASE_URL ||
    process.env.RESTORE_URL === process.env.DATABASE_URL
  )
    throw Error("Set different DATABASE_URL and RESTORE_URL");
  const a = new Client({ connectionString: process.env.DATABASE_URL }),
    b = new Client({ connectionString: process.env.RESTORE_URL });
  await a.connect();
  await b.connect();
  try {
    fs.mkdirSync("exports", { recursive: true });
    await a.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const backup = {};
    for (const name of ["catalogue", "folio", "decision"])
      backup[name] = (
        await a.query("SELECT * FROM " + name + " ORDER BY 1")
      ).rows;
    await a.query("COMMIT");
    fs.writeFileSync("exports/backup.json", JSON.stringify(backup));
    assert.equal(
      (await b.query("select to_regclass('folio') as name")).rows[0].name,
      null,
      "Restore requires a fresh destination",
    );
    for (const file of ["schema", "002"])
      await b.query(fs.readFileSync("ops/" + file + ".sql", "utf8"));
    await b.query("BEGIN");
    const data = JSON.parse(fs.readFileSync("exports/backup.json"));
    for (const name of ["catalogue", "folio", "decision"]) {
      await b.query(
        "INSERT INTO " +
          name +
          " SELECT * FROM json_populate_recordset(null::" +
          name +
          ",$1)",
        [JSON.stringify(data[name])],
      );
      assert.deepEqual(
        (await b.query("SELECT * FROM " + name + " ORDER BY 1")).rows,
        backup[name],
      );
    }
    await b.query(
      "SELECT setval('decision_seq_seq',COALESCE(MAX(seq),1),COUNT(*)>0) FROM decision",
    );
    await b.query("COMMIT");
    for (const f of data.folio) {
      const events = (
        await b.query(
          "select * from decision where folio=$1 order by version",
          [f.id],
        )
      ).rows.map((e) => ({
        ...e,
        command: JSON.parse(e.command),
        snapshot: JSON.parse(e.snapshot),
        response: JSON.parse(e.response),
      }));
      const file = "exports/restore-" + f.id + ".json";
      fs.writeFileSync(file, JSON.stringify(events));
      const result = JSON.parse(
        execFileSync(process.execPath, ["scripts/replay.cjs", file]),
      );
      assert.deepEqual(events.at(-1).snapshot, JSON.parse(f.state));
      console.log(
        "Restored and replayed",
        f.id,
        result.version,
        result.phase,
        result.finding.verdict,
      );
    }
  } finally {
    await a.end();
    await b.end();
  }
}
run();
