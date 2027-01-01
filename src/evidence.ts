import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

export type Strip = {
  id: string;
  words: string;
  slots: number[];
  marks: string;
  ink: number;
  fibres: number;
  level: number;
  turn: boolean;
};

export type Fact = { kind: string; a: string; b: string };
export type Card = Fact & { box: string; yes: boolean };
export type Probe = Fact & { id: string; cost: number; patches: string[] };

export type Collection = {
  name: string;
  length: number;
  budget: number;
  allowance: number;
  fragments: Strip[];
  cards: Card[];
  tests: Probe[];
};

export type Reading = {
  test: string;
  answer: string;
  revision: number;
  actor?: string;
  reason?: string;
  updatedAt?: string;
};

export type Position = {
  budget: number;
  readings: Reading[];
  pending?: string;
};

export type ModelRecord = {
  version: string;
  method?: string;
  w: number[];
  constantRate?: number;
  brier: number;
  trainingRows: number;
  [k: string]: unknown;
};

const PROB_MIN = 1e-9;
const PROB_MAX = 1 - 1e-9;
const PLAN_EPS = 1e-9;

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));
export const clampProb = (p: number) => clamp(p, PROB_MIN, PROB_MAX);
const asciiCmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function validateCollection(col: Collection): void {
  if (!col || typeof col !== "object")
    throw new Error("Collection must be an object");
  if (!col.name || typeof col.name !== "string")
    throw new Error("Collection name required");
  if (!Number.isInteger(col.length) || col.length < 4 || col.length > 7)
    throw new Error("Collection row length must be an integer between 4 and 7");
  if (!Number.isInteger(col.budget) || col.budget < 0 || col.budget > 6)
    throw new Error("Collection budget must be an integer between 0 and 6");
  if (!Number.isInteger(col.allowance) || col.allowance < 0)
    throw new Error("Collection allowance must be a non-negative integer");
  if (
    !Array.isArray(col.fragments) ||
    col.fragments.length !== 2 * col.length ||
    col.fragments.length > 14
  )
    throw new Error("Fragments must have length 2 * row length and at most 14");
  const fragIds = new Set<string>();
  for (const f of col.fragments) {
    if (
      !/^[a-zA-Z0-9_]{1,24}$/.test(f.id) ||
      typeof f.turn !== "boolean" ||
      !f.id ||
      fragIds.has(f.id)
    )
      throw new Error(`Duplicate or empty fragment id: ${f.id}`);
    fragIds.add(f.id);
    if (typeof f.words !== "string" || !f.words.trim())
      throw new Error(`Fragment ${f.id} missing words`);
    if (typeof f.marks !== "string" || f.marks.length !== 2)
      throw new Error(`Fragment ${f.id} must have 2-char marks`);
    if (
      !Array.isArray(f.slots) ||
      f.slots.length === 0 ||
      f.slots.some((s) => !Number.isInteger(s) || s < 0 || s >= col.length)
    )
      throw new Error(`Fragment ${f.id} has invalid slots`);
    if (
      ![f.ink, f.fibres, f.level].every(Number.isFinite) ||
      f.ink < 0 ||
      f.ink > 100 ||
      f.fibres < 0 ||
      f.fibres > 100
    )
      throw new Error(`Fragment ${f.id} ink/fibres out of [0,100]`);
    if (f.level < 0 || f.level > 25)
      throw new Error(`Fragment ${f.id} level out of [0,25]`);
  }
  for (const reqId of ["A", "B", "Q", "W", "N"]) {
    if (!fragIds.has(reqId))
      throw new Error(`Required fragment ${reqId} missing`);
  }
  const validKinds = new Set(["upper", "same", "turned", "before"]);
  if (!Array.isArray(col.cards) || col.cards.length > 12)
    throw new Error("Cards must be an array of at most 12 entries");
  for (const c of col.cards) {
    if (
      typeof c.yes !== "boolean" ||
      !c.box ||
      !validKinds.has(c.kind) ||
      !fragIds.has(c.a)
    )
      throw new Error(`Invalid card in box ${c.box}`);
    if ((c.kind === "same" || c.kind === "before") && !fragIds.has(c.b))
      throw new Error(
        `Card in box ${c.box} references unknown fragment ${c.b}`,
      );
  }
  if (!Array.isArray(col.tests) || col.tests.length > 10)
    throw new Error("Tests must be an array of at most 10 entries");
  const testIds = new Set<string>();
  for (const t of col.tests) {
    if (
      !/^[a-zA-Z0-9_]{1,24}$/.test(t.id) ||
      t.id === "STOP" ||
      !t.id ||
      testIds.has(t.id)
    )
      throw new Error(`Duplicate or empty test id: ${t.id}`);
    testIds.add(t.id);
    if (!Number.isInteger(t.cost) || t.cost <= 0)
      throw new Error(`Test ${t.id} cost must be positive integer`);
    if (
      !Array.isArray(t.patches) ||
      t.patches.length === 0 ||
      t.patches.some((x) => typeof x !== "string" || !x.trim())
    )
      throw new Error(`Test ${t.id} must declare at least one patch`);
    if (!validKinds.has(t.kind) || !fragIds.has(t.a))
      throw new Error(`Invalid test ${t.id}`);
    if ((t.kind === "same" || t.kind === "before") && !fragIds.has(t.b))
      throw new Error(`Test ${t.id} references unknown fragment ${t.b}`);
  }
}

const loadRaw = (name: string) =>
  readFileSync("data/" + name + ".json", "utf8");
const load = (name: string) => JSON.parse(loadRaw(name));

