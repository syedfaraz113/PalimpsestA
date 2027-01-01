import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import {
  IsString,
  Length,
  Matches,
  Min,
  IsOptional,
  IsInt,
  IsIn,
} from "class-validator";
import {
  Position,
  collection,
  analyse,
  remaining,
  inventory,
  revision,
  model,
} from "./evidence";
export class Login {
  @IsIn(["curator", "examiner", "historian"]) name!: string;
  @IsString() @Length(8, 120) password!: string;
}
export class Command {
  @Matches(/^[A-Za-z0-9_-]{1,80}$/) key!: string;
  @IsInt() @Min(0) version!: number;
  @IsIn(["open", "authorise", "record", "revise", "submit", "publish"])
  action!: string;
  @IsOptional() @IsString() test?: string;
  @IsOptional() @IsIn(["yes", "no", "blank"]) answer?: string;
  @IsOptional() @IsString() reason?: string;
}
export type State = Position & {
  phase: string;
  version: number;
  pending: string;
};
export function opening(): State {
  return {
    phase: "Sealed",
    version: 0,
    pending: "",
    budget: collection.budget,
    readings: [],
  };
}
export function validateCommand(c: Command) {
  const keys: Record<string, string[]> = {
    open: [],
    authorise: ["test"],
    record: ["test", "answer"],
    revise: ["test", "answer", "reason"],
    submit: [],
    publish: [],
  };
  const required = keys[c.action];
  for (const k of ["test", "answer", "reason"] as const) {
    const v = c[k];
    if (
      required.includes(k)
        ? typeof v !== "string" || !v.trim() || v.length > 500
        : v !== undefined
    )
      throw new BadRequestException("Invalid " + k + " for " + c.action);
  }
  if (c.test && !collection.tests.some((t) => t.id === c.test))
    throw new BadRequestException("Unknown test");
  if (c.action === "revise" && c.answer === "blank")
    throw new BadRequestException("Cannot revise to blank");
}
export function decide(before: State, c: Command, actor: string) {
  validateCommand(c);
  const role =
    c.action === "record" || c.action === "revise"
      ? "examiner"
      : c.action === "publish"
        ? "historian"
        : "curator";
  if (actor !== role) throw new ForbiddenException();
  if (c.version !== before.version)
    throw new ConflictException("Version conflict");
  const s = structuredClone(before);
  if (s.phase === "Sealed" && c.action === "open") s.phase = "Study";
  else if (s.phase === "Study" && c.action === "authorise") {
    if (!analyse(s.readings).total)
      throw new ConflictException("Conflict suspends inspections");
    const t = remaining(s).find((t) => t.id === c.test);
    if (!t) throw new ConflictException("Inspection unavailable");
    s.pending = t.id;
    s.budget -= t.cost;
    s.phase = "Pending";
  } else if (s.phase === "Pending" && c.action === "record") {
    if (!c.answer || c.test !== s.pending)
      throw new BadRequestException("Check pending inspection");
    if (c.answer === "blank" && s.readings.some((r) => r.answer === "blank"))
      throw new ConflictException("Blank already used");
    s.readings.push({ test: s.pending, answer: c.answer, revision: 1 });
    s.pending = "";
    s.phase = "Study";
  } else if (s.phase === "Study" && c.action === "revise") {
    const r = s.readings.find((x) => x.test === c.test);
    if (!r || !c.answer || !c.reason?.trim())
      throw new BadRequestException("Reading and reason required");
    if (r.answer === "blank" || r.answer === c.answer)
      throw new ConflictException("Only opposite nonblank answers allowed");
    r.answer = c.answer;
    r.revision++;
  } else if (c.action === "submit" && s.phase === "Study") s.phase = "Review";
  else if (c.action === "publish" && s.phase === "Review")
    s.phase = "Published";
  else throw new ConflictException("Action unavailable");
  s.version++;
  return s;
}
export function view(s: State, id = "") {
  const finding = analyse(s.readings);
  return {
    ...s,
    folio: id,
    revision,
    model: model.version,
    freePatches: inventory(s),
    available:
      s.phase === "Study" && finding.total ? remaining(s).map((t) => t.id) : [],
    finding,
  };
}
