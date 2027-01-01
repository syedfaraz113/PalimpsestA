import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
  Module,
  Param,
  Query,
  Req,
  Injectable,
  ExecutionContext,
  BadRequestException,
  UnauthorizedException,
  ValidationPipe,
  Header,
} from "@nestjs/common";
import { static as files, Request, Response, NextFunction } from "express";
import { compare, hashSync } from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID, randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { collectDefaultMetrics, register, Histogram } from "prom-client";
import { init, db, Ledger } from "./store";
import { Command, Login } from "./folio";
import {
  collection,
  model,
  revision,
  probability,
  recommend,
  analyse,
  inspect,
  Reading,
} from "./evidence";
function version(at?: string) {
  if (at === undefined) return undefined;
  if (typeof at !== "string" || !/^\d+$/.test(at))
    throw new BadRequestException("Invalid version");
  return Number(at);
}
const instance = process.env.INSTANCE || hostname();
const secret = process.env.JWT_SECRET || randomBytes(48).toString("hex");
if (
  process.env.DATABASE_URL &&
  (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
)
  throw new Error("Set a shared signing key");
const credentials = new Map(
  ["curator", "examiner", "historian"].map((role) => {
    const pass = process.env[role.toUpperCase() + "_PASSWORD"];
    if (process.env.DATABASE_URL && !pass)
      throw new Error("Configure role passwords");
    return [role, hashSync(pass || role + "-local", 10)];
  }),
);
const auth = { issuer: "palimpsest", audience: "console" };
const latency = new Histogram({
  name: "palimpsest_http_seconds",
  help: "HTTP latency",
  labelNames: ["method", "status"],
  buckets: [0.005, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});
collectDefaultMetrics();
@Injectable()
class Session {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    try {
      const payload = jwt.verify(
        (req.headers.authorization || "").replace(/^Bearer /, ""),
        secret,
        { ...auth, algorithms: ["HS256"] },
      );
      req.actor = payload.sub;
    } catch {
      throw new UnauthorizedException();
    }
    if (req.params.id && !/^[a-z0-9-]{1,40}$/.test(req.params.id))
      throw new BadRequestException("Invalid folio");
    return true;
  }
}
@Controller()
class Public {
  @Get("health") async health() {
    await db.query("SELECT 1");
    return {
      ok: true,
      node: instance,
      release: process.env.RELEASE || "local",
      revision,
    };
  }
  @Get("metrics")
  @Header("Content-Type", "text/plain; version=0.0.4")
  metrics() {
    return register.metrics();
  }
  @Post("login") async login(@Body() input: Login) {
    if (!(await compare(input.password, credentials.get(input.name)!)))
      throw new UnauthorizedException();
    return {
      role: input.name,
      token: jwt.sign({}, secret, {
        ...auth,
        subject: input.name,
        expiresIn: "45m",
      }),
    };
  }
}
@Controller("api")
@UseGuards(Session)
class ConsoleApi {
  constructor(private readonly ledger: Ledger) {}
  @Post("predict") predict(
    @Body() x: { ink: number; fibres: number; gap: number },
  ) {
    if (
      !x ||
      Object.keys(x).length !== 3 ||
      ![x.ink, x.fibres, x.gap].every(
        (v, i) => Number.isFinite(v) && v >= 0 && v <= (i === 2 ? 25 : 100),
      )
    )
      throw new BadRequestException();
    return { p: probability(x), revision };
  }
  @Get("collection") collection() {
    return { ...collection, model, revision };
  }
  @Get("folio/:id/plan") async plan(
    @Param("id") id: string,
    @Query("at") at?: string,
  ) {
    const s = await this.ledger.read(id, version(at));
    return {
      folio: id,
      version: s.version,
      revision,
      ...recommend(s),
      cheapest: recommend(s, true).choices[0]?.id,
    };
  }
  @Get("folio/:id/analysis") async analysis(
    @Param("id") id: string,
    @Query("at") at?: string,
    @Query("omit") omit?: string,
    @Query("allowance") allowance?: string,
    @Query("ranking") ranking?: string,
  ) {
    const s = await this.ledger.read(id, version(at));
    if (
      (omit && !collection.tests.some((t) => t.id === omit)) ||
      (ranking && ranking !== "constant") ||
      (allowance !== undefined && version(allowance)! > 12)
    )
      throw new BadRequestException();
    return {
      folio: id,
      version: s.version,
      revision,
      model: model.version,
      ...analyse(
        s.readings.filter((r: Reading) => r.test !== omit),
        version(allowance),
        ranking === "constant",
      ),
    };
  }
  @Post("folio/:id/check") async check(
    @Param("id") id: string,
    @Body() input: { key: string },
    @Query("at") at?: string,
  ) {
    if (typeof input?.key !== "string" || Object.keys(input).length !== 1)
      throw new BadRequestException();
    const s = await this.ledger.read(id, version(at));
    return inspect(input.key, s.readings);
  }
  @Get("folio/:id") state(@Param("id") id: string, @Query("at") at?: string) {
    return this.ledger.read(id, version(at));
  }
  @Get("folio/:id/events") events(@Param("id") id: string) {
    return this.ledger.events(id);
  }
  @Post("folio/:id") command(
    @Param("id") id: string,
    @Body() c: Command,
    @Req() req: Request & { actor: string },
  ) {
    return this.ledger.apply(
      id,
      c,
      req.actor,
      String(req.res?.getHeader("X-Request-Id")),
    );
  }
}
@Module({ controllers: [Public, ConsoleApi], providers: [Session, Ledger] })
class App {}
async function main() {
  await init();
  const app = await NestFactory.create(App);
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.use((req: Request, res: Response, next: NextFunction) => {
    const request = randomUUID(),
      stop = latency.startTimer();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Request-Id", request);
    res.setHeader("X-Node", instance);
    res.on("finish", () => {
      const seconds = stop({
        method: req.method,
        status: String(res.statusCode),
      });
      console.log(
        JSON.stringify({
          request,
          node: instance,
          release: process.env.RELEASE || "local",
          revision,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          seconds,
        }),
      );
    });
    next();
  });
  app.use(files("public"));
  await app.listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
  );
}
void main();