export const collectionKey = process.env.COLLECTION || "flood";
if (!/^[a-zA-Z0-9_-]+$/.test(collectionKey))
  throw Error("Invalid collection name");
const collectionRaw = loadRaw(collectionKey).replace(/\r\n/g, "\n");
export const collection: Collection = JSON.parse(collectionRaw);
validateCollection(collection);
export const collectionRevision =
  collectionKey +
  "-" +
  createHash("sha256").update(collectionRaw).digest("hex").slice(0, 12);

export const model = load("model");
export const revision = createHash("sha256")
  .update(JSON.stringify([collection, model]))
  .digest("hex");
Object.assign(model, {
  method: model.selected,
  trainingRows: 1350,
  featureOrder: ["ink", "fibres", "gap"],
  transformations: ["ink/100", "fibres/100", "gap/25"],
  constantRate: model.constant,
});
export const validate = validateCollection;
export const inventory = (s: Position) => patchInventory(s).available;

export function probability(
  s: { ink: number; fibres: number; gap: number },
  parameter: ModelRecord | number[] = model,
): number {
  const w = Array.isArray(parameter) ? parameter : parameter.w;
  const a = s.ink / 100,
    b = s.fibres / 100,
    c = s.gap / 25,
    x = [1, a, b, c, a * b, a * c, b * c, a * a, b * b, c * c];
  return clampProb(1 / (1 + Math.exp(-w.reduce((z, v, i) => z + v * x[i], 0))));
}
export function constantProbability(
  _s?: { ink: number; fibres: number; gap: number },
  m: ModelRecord = model,
): number {
  return clampProb(
    typeof m.constantRate === "number" ? m.constantRate : model.constant,
  );
}

export type Tile = Strip & { reverse: boolean; left: string; right: string };
export type Rows = Tile[][];

export function holds(rows: Rows, rule: Fact): boolean {
  const aRow = rows.findIndex((row) => row.some((t) => t.id === rule.a));
  const bRow = rows.findIndex((row) => row.some((t) => t.id === rule.b));
  if (aRow === -1) return false;
  switch (rule.kind) {
    case "upper":
      return aRow === 0;
    case "same":
      return bRow !== -1 && aRow === bRow;
    case "turned":
      return rows[aRow].some((t) => t.id === rule.a && t.reverse);
    case "before": {
      if (bRow === -1 || aRow !== bRow) return false;
      const aCol = rows[aRow].findIndex((t) => t.id === rule.a);
      const bCol = rows[bRow].findIndex((t) => t.id === rule.b);
      return aCol !== -1 && bCol !== -1 && aCol < bCol;
    }
    default:
      return false;
  }
}

export const join = (left: string, right: string): boolean => {
  if (left === "^" || left === "$" || right === "^" || right === "$")
    return false;
  return left === "?" || right === "?" || left === right;
};

function edge(
  a: Tile,
  b: Tile,
  probFn: (s: { ink: number; fibres: number; gap: number }) => number,
) {
  const x = {
    ink: 100 - Math.abs(a.ink - b.ink),
    fibres: 100 - Math.abs(a.fibres - b.fibres),
    gap: Math.abs(a.level - b.level),
  };
  const p = clampProb(probFn(x));
  return { from: a.id, to: b.id, ...x, p, logP: Math.log(p) };
}

export type SeamDetail = ReturnType<typeof edge>;

export type World = {
  idx: number;
  key: string;
  names: string[][];
  denied: boolean;
  disputedBoxes: string[];
  rejected: string[];
  boxes: Record<string, Card[]>;
  disagreedByBox: Record<string, Card[]>;
  score: number;
  constantScore: number;
  seams: SeamDetail[];
  lines: string[];
  transcriptionKey: string;
  answers: Record<string, "yes" | "no">;
};

export function describeRows(
  rows: Rows,
  col: Collection = collection,
  m: ModelRecord = model,
): Omit<World, "idx"> {
  const disagreedCards = col.cards.filter((c) => holds(rows, c) !== c.yes);
  const disagreedByBox: Record<string, Card[]> = Object.create(null);
  for (const c of disagreedCards) {
    if (!disagreedByBox[c.box]) disagreedByBox[c.box] = [];
    disagreedByBox[c.box].push(c);
  }
  const disputedBoxes = Object.keys(disagreedByBox).sort(asciiCmp);
  const seams = rows.flatMap((row) =>
    row.slice(1).map((b, i) => edge(row[i], b, (x) => probability(x, m))),
  );
  const names = rows.map((row) =>
    row.map((t) => t.id + (t.reverse ? "-" : "+")),
  );
  const key = names.map((row) => row.join(".")).join("/");
  const score = seams.reduce((n, e) => n + Math.log(clampProb(e.p)), 0);
  const constP = constantProbability(undefined, m);
  const constantScore = seams.length * Math.log(constP);
  const denied = holds(rows, { kind: "same", a: "Q", b: "N" });
  const lines = rows.map((r) => r.map((t) => t.words).join(" "));
  return {
    key,
    names,
    denied,
    disputedBoxes,
    rejected: disputedBoxes,
    boxes: disagreedByBox,
    disagreedByBox,
    score,
    constantScore,
    seams,
    lines,
    transcriptionKey: lines.join("\n"),
    answers: Object.fromEntries(
      col.tests.map((t) => [t.id, holds(rows, t) ? "yes" : "no"]),
    ) as Record<string, "yes" | "no">,
  };
}

