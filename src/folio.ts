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
  Reading,
  collection,
  collectionRevision,
  revision,
  inventory,
  model,
  analyse,
  remaining,
  patchInventory,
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

export type RevisionEntry = {
  test: string;
  fromAnswer: string;
  toAnswer: string;
  fromRevision: number;
  toRevision: number;
  reason: string;
  actor: string;
  version: number;
};

export type State = Position & {
  phase: "Sealed" | "Study" | "Pending" | "Review" | "Published";
  version: number;
  pending: string;
  revisions?: RevisionEntry[];
};

export function opening(): State {
  return {
    phase: "Sealed",
    version: 0,
    pending: "",
    budget: collection.budget,
    readings: [],
    revisions: [],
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
      throw new BadRequestException(
        k === "reason" && c.action === "revise"
          ? "Revision requires a nonempty reason (maximum 500 characters)"
          : c.action === "authorise"
            ? "Action authorise requires test and rejects answer or reason"
            : required.includes(k)
              ? "Invalid " + k
              : "Action " + c.action + " does not accept " + k,
      );
  }
  if (c.test && !collection.tests.some((t) => t.id === c.test))
    throw new BadRequestException("Unknown test");
  if (c.action === "revise" && c.answer === "blank")
    throw new BadRequestException("Cannot revise to blank");
}
export const validateCommandPayload = validateCommand;
export function canonicalCommand(c: Command) {
  return {
    key: c.key,
    version: c.version,
    action: c.action,
    test: c.test ?? null,
    answer: c.answer ?? null,
    reason: c.reason?.trim() ?? null,
  };
}

export function decide(before: State, c: Command, actor: string): State {
  validateCommandPayload(c);

  const role =
    c.action === "record" || c.action === "revise"
      ? "examiner"
      : c.action === "publish"
        ? "historian"
        : "curator";
  if (actor !== role) {
    throw new ForbiddenException(
      `Action '${c.action}' is restricted to role '${role}'`,
    );
  }
  if (c.version !== before.version) {
    throw new ConflictException(
      `Version conflict: expected ${before.version}, received ${c.version}`,
    );
  }
  if (before.phase === "Published") {
    throw new ConflictException("Published folio is immutable");
  }

  const s: State = structuredClone(before);
  if (!s.revisions) s.revisions = [];

  if (s.phase === "Sealed" && c.action === "open") {
    s.phase = "Study";
  } else if (s.phase === "Study" && c.action === "authorise") {
    const currentFinding = analyse(s.readings);
    if (currentFinding.verdict === "Conflict") {
      throw new ConflictException(
        "New authorisations are suspended while the folio is in Conflict",
      );
    }
    const t = remaining(s).find((x) => x.id === c.test);
    if (!t) {
      const known = collection.tests.find((x) => x.id === c.test);
      if (!known) throw new BadRequestException("Unknown inspection");
      throw new ConflictException(
        `Inspection ${c.test} is unavailable (budget, patch, or already used)`,
      );
    }
    s.pending = t.id;
    s.budget -= t.cost;
    s.phase = "Pending";
  } else if (s.phase === "Pending" && c.action === "record") {
    if (c.test !== s.pending) {
      throw new BadRequestException(
        `Pending inspection is ${s.pending}, not ${c.test}`,
      );
    }
    if (c.answer === "blank" && s.readings.some((r) => r.answer === "blank")) {
      throw new ConflictException(
        "At most one blank reading may occur per folio",
      );
    }
    const reading: Reading = {
      test: s.pending,
      answer: c.answer!,
      revision: 1,
      actor,
    };
    s.readings.push(reading);
    s.pending = "";
    s.phase = "Study";
  } else if (s.phase === "Study" && c.action === "revise") {
    const r = s.readings.find((x) => x.test === c.test);
    if (!r) {
      throw new BadRequestException(`No recorded reading found for ${c.test}`);
    }
    if (r.answer === "blank") {
      throw new BadRequestException(
        "A blank reading cannot be turned into evidence by transcription revision",
      );
    }
    if (c.answer === r.answer) {
      throw new BadRequestException(
        "Transcript revision must change the answer to the opposite value",
      );
    }
    const nextRev = r.revision + 1;
    s.revisions.push({
      test: r.test,
      fromAnswer: r.answer,
      toAnswer: c.answer!,
      fromRevision: r.revision,
      toRevision: nextRev,
      reason: c.reason!.trim(),
      actor,
      version: s.version + 1,
    });
    r.answer = c.answer!;
    r.revision = nextRev;
    r.actor = actor;
    r.reason = c.reason!.trim();
  } else if (c.action === "submit" && s.phase === "Study") {
    s.phase = "Review";
  } else if (c.action === "publish" && s.phase === "Review") {
    s.phase = "Published";
  } else {
    throw new ConflictException(
      `Action '${c.action}' is unavailable in phase '${s.phase}'`,
    );
  }

  s.version++;
  return s;
}

export function view(
  s: State,
  folioId?: string,
  options?: { allowance?: number; useConstantModel?: boolean },
) {
  const avail = remaining(s);
  const finding = analyse(s.readings, {
    folio: folioId,
    version: s.version,
    allowance: options?.allowance,
    useConstantModel: options?.useConstantModel,
  });
  return {
    ...s,
    folio: folioId ?? null,
    revision,
    model: model.version,
    freePatches: inventory(s),
    collectionRevision,
    modelVersion: options?.useConstantModel
      ? "constant-baseline"
      : model.version,
    available:
      s.phase !== "Study" || finding.verdict === "Conflict"
        ? []
        : avail.map((t) => t.id),
    patches: patchInventory(s),
    finding,
  };
}
