import "reflect-metadata";
import { DataSource, MigrationInterface, QueryRunner } from "typeorm";
import { readFileSync } from "node:fs";
// Both Compose and TypeORM use the same schema. TypeORM owns the wrapping transaction.
class InitialArchive1700000000001 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(readFileSync("ops/schema.sql", "utf8"));
  }
  async down() {
    throw Error("Restore an independent pre-upgrade backup to roll back");
  }
}
class JournalIntegrity1700000000002 implements MigrationInterface {
  async up(q: QueryRunner) {
    const sql = readFileSync("ops/002.sql", "utf8")
      .replace(/^BEGIN;/, "")
      .replace(/COMMIT;\s*$/, "");
    await q.query(sql);
  }
  async down() {
    throw Error("Restore an independent pre-upgrade backup to roll back");
  }
}
async function migrate() {
  if (!process.env.DATABASE_URL)
    throw Error("Set DATABASE_URL on the migration host");
  const db = new DataSource({
    type: "postgres",
    url: process.env.DATABASE_URL,
    migrations: [InitialArchive1700000000001, JournalIntegrity1700000000002],
  });
  await db.initialize();
  try {
    const applied = await db.runMigrations({ transaction: "all" });
    console.log(
      "Applied migrations",
      applied.map((x) => x.name),
    );
  } finally {
    await db.destroy();
  }
}
void migrate();