export function enumerateAllPhysical(
  col: Collection = collection,
  m: ModelRecord = model,
): World[] {
  const out: World[] = [];
  const size = col.length;
  const used = new Set<string>();
  const rows: Rows = [[], []];
  function visit(n: number) {
    if (n === 2 * size) {
      out.push({ idx: 0, ...describeRows(rows, col, m) });
      return;
    }
    const colIdx = n % size;
    const r = Math.floor(n / size);
    const line = rows[r];
    for (const s of col.fragments) {
      if (
        used.has(s.id) ||
        !s.slots.includes(colIdx) ||
        (colIdx === 0 && s.id !== (r === 0 ? "A" : "B"))
      )
        continue;
      for (const reverse of s.turn ? [false, true] : [false]) {
        const left = s.marks[reverse ? 1 : 0];
        const right = s.marks[reverse ? 0 : 1];
        if (colIdx === 0 && left !== "^") continue;
        if (colIdx === size - 1 && right !== "$") continue;
        if (colIdx > 0 && !join(line[colIdx - 1].right, left)) continue;
        line.push({ ...s, reverse, left, right });
        used.add(s.id);
        visit(n + 1);
        used.delete(s.id);
        line.pop();
      }
    }
  }
  visit(0);
  out.sort((a, b) => b.score - a.score || asciiCmp(a.key, b.key));
  out.forEach((w, i) => {
    w.idx = i;
  });
  return out;
}

const allPhysicalWorlds = enumerateAllPhysical(collection, model);
const defaultWorlds = allPhysicalWorlds.filter(
  (w) => w.disputedBoxes.length <= collection.allowance,
);

export function getBaseWorlds(
  allowance?: number,
  col: Collection = collection,
  m: ModelRecord = model,
): World[] {
  if (col === collection && m === model) {
    if (allowance === undefined || allowance === collection.allowance)
      return defaultWorlds;
    return allPhysicalWorlds.filter((w) => w.disputedBoxes.length <= allowance);
  }
  const eff = allowance === undefined ? col.allowance : allowance;
  return enumerateAllPhysical(col, m).filter(
    (w) => w.disputedBoxes.length <= eff,
  );
}

export function survivorsFrom(base: World[], readings: Reading[]): World[] {
  return base.filter((w) =>
    readings.every(
      (r) => r.answer === "blank" || w.answers[r.test] === r.answer,
    ),
  );
}

export function survivors(
  readings: Reading[],
  allowance?: number,
  col: Collection = collection,
): World[] {
  return survivorsFrom(getBaseWorlds(allowance, col), readings);
}

