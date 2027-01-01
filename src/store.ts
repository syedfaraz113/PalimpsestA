import { collection, model, revision } from "./evidence";
import { isDeepStrictEqual } from "node:util";
import {
  DataSource,
  Entity,
  Column,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  Index,
} from "typeorm";
import {
  Injectable,
  ConflictException,
  BadRequestException,
} from "@nestjs/common";
import { createClient } from "redis";
import {
  Command,
  State,
  decide,
  opening,
  view,
  validateCommand,
} from "./folio";
import { Counter } from "prom-client";
@Entity()
class Catalogue {
  @PrimaryColumn() id!: string;
  @Column() revision!: string;
  @Column("text") content!: string;
}
@Entity()
export class Folio {
  @PrimaryColumn() id!: string;
  @Column("simple-json") state!: State;
}
@Entity()
@Index(["folio", "version"], { unique: true })
@Index(["folio", "key"], { unique: true })
export class Decision {
  @PrimaryGeneratedColumn() seq!: number;
  @Column() folio!: string;
  @Column() version!: number;
  @Column() actor!: string;
  @Column() key!: string;
  @Column("simple-json") command!: Command;
  @Column("simple-json") snapshot!: State;
  @Column() at!: string;
  @Column({ default: "legacy" }) revision!: string;
  @Column({ default: "legacy" }) request!: string;
  @Column("simple-json", { nullable: true }) response?: ReturnType<typeof view>;
}
const url = process.env.DATABASE_URL;
const common = { entities: [Folio, Decision, Catalogue], synchronize: !url };
export const db = new DataSource(
  url
    ? { type: "postgres", url, ...common }
    : {
        type: "sqljs",
        location: process.env.DB_FILE || "palimpsest.sqlite",
        autoSave: true,
        ...common,
      },
);
const hits = new Counter({
  name: "palimpsest_cache_reads_total",
  help: "Read paths",
  labelNames: ["result"],
});
const commits = new Counter({
  name: "palimpsest_decisions_total",
  help: "Decisions",
  labelNames: ["action"],
});
const cache = process.env.REDIS_URL
  ? createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true })
  : null;
cache?.on("error", () => console.warn("Cache offline"));
export async function init() {
  await db.initialize();
  const catalog = db.getRepository(Catalogue);
  await catalog
    .createQueryBuilder()
    .insert()
    .values({
      id: "opening",
      revision,
      content: JSON.stringify({ collection, model }),
    })
    .orIgnore()
    .execute();
  if ((await catalog.findOneByOrFail({ id: "opening" })).revision !== revision)
    throw Error("Use a separate database for this collection/model");
  if (cache)
    void cache.connect().catch(() => console.warn("Cache unavailable"));
}
@Injectable()
export class Ledger {
  private tail = Promise.resolve();
  async events(id: string) {
    return db
      .getRepository(Decision)
      .find({ where: { folio: id }, order: { version: "ASC" } });
  }
  async read(id: string, cut?: number) {
    const live =
      (await db.getRepository(Folio).findOneBy({ id }))?.state ?? opening();
    const version = cut ?? live.version;
    if (!Number.isInteger(version) || version < 0 || version > live.version)
      throw new BadRequestException("Unknown version");
    const k = ["folio-v3", revision, id, version].join(":");
    const cached = cache?.isReady ? await cache.get(k).catch(() => null) : null;
    if (cached) {
      hits.inc({ result: "hit" });
      return JSON.parse(cached);
    }
    hits.inc({ result: "miss" });
    const state =
      version === live.version
        ? live
        : version === 0
          ? opening()
          : (
              await db
                .getRepository(Decision)
                .findOneByOrFail({ folio: id, version })
            ).snapshot;
    const data = view(state, id);
    if (cache?.isReady)
      await cache.set(k, JSON.stringify(data), { EX: 20 }).catch(() => null);
    return data;
  }
  async apply(id: string, c: Command, actor: string, request = "local") {
    validateCommand(c);
    let fresh = false;
    const run = () =>
      db.transaction(async (manager) => {
        const repo = manager.getRepository(Folio);
        if (url) await manager.query("SET LOCAL lock_timeout='3s'");
        if (url)
          await manager.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
            id,
          ]);
        let folio = await repo.findOne({
          where: { id },
          ...(url ? { lock: { mode: "pessimistic_write" as const } } : {}),
        });
        if (!folio) folio = repo.create({ id, state: opening() });
        const journal = manager.getRepository(Decision);
        const prev = await journal.findOneBy({ folio: id, key: c.key });
        if (prev) {
          if (
            prev.actor !== actor ||
            !isDeepStrictEqual(prev.command, JSON.parse(JSON.stringify(c)))
          )
            throw new ConflictException("Key taken");
          return prev.response ?? view(prev.snapshot, id);
        }
        folio.state = decide(folio.state, c, actor);
        await repo.save(folio);
        const response = view(folio.state, id);
        fresh = true;
        await journal.insert({
          request,
          revision,
          response: response as any,
          folio: id,
          version: folio.state.version,
          key: c.key,
          actor,
          command: c,
          snapshot: folio.state,
          at: new Date().toISOString(),
        });
        return response;
      });
    const op = url ? run() : this.tail.then(run);
    if (!url)
      this.tail = op.then(
        () => {},
        () => {},
      );
    const state = await op;
    if (fresh) commits.inc({ action: c.action });

    return state;
  }
}