// Detailed manual arrangement checker that explains exact rejection reasons
export function checkArrangement(
  key: string,
  readings: Reading[],
  allowance?: number,
  col: Collection = collection,
) {
  const effectiveAllowance = allowance ?? col.allowance;
  const trimmed = (key || "").trim();
  const rawRows = trimmed.split("/");
  const errors: string[] = [];
  if (rawRows.length !== 2) {
    return {
      valid: false,
      admitted: false,
      key: trimmed,
      errors: ["Arrangement must contain exactly two rows separated by '/'."],
      arrangement: null,
    };
  }
  const fragMap = new Map(col.fragments.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const rows: Rows = [[], []];
  for (let r = 0; r < 2; r++) {
    const rowLabel = r === 0 ? "Dawn" : "Dusk";
    const tokens = rawRows[r].split(".").filter(Boolean);
    if (tokens.length !== col.length) {
      errors.push(
        `${rowLabel} has ${tokens.length} fragments; expected ${col.length}.`,
      );
      continue;
    }
    for (let c = 0; c < tokens.length; c++) {
      const tok = tokens[c];
      const sign = tok.slice(-1);
      const id = tok.slice(0, -1);
      if (sign !== "+" && sign !== "-") {
        errors.push(
          `${rowLabel} col ${c}: token '${tok}' must end with '+' or '-'.`,
        );
        continue;
      }
      const frag = fragMap.get(id);
      if (!frag) {
        errors.push(`${rowLabel} col ${c}: unknown fragment '${id}'.`);
        continue;
      }
      if (seen.has(id)) {
        errors.push(`Fragment '${id}' is used more than once.`);
      }
      seen.add(id);
      const reverse = sign === "-";
      if (reverse && !frag.turn) {
        errors.push(`Fragment '${id}' cannot be reversed (turn disabled).`);
      }
      if (c === 0 && id !== (r === 0 ? "A" : "B")) {
        errors.push(
          `${rowLabel} col 0 must be '${r === 0 ? "A" : "B"}', found '${id}'.`,
        );
      }
      if (!frag.slots.includes(c)) {
        errors.push(
          `Fragment '${id}' is not permitted in column ${c} (allowed: ${frag.slots.join(", ")}).`,
        );
      }
      const left = frag.marks[reverse ? 1 : 0];
      const right = frag.marks[reverse ? 0 : 1];
      if (c === 0 && left !== "^") {
        errors.push(
          `${rowLabel} col 0 exterior left edge of '${id}' must be '^', found '${left}'.`,
        );
      }
      if (c === col.length - 1 && right !== "$") {
        errors.push(
          `${rowLabel} col ${c} exterior right edge of '${id}' must be '$', found '${right}'.`,
        );
      }
      if (c > 0 && rows[r][c - 1]) {
        const prev = rows[r][c - 1];
        if (!join(prev.right, left)) {
          errors.push(
            `${rowLabel} seam ${prev.id}(${prev.right}) -> ${id}(${left}) does not match.`,
          );
        }
      }
      rows[r].push({ ...frag, reverse, left, right });
    }
  }
  if (seen.size !== col.fragments.length && errors.length === 0) {
    errors.push("Not all fragments were placed.");
  }
  if (errors.length > 0) {
    return {
      valid: false,
      admitted: false,
      key: trimmed,
      errors,
      arrangement: null,
    };
  }
  const desc = describeRows(rows, col, model);
  if (desc.disputedBoxes.length > effectiveAllowance) {
    errors.push(
      `Disagrees with ${desc.disputedBoxes.length} distinct legacy boxes (${desc.disputedBoxes.join(", ")}), exceeding allowance ${effectiveAllowance}.`,
    );
  }
  const violatedReadings: string[] = [];
  for (const r of readings) {
    if (r.answer !== "blank" && desc.answers[r.test] !== r.answer) {
      violatedReadings.push(
        `Modern reading ${r.test}=${r.answer} disagrees (arrangement gives ${desc.answers[r.test]}).`,
      );
    }
  }
  errors.push(...violatedReadings);
  return {
    valid: true,
    admitted: errors.length === 0,
    key: desc.key,
    errors,
    arrangement: desc,
  };
}

export function inspect(
  key: string,
  readings: Reading[],
  allowance?: number,
  col: Collection = collection,
) {
  return survivors(readings, allowance, col).find((w) => w.key === key) ?? null;
}

function counts(pool: World[]) {
  const negative = pool.filter((w) => w.denied).length;
  const positive = pool.length - negative;
  return {
    negative,
    positive,
    pairs: negative * positive,
  };
}

function getVerdict(
  pool: World[],
): "Affirmed" | "Denied" | "Disputed" | "Conflict" {
  if (!pool.length) return "Conflict";
  const neg = pool.filter((w) => w.denied).length;
  if (!neg) return "Affirmed";
  if (neg === pool.length) return "Denied";
  return "Disputed";
}

function subsetsOfSize<T>(items: T[], k: number): T[][] {
  const result: T[][] = [];
  const cur: T[] = [];
  function bt(start: number) {
    if (cur.length === k) {
      result.push([...cur]);
      return;
    }
    for (let i = start; i <= items.length - (k - cur.length); i++) {
      cur.push(items[i]);
      bt(i + 1);
      cur.pop();
    }
  }
  bt(0);
  return result;
}

export function computeExplanation(
  base: World[],
  readings: Reading[],
  verdict: "Affirmed" | "Denied" | "Disputed" | "Conflict",
) {
  const nonblank = readings
    .filter((r) => r.answer !== "blank")
    .slice()
    .sort((a, b) => asciiCmp(a.test, b.test));
  const m = nonblank.length;

  if (verdict === "Disputed") {
    return {
      kind: "disputed" as const,
      minimalSubset: null,
      note: "Both readings still survive; no subset of current readings forces a decisive finding.",
    };
  }

  if (verdict === "Affirmed" || verdict === "Denied") {
    let checkedSmaller = 0;
    const smallerSamples: {
      subset: string[];
      verdict: string;
      total: number;
    }[] = [];
    for (let k = 0; k <= m; k++) {
      const subs = subsetsOfSize(nonblank, k);
      for (const sub of subs) {
        const subPool = survivorsFrom(base, sub);
        const subVerdict = getVerdict(subPool);
        if (subVerdict === verdict) {
          return {
            kind: "decisive" as const,
            verdict,
            minimalSubset: sub.map((r) => r.test),
            minimalReadings: sub.map((r) => ({
              test: r.test,
              answer: r.answer,
              revision: r.revision,
            })),
            size: k,
            minimalityEvidence: {
              exhaustiveSmallerSubsetsChecked: checkedSmaller,
              noSmallerSubsetSufficient: true,
              counterexamplesOfSizeMinusOne: smallerSamples.slice(0, 12),
            },
          };
        }
        if (k < m) {
          // Track for minimality evidence of next k
          smallerSamples.push({
            subset: sub.map((r) => r.test),
            verdict: subVerdict,
            total: subPool.length,
          });
        }
      }
      checkedSmaller += subs.length;
      if (smallerSamples.length > 30)
        smallerSamples.splice(0, smallerSamples.length - 30);
    }
  }

  // Conflict: compute BOTH minimal conflicting subset (MUS) and minimal withdrawal (MCS)
  let mus: Reading[] = [];
  let musCheckedSmaller = 0;
  let musSmallerEvidence: { subset: string[]; survivors: number }[] = [];
  outerMus: for (let k = 0; k <= m; k++) {
    const subs = subsetsOfSize(nonblank, k);
    const levelEvidence: { subset: string[]; survivors: number }[] = [];
    for (const sub of subs) {
      const subPool = survivorsFrom(base, sub);
      if (subPool.length === 0) {
        mus = sub;
        break outerMus;
      }
      levelEvidence.push({
        subset: sub.map((r) => r.test),
        survivors: subPool.length,
      });
    }
    musCheckedSmaller += subs.length;
    musSmallerEvidence = levelEvidence.slice(0, 12);
  }

  const openingConsistent = base.length > 0;
  let mcs: Reading[] | null = null;
  let mcsCheckedSmaller = 0;
  let mcsRestoredCount = 0;
  if (openingConsistent) {
    outerMcs: for (let k = 1; k <= m; k++) {
      const subs = subsetsOfSize(nonblank, k);
      for (const withdrawn of subs) {
        const wSet = new Set(withdrawn.map((r) => r.test));
        const kept = nonblank.filter((r) => !wSet.has(r.test));
        const keptPool = survivorsFrom(base, kept);
        if (keptPool.length > 0) {
          mcs = withdrawn;
          mcsRestoredCount = keptPool.length;
          break outerMcs;
        }
      }
      mcsCheckedSmaller += subs.length;
    }
  }

  return {
    kind: "conflict" as const,
    minimalConflictCore: mus.map((r) => r.test),
    minimalConflictReadings: mus.map((r) => ({
      test: r.test,
      answer: r.answer,
      revision: r.revision,
    })),
    conflictCoreSize: mus.length,
    conflictMinimalityEvidence: {
      exhaustiveSmallerSubsetsChecked: musCheckedSmaller,
      smallerSubsetsStillAdmissible: musSmallerEvidence,
    },
    repairableByWithdrawal: openingConsistent,
    minimalWithdrawal: mcs ? mcs.map((r) => r.test) : null,
    withdrawalSize: mcs ? mcs.length : null,
    restoredArrangementsCount: mcsRestoredCount,
    withdrawalMinimalityEvidence: openingConsistent
      ? { exhaustiveSmallerWithdrawalsChecked: mcsCheckedSmaller }
      : {
          note: "Opening evidence alone is inconsistent; no withdrawal of modern readings can repair it.",
        },
    distinction:
      "The minimal conflicting subset (MUS) identifies the smallest set of modern readings that is already self-contradictory given the fixed physical and legacy rules. The minimal withdrawal set (MCS) is the smallest set of readings that must be temporarily set aside to hit every conflicting core and restore at least one admissible arrangement. One explains why the record is inconsistent; the other identifies the smallest set of modern claims whose reconsideration could restore consistency.",
  };
}

export function buildMuseumLabel(
  verdict: "Affirmed" | "Denied" | "Disputed" | "Conflict",
  colName: string,
  explanation: ReturnType<typeof computeExplanation>,
  total: number,
  negative: number,
  positive: number,
  readings: Reading[],
): string {
  const cite = (ids: string[]) =>
    ids.length
      ? ids
          .map((id) => {
            const r = readings.find((x) => x.test === id);
            return r ? `${id} (${r.answer}, rev ${r.revision})` : id;
          })
          .join(", ")
      : "the fixed physical seams and legacy catalogue alone";

  if (verdict === "Affirmed") {
    const ids =
      explanation.kind === "decisive" ? explanation.minimalSubset : [];
    return `In ${colName}, all ${total} surviving physical reconstructions separate Queen Saira's fragment from the negation, reading that the queen ordered the gates opened. This textual finding is established by ${cite(ids)}. It reports only what the surviving depositions state, not a historical verdict on the queen's actual conduct.`;
  }
  if (verdict === "Denied") {
    const ids =
      explanation.kind === "decisive" ? explanation.minimalSubset : [];
    return `In ${colName}, all ${total} surviving physical reconstructions pair Queen Saira's fragment with the negation, reading that the queen did not order the gates opened. This textual finding is established by ${cite(ids)}. It reports only what the surviving depositions state, not a historical verdict on the queen's actual conduct.`;
  }
  if (verdict === "Disputed") {
    return `In ${colName}, the surviving evidence remains disputed: ${negative} legal reconstructions place the negation with Queen Saira and ${positive} place it with the warden. No categorical inscription can be defended from the texts alone, and neither textual reading constitutes a historical verdict on the queen's conduct.`;
  }
  const core =
    explanation.kind === "conflict" ? explanation.minimalConflictCore : [];
  return `In ${colName}, no legal reconstruction survives all recorded evidence. The minimal conflicting readings are ${cite(core)}. Until the conflict is resolved, no inscription attributing the order to Queen Saira can be defended; these records concern textual testimony rather than a historical verdict on her conduct.`;
}

function compareWitnesses(
  a: World,
  b: World,
  col: Collection,
  readings: Reading[],
) {
  const changedPositions: {
    row: string;
    col: number;
    first: string;
    second: string;
    firstWords: string;
    secondWords: string;
  }[] = [];
  const fragMap = new Map(col.fragments.map((f) => [f.id, f]));
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < a.names[r].length; c++) {
      if (a.names[r][c] !== b.names[r][c]) {
        const id1 = a.names[r][c].slice(0, -1);
        const id2 = b.names[r][c].slice(0, -1);
        changedPositions.push({
          row: r === 0 ? "Dawn" : "Dusk",
          col: c,
          first: a.names[r][c],
          second: b.names[r][c],
          firstWords: fragMap.get(id1)?.words ?? id1,
          secondWords: fragMap.get(id2)?.words ?? id2,
        });
      }
    }
  }
  const changedIds = new Set(
    changedPositions.flatMap((p) => [
      p.first.slice(0, -1),
      p.second.slice(0, -1),
    ]),
  );
  const constrainingCards = col.cards.filter(
    (card) => changedIds.has(card.a) || (card.b && changedIds.has(card.b)),
  );
  const constrainingReadings = readings
    .filter((r) => r.answer !== "blank")
    .map((r) => ({
      reading: r,
      probe: col.tests.find((t) => t.id === r.test),
    }))
    .filter(
      (x) =>
        x.probe &&
        (changedIds.has(x.probe.a) || (x.probe.b && changedIds.has(x.probe.b))),
    )
    .map((x) => ({
      test: x.reading.test,
      answer: x.reading.answer,
      revision: x.reading.revision,
      kind: x.probe!.kind,
      a: x.probe!.a,
      b: x.probe!.b,
    }));

  // Seam score differences between strongest denial & affirmation
  const seamDiffs = a.seams.map((sa, idx) => {
    const sb = b.seams[idx];
    return {
      index: idx,
      row: idx < a.seams.length / 2 ? "Dawn" : "Dusk",
      firstSeam: `${sa.from}->${sa.to}`,
      secondSeam: `${sb.from}->${sb.to}`,
      firstLogP: sa.logP,
      secondLogP: sb.logP,
      logPDiff: sa.logP - sb.logP,
    };
  });
  seamDiffs.sort((x, y) => Math.abs(y.logPDiff) - Math.abs(x.logPDiff));

  return {
    firstKey: a.key,
    secondKey: b.key,
    scoreDiff: a.score - b.score,
    changedPositions,
    constrainingCards,
    constrainingReadings,
    seamDifferences: seamDiffs,
  };
}

function analysis(
  readings: Reading[],
  options?: {
    allowance?: number;
    useConstantModel?: boolean;
    col?: Collection;
    folio?: string;
    version?: number;
  },
) {
  const col = options?.col ?? collection;
  const effectiveAllowance = options?.allowance ?? col.allowance;
  const base = getBaseWorlds(effectiveAllowance, col);
  const rawPool = survivorsFrom(base, readings);

  const scoreOf = (w: World) =>
    options?.useConstantModel ? w.constantScore : w.score;

  const pool = rawPool
    .slice()
    .sort((a, b) => scoreOf(b) - scoreOf(a) || asciiCmp(a.key, b.key));

  const { negative, positive, pairs } = counts(pool);
  const verdict = getVerdict(pool);
  const distinctTranscriptions = new Set(pool.map((w) => w.transcriptionKey))
    .size;

  const topScore = pool.length ? scoreOf(pool[0]) : 0;
  const weights = pool.map((w) => Math.exp(scoreOf(w) - topScore));
  const mass = weights.reduce((a, b) => a + b, 0);
  const confidence =
    pool.length && mass > 0
      ? weights.filter((_, i) => pool[i].denied).reduce((a, b) => a + b, 0) /
        mass
      : null;

  const sample = pool.slice(0, 12).map((w, idx) => ({
    key: w.key,
    score: scoreOf(w),
    weight: mass > 0 ? weights[idx] / mass : 0,
    denied: w.denied,
    lines: w.lines,
    disputedBoxes: w.disputedBoxes,
    disagreedByBox: w.disagreedByBox,
  }));

  const strongestDenial = pool.find((w) => w.denied) ?? null;
  const strongestAffirmation = pool.find((w) => !w.denied) ?? null;
  const contrast =
    pool.length > 0
      ? (pool.find((w) => w.denied !== pool[0].denied)?.key ?? null)
      : null;

  const explanation = computeExplanation(base, readings, verdict);
  const active = readings
    .filter((r) => r.answer !== "blank")
    .sort((a, b) => asciiCmp(a.test, b.test));
  const checks =
    verdict === "Disputed"
      ? []
      : Array.from({ length: active.length + 1 }, (_, n) =>
          subsetsOfSize(active, n),
        )
          .flat()
          .map((sub) => {
            const p = survivorsFrom(base, sub);
            return {
              ids: sub.map((x) => x.test),
              total: p.length,
              ...counts(p),
            };
          });
  const core =
    explanation.kind === "decisive"
      ? explanation.minimalSubset
      : explanation.kind === "conflict"
        ? explanation.minimalConflictCore
        : null;
  const repair =
    explanation.kind === "conflict" ? explanation.minimalWithdrawal : null;
  const museumLabel = buildMuseumLabel(
    verdict,
    col.name,
    explanation,
    pool.length,
    negative,
    positive,
    readings,
  );

  const comparison =
    strongestDenial && strongestAffirmation
      ? compareWitnesses(strongestDenial, strongestAffirmation, col, readings)
      : null;

  const proof =
    verdict === "Affirmed" || verdict === "Denied"
      ? {
          claim: verdict,
          oppositeClaim:
            verdict === "Affirmed"
              ? "Q and N share a row (Denial)"
              : "Q and N are on different rows (Affirmation)",
          oppositeAdmissibleCount: 0,
          supportingArrangement: pool[0].key,
          supportingLines: pool[0].lines,
          supportingDisputedBoxes: pool[0].disputedBoxes,
          totalPhysicalArrangementsChecked:
            col === collection
              ? allPhysicalWorlds.length
              : enumerateAllPhysical(col).length,
          baseAdmissibleWithLegacyAllowance: base.length,
          activeNonBlankReadings: readings
            .filter((r) => r.answer !== "blank")
            .map((r) => ({
              test: r.test,
              answer: r.answer,
              revision: r.revision,
            })),
          minimalExplanation:
            explanation.kind === "decisive" ? explanation.minimalSubset : [],
          collectionRevision,
          modelVersion: options?.useConstantModel
            ? "constant-baseline"
            : model.version,
          independentCheckCommand:
            "node scripts/verify-proof.cjs <exported-package.json>",
        }
      : null;

  return {
    folio: options?.folio ?? null,
    version: options?.version ?? null,
    collectionName: col.name,
    collectionRevision,
    allowanceUsed: effectiveAllowance,
    modelVersion: options?.useConstantModel
      ? "constant-baseline"
      : model.version,
    verdict,
    negative,
    positive,
    pairs,
    total: pool.length,
    distinctTranscriptions,
    transcriptions: distinctTranscriptions,
    core,
    repair,
    checks,
    label: museumLabel,
    confidence,
    candidates: sample,
    contrast,
    strongestDenial: strongestDenial
      ? {
          key: strongestDenial.key,
          score: scoreOf(strongestDenial),
          lines: strongestDenial.lines,
          disputedBoxes: strongestDenial.disputedBoxes,
          disagreedByBox: strongestDenial.disagreedByBox,
        }
      : null,
    strongestAffirmation: strongestAffirmation
      ? {
          key: strongestAffirmation.key,
          score: scoreOf(strongestAffirmation),
          lines: strongestAffirmation.lines,
          disputedBoxes: strongestAffirmation.disputedBoxes,
          disagreedByBox: strongestAffirmation.disagreedByBox,
        }
      : null,
    comparison,
    explanation,
    proof,
    museumLabel,
  };
}

export function analyse(
  r: Reading[],
  opts?: Parameters<typeof analysis>[1] | number,
  constant = false,
) {
  return analysis(
    r,
    typeof opts === "number"
      ? { allowance: opts, useConstantModel: constant }
      : opts,
  );
}
export function patchInventory(s: Position, col: Collection = collection) {
  const consumedTestIds = new Set<string>(s.readings.map((r) => r.test));
  if (s.pending) consumedTestIds.add(s.pending);
  const consumedPatches = new Set<string>();
  for (const t of col.tests) {
    if (consumedTestIds.has(t.id)) {
      for (const p of t.patches) consumedPatches.add(p);
    }
  }
  const allPatches = Array.from(
    new Set(col.tests.flatMap((t) => t.patches)),
  ).sort(asciiCmp);
  const consumed = allPatches.filter((p) => consumedPatches.has(p));
  const available = allPatches.filter((p) => !consumedPatches.has(p));
  return {
    all: allPatches,
    consumed,
    available,
    blankUsed: s.readings.some((r) => r.answer === "blank"),
  };
}

export function remaining(s: Position, col: Collection = collection): Probe[] {
  const consumedTestIds = new Set<string>(s.readings.map((r) => r.test));
  if (s.pending) consumedTestIds.add(s.pending);
  const consumedPatches = new Set<string>();
  for (const t of col.tests) {
    if (consumedTestIds.has(t.id)) {
      for (const p of t.patches) consumedPatches.add(p);
    }
  }
  return col.tests.filter(
    (t) =>
      t.cost <= s.budget &&
      !consumedTestIds.has(t.id) &&
      !t.patches.some((p) => consumedPatches.has(p)),
  );
}

export type PlanBranch = {
  answer: "yes" | "no" | "blank";
  probability: number;
  size: number;
  pairs: number;
  nextBudget: number;
  blankRemaining: boolean;
  worst: number;
  expected: number;
  expectedCost: number;
  recommendedNext: string;
  nextChoices?: PlanChoice[];
};

export type PlanChoice = {
  id: string;
  price: number;
  cost: number;
  patches: string[];
  worst: number;
  expected: number;
  mean: number;
  expectedCost: number;
  branches: PlanBranch[];
};

function compareChoices(a: PlanChoice, b: PlanChoice): number {
  if (a.worst !== b.worst) return a.worst - b.worst;
  if (Math.abs(a.expected - b.expected) > PLAN_EPS)
    return a.expected - b.expected;
  if (Math.abs(a.expectedCost - b.expectedCost) > PLAN_EPS)
    return a.expectedCost - b.expectedCost;
  if (a.id === "STOP" && b.id !== "STOP") return -1;
  if (b.id === "STOP" && a.id !== "STOP") return 1;
  return asciiCmp(a.id, b.id);
}

function solvePolicy(
  s: Position,
  options?: {
    allowance?: number;
    expandDepth?: number;
    cheapest?: boolean;
    col?: Collection;
  },
) {
  const start = performance.now();
  const col = options?.col ?? collection;
  const expandDepth = options?.expandDepth ?? 2;
  const base = getBaseWorlds(options?.allowance, col);
  const pool = survivorsFrom(base, s.readings);
  const inventory = patchInventory(s, col);

  if (pool.length === 0 || s.pending) {
    return {
      suspended: true,
      reason: s.pending
        ? "Awaiting the pending reading."
        : "Conflict suspends planning until the evidence is reviewed.",
      recommended: null,
      choices: [] as PlanChoice[],
      states: 0,
      runtimeMs: Number((performance.now() - start).toFixed(3)),
      blankRemaining: !inventory.blankUsed,
      budget: s.budget,
      patches: inventory,
    };
  }

  // Precompute test indices and bitmasks for O(1) exact state keys
  const testIndex = new Map(col.tests.map((t, i) => [t.id, i]));
  const availTests = remaining(s, col);
  const initialTestMask = availTests.reduce(
    (mask, t) => mask | (1 << testIndex.get(t.id)!),
    0,
  );
  const worldBit = (w: World) => 1n << BigInt(w.idx);
  const initialPoolMask = pool.reduce((m, w) => m | worldBit(w), 0n);

  type SolvedState = {
    best: PlanChoice;
    choices: PlanChoice[];
  };
  const memo = new Map<string, SolvedState>();

  function solve(
    curPool: World[],
    poolMask: bigint,
    testMask: number,
    credits: number,
    blankAllowed: boolean,
  ): SolvedState {
    const key = `${poolMask.toString(36)}|${testMask}|${credits}|${blankAllowed ? 1 : 0}`;
    const hit = memo.get(key);
    if (hit) return hit;

    const { pairs } = counts(curPool);
    const stopChoice: PlanChoice = {
      id: "STOP",
      price: 0,
      cost: 0,
      patches: [],
      worst: pairs,
      expected: pairs,
      mean: pairs,
      expectedCost: 0,
      branches: [],
    };

    if (pairs === 0 || credits <= 0 || testMask === 0) {
      const res: SolvedState = { best: stopChoice, choices: [stopChoice] };
      memo.set(key, res);
      return res;
    }

    const choices: PlanChoice[] = [stopChoice];
    const totalCount = curPool.length;

    for (let ti = 0; ti < col.tests.length; ti++) {
      if (!(testMask & (1 << ti))) continue;
      const t = col.tests[ti];
      if (t.cost > credits) continue;

      let nextTestMask = testMask & ~(1 << ti);
      for (let ui = 0; ui < col.tests.length; ui++) {
        if (!(nextTestMask & (1 << ui))) continue;
        if (col.tests[ui].patches.some((p) => t.patches.includes(p))) {
          nextTestMask &= ~(1 << ui);
        }
      }

      const yesPool: World[] = [];
      let yesMask = 0n;
      const noPool: World[] = [];
      let noMask = 0n;
      for (const w of curPool) {
        if (w.answers[t.id] === "yes") {
          yesPool.push(w);
          yesMask |= worldBit(w);
        } else {
          noPool.push(w);
          noMask |= worldBit(w);
        }
      }

      const nonBlankMass = blankAllowed ? 0.8 : 1.0;
      const rawBranches: {
        answer: "yes" | "no" | "blank";
        prob: number;
        nextPool: World[];
        nextMask: bigint;
        nextBlank: boolean;
      }[] = [];

      if (yesPool.length > 0) {
        rawBranches.push({
          answer: "yes",
          prob: nonBlankMass * (yesPool.length / totalCount),
          nextPool: yesPool,
          nextMask: yesMask,
          nextBlank: blankAllowed,
        });
      }
      if (noPool.length > 0) {
        rawBranches.push({
          answer: "no",
          prob: nonBlankMass * (noPool.length / totalCount),
          nextPool: noPool,
          nextMask: noMask,
          nextBlank: blankAllowed,
        });
      }
      if (blankAllowed) {
        rawBranches.push({
          answer: "blank",
          prob: 0.2,
          nextPool: curPool,
          nextMask: poolMask,
          nextBlank: false,
        });
      }

      let worst = 0;
      let expected = 0;
      let childExpectedCost = 0;
      const branches: PlanBranch[] = [];

      for (const b of rawBranches) {
        const child = solve(
          b.nextPool,
          b.nextMask,
          nextTestMask,
          credits - t.cost,
          b.nextBlank,
        );
        worst = Math.max(worst, child.best.worst);
        expected += b.prob * child.best.expected;
        childExpectedCost += b.prob * child.best.expectedCost;
        branches.push({
          answer: b.answer,
          probability: b.prob,
          size: b.nextPool.length,
          pairs: counts(b.nextPool).pairs,
          nextBudget: credits - t.cost,
          blankRemaining: b.nextBlank,
          worst: child.best.worst,
          expected: child.best.expected,
          expectedCost: child.best.expectedCost,
          recommendedNext: child.best.id,
        });
      }

      choices.push({
        id: t.id,
        price: t.cost,
        cost: t.cost,
        patches: t.patches,
        worst,
        expected,
        mean: expected,
        expectedCost: t.cost + childExpectedCost,
        branches,
      });
    }

    choices.sort(
      options?.cheapest
        ? (a, b) =>
            a.id === "STOP"
              ? 1
              : b.id === "STOP"
                ? -1
                : a.cost - b.cost || asciiCmp(a.id, b.id)
        : compareChoices,
    );
    const res: SolvedState = { best: choices[0], choices };
    memo.set(key, res);
    return res;
  }

  const blankStart = !inventory.blankUsed;
  const root = solve(
    pool,
    initialPoolMask,
    initialTestMask,
    s.budget,
    blankStart,
  );

  // Expand up to expandDepth levels for UI/API inspection on demand
  function attachTree(
    curPool: World[],
    poolMask: bigint,
    testMask: number,
    credits: number,
    blankAllowed: boolean,
    depthLeft: number,
  ): PlanChoice[] {
    const solved = solve(curPool, poolMask, testMask, credits, blankAllowed);
    return solved.choices.map((ch) => {
      if (ch.id === "STOP" || depthLeft <= 0) return ch;
      const ti = testIndex.get(ch.id)!;
      const t = col.tests[ti];
      let nextTestMask = testMask & ~(1 << ti);
      for (let ui = 0; ui < col.tests.length; ui++) {
        if (!(nextTestMask & (1 << ui))) continue;
        if (col.tests[ui].patches.some((p) => t.patches.includes(p))) {
          nextTestMask &= ~(1 << ui);
        }
      }
      const expandedBranches = ch.branches.map((b) => {
        const nextPool =
          b.answer === "blank"
            ? curPool
            : curPool.filter((w) => w.answers[t.id] === b.answer);
        const nextMask = nextPool.reduce((m, w) => m | worldBit(w), 0n);
        const nextChoices = attachTree(
          nextPool,
          nextMask,
          nextTestMask,
          credits - t.cost,
          b.blankRemaining,
          depthLeft - 1,
        );
        return { ...b, nextChoices };
      });
      return { ...ch, branches: expandedBranches };
    });
  }

  const choicesWithTree = attachTree(
    pool,
    initialPoolMask,
    initialTestMask,
    s.budget,
    blankStart,
    Math.min(Math.max(0, expandDepth), 2),
  );

  return {
    suspended: false,
    recommended: choicesWithTree[0] ?? null,
    choices: choicesWithTree,
    states: memo.size,
    runtimeMs: Number((performance.now() - start).toFixed(3)),
    blankRemaining: blankStart,
    budget: s.budget,
    patches: inventory,
  };
}

export function recommend(
  s: Position,
  opts?: Parameters<typeof solvePolicy>[1] | boolean,
) {
  const plan = solvePolicy(
    s,
    typeof opts === "boolean" ? { cheapest: opts, expandDepth: 0 } : opts,
  );
  return {
    ...plan,
    preferred: plan.recommended?.id ?? "Suspended",
    choices: plan.choices.map((c) => ({ ...c, cost: c.expectedCost })),
  };
}
