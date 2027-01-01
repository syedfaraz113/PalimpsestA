import { readFileSync } from "node:fs";
type Strip = {
  id: string;
  words: string;
  slots: number[];
  marks: string;
  ink: number;
  fibres: number;
  level: number;
  turn: boolean;
};
type Fact = { kind: string; a: string; b: string };
type Probe = Fact & { id: string; cost: number; patches: string[] };
type Collection = {
  name: string;
  length: number;
  budget: number;
  allowance: number;
  fragments: Strip[];
  cards: (Fact & { box: string; yes: boolean })[];
  tests: Probe[];
};
export type Reading = { test: string; answer: string; revision: number };
export type Position = { budget: number; readings: Reading[] };
const load = (name: string) =>
  JSON.parse(readFileSync("data/" + name + ".json", "utf8"));
if (process.env.COLLECTION && !/^[a-zA-Z0-9_-]+$/.test(process.env.COLLECTION))
  throw Error("Invalid collection name");
export const collection: Collection = load(process.env.COLLECTION || "flood");
export const model = load("model");
export function validate(c: Collection) {
  const num = (v: number, n: number) => Number.isFinite(v) && v >= 0 && v <= n;
  const int = (v: number, n: number) => Number.isInteger(v) && num(v, n);
  const text = (v: string) => typeof v === "string" && v.trim().length > 0;
  const valid = (v: string) => text(v) && /^[A-Za-z0-9_]{1,24}$/.test(v);
  const ids = new Set(c.fragments.map((t) => t.id));
  const fact = (r: Fact) =>
    ids.has(r.a) &&
    (["upper", "turned"].includes(r.kind) ||
      (["same", "before"].includes(r.kind) && ids.has(r.b)));
  if (
    !text(c.name) ||
    !int(c.length, 7) ||
    c.length < 4 ||
    !int(c.budget, 6) ||
    !int(c.allowance, Number.MAX_SAFE_INTEGER) ||
    c.fragments.length !== 2 * c.length ||
    ids.size !== c.fragments.length ||
    !["A", "B", "Q", "W", "N"].every((x) => ids.has(x)) ||
    !c.fragments.every(
      (t) =>
        valid(t.id) &&
        text(t.words) &&
        text(t.marks) &&
        t.marks.length === 2 &&
        typeof t.turn === "boolean" &&
        num(t.ink, 100) &&
        num(t.fibres, 100) &&
        num(t.level, 25) &&
        Array.isArray(t.slots) &&
        t.slots.length &&
        t.slots.every((x) => int(x, c.length - 1)),
    ) ||
    c.cards.length > 12 ||
    !c.cards.every(
      (r) => fact(r) && text(r.box) && typeof r.yes === "boolean",
    ) ||
    c.tests.length > 10 ||
    new Set(c.tests.map((t) => t.id)).size !== c.tests.length ||
    !c.tests.every(
      (t) =>
        valid(t.id) &&
        t.id !== "STOP" &&
        fact(t) &&
        int(t.cost, Number.MAX_SAFE_INTEGER) &&
        t.cost > 0 &&
        Array.isArray(t.patches) &&
        t.patches.length &&
        t.patches.every(text),
    )
  )
    throw Error("Invalid collection");
}
validate(collection);
export const revision = require("crypto")
  .createHash("sha256")
  .update(JSON.stringify([collection, model]))
  .digest("hex");
export function probability(
  s: { ink: number; fibres: number; gap: number },
  w: number[] = model.w,
) {
  const a = s.ink / 100,
    b = s.fibres / 100,
    c = s.gap / 25,
    x = [1, a, b, c, a * b, a * c, b * c, a * a, b * b, c * c];
  return Math.min(
    1 - 1e-9,
    Math.max(1e-9, 1 / (1 + Math.exp(-w.reduce((z, v, i) => z + v * x[i], 0)))),
  );
}
type Tile = Strip & { reverse: boolean; left: string; right: string };
type Rows = Tile[][];
export function holds(rows: Rows, rule: Fact) {
  const a = rows.findIndex((row) => row.some((t) => t.id === rule.a));
  const b = rows.findIndex((row) => row.some((t) => t.id === rule.b));
  switch (rule.kind) {
    case "upper":
      return a === 0;
    case "same":
      return a === b;
    case "turned":
      return rows[a].some((t) => t.id === rule.a && t.reverse);
    case "before":
      return (
        a === b &&
        rows.flat().findIndex((t) => t.id === rule.a) <
          rows.flat().findIndex((t) => t.id === rule.b)
      );
    default:
      return false;
  }
}
export const join = (left: string, right: string) =>
  !["^", "$"].includes(left) &&
  !["^", "$"].includes(right) &&
  (left === "?" || right === "?" || left === right);
function edge(a: Tile, b: Tile) {
  const x = {
    ink: 100 - Math.abs(a.ink - b.ink),
    fibres: 100 - Math.abs(a.fibres - b.fibres),
    gap: Math.abs(a.level - b.level),
  };
  return { from: a.id, to: b.id, ...x, p: probability(x) };
}
function describe(rows: Rows) {
  const disagreements = collection.cards.filter(
    (c) => holds(rows, c) !== c.yes,
  );
  const rejected = [...new Set(disagreements.map((c) => c.box))];
  const seams = rows.flatMap((row) =>
    row.slice(1).map((b, i) => edge(row[i], b)),
  );
  const names = rows.map((row) =>
    row.map((t) => t.id + (t.reverse ? "-" : "+")),
  );
  const key = names.map((row) => row.join(".")).join("/");
  const score = seams.reduce((n, e) => n + Math.log(Math.max(e.p, 1e-9)), 0);
  const denied = holds(rows, { kind: "same", a: "Q", b: "N" });
  return {
    key,
    names,
    denied,
    rejected,
    boxes: Object.fromEntries(
      rejected.map((b) => [b, disagreements.filter((c) => c.box === b)]),
    ),
    score,
    seams,
    lines: rows.map((r) => r.map((t) => t.words).join(" ")),
    answers: Object.fromEntries(
      collection.tests.map((t) => [t.id, holds(rows, t) ? "yes" : "no"]),
    ),
  };
}
type World = ReturnType<typeof describe>;
function enumerate() {
  const out: World[] = [];
  const size = collection.length;
  const used = new Set<string>(),
    rows: Rows = [[], []];
  function visit(n: number) {
    if (n === 2 * size) {
      const w = describe(rows);
      out.push(w);
      return;
    }
    const col = n % size,
      r = Math.floor(n / size),
      line = rows[r];
    for (const s of collection.fragments) {
      if (
        used.has(s.id) ||
        !s.slots.includes(col) ||
        (col === 0 && s.id !== (r === 0 ? "A" : "B"))
      )
        continue;
      for (const reverse of s.turn ? [false, true] : [false]) {
        const left = s.marks[reverse ? 1 : 0],
          right = s.marks[reverse ? 0 : 1];
        if (col && !join(line[col - 1].right, left)) continue;
        if ((!col && left !== "^") || (col === size - 1 && right !== "$"))
          continue;
        line.push({ ...s, reverse, left, right });
        used.add(s.id);
        visit(n + 1);
        used.delete(s.id);
        line.pop();
      }
    }
  }
  visit(0);
  return out.sort((a, b) => b.score - a.score || ascii(a.key, b.key));
}
function ascii(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}
const worlds = enumerate();
function survivors(readings: Reading[], allowance = collection.allowance) {
  return worlds.filter(
    (w) =>
      w.rejected.length <= allowance &&
      readings.every(
        (r) => r.answer === "blank" || w.answers[r.test] === r.answer,
      ),
  );
}
export function inspect(key: string, readings: Reading[]) {
  return survivors(readings).find((w) => w.key === key) ?? null;
}
function counts(pool: World[]) {
  const negative = pool.filter((w) => w.denied).length;
  return {
    negative,
    positive: pool.length - negative,
    pairs: negative * (pool.length - negative),
  };
}
export function analyse(
  readings: Reading[],
  allowance = collection.allowance,
  constant = false,
) {
  const pool = survivors(readings, allowance);
  if (constant) pool.sort((a, b) => ascii(a.key, b.key));
  const score = (w: World) =>
    constant ? w.seams.length * Math.log(model.constant) : w.score;

  const { negative, positive, pairs } = counts(pool);
  const verdict = !pool.length
    ? "Conflict"
    : !negative
      ? "Affirmed"
      : !positive
        ? "Denied"
        : "Disputed";
  const sample = pool.slice(0, 12);
  const weights = pool.map((w) => Math.exp(score(w) - score(pool[0])));
  const mass = weights.reduce((a, b) => a + b, 0);
  const active = readings
    .filter((r) => r.answer !== "blank")
    .sort((a, b) => ascii(a.test, b.test));
  const checks: {
    ids: string[];
    total: number;
    negative: number;
    positive: number;
  }[] = [];
  let core: string[] | null = null,
    repair: string[] | null = null;
  if (verdict !== "Disputed") {
    const subsets: Reading[][] = [[]];
    for (const r of active) subsets.push(...subsets.map((l) => [...l, r]));
    const order = (a: string[], b: string[]) =>
      a.length - b.length || ascii(a.join(","), b.join(","));
    for (const sub of subsets) {
      const p = survivors(sub, allowance),
        n = counts(p),
        ids = sub.map((r) => r.test);
      checks.push({
        ids,
        total: p.length,
        negative: n.negative,
        positive: n.positive,
      });
      if (
        (!pool.length ? !p.length : negative ? !n.positive : !n.negative) &&
        (!core || order(ids, core) < 0)
      )
        core = ids;
      const withdrawn = active
        .filter((r) => !sub.includes(r))
        .map((r) => r.test);
      if (!pool.length && p.length && (!repair || order(withdrawn, repair) < 0))
        repair = withdrawn;
    }
  }
  const denial = pool.find((w) => w.denied),
    affirmation = pool.find((w) => !w.denied);
  const differences =
    denial && affirmation
      ? denial.seams
          .map((e, i) => {
            const x = affirmation.seams[i];
            return {
              position: i,
              denial: e.from + "→" + e.to,
              affirmation: x.from + "→" + x.to,
              delta: constant ? 0 : Math.log(e.p) - Math.log(x.p),
            };
          })
          .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      : [];
  const citation = core?.length
    ? active
        .filter((r) => core!.includes(r.test))
        .map((r) => r.test + " " + r.answer)
        .join(", ")
    : "the opening rules and catalogue";
  const label =
    (verdict === "Disputed"
      ? "Disputed. Both " +
        denial?.key +
        " (denial) and " +
        affirmation?.key +
        " (affirmation) survive."
      : verdict +
        " under " +
        citation +
        ". " +
        (pool.length
          ? "The surviving text " +
            (negative ? "denies" : "affirms") +
            " the queen gave the order."
          : "No admissible reconstruction survives.")) +
    " These depositions cannot establish what actually happened.";
  return {
    verdict,
    core,
    repair,
    checks,
    label,
    differences,
    allowance,
    ranking: constant ? "constant" : model.selected,
    transcriptions: new Set(pool.map((w) => JSON.stringify(w.lines))).size,

    negative,
    positive,
    pairs,
    total: pool.length,
    confidence: mass
      ? weights.filter((_, i) => pool[i].denied).reduce((a, b) => a + b, 0) /
        mass
      : null,
    candidates: sample.map((w) => ({
      key: w.key,
      score: score(w),
      denied: w.denied,
      lines: w.lines,
    })),
    contrast: pool.find((w) => w.denied !== pool[0].denied)?.key,
  };
}
export function inventory(s: Position & { pending?: string }) {
  const spent = collection.tests
    .filter(
      (t) => t.id === s.pending || s.readings.some((r) => r.test === t.id),
    )
    .flatMap((t) => t.patches);
  return [...new Set(collection.tests.flatMap((t) => t.patches))].filter(
    (p) => !spent.includes(p),
  );
}
export function remaining(s: Position) {
  const free = inventory(s);
  return collection.tests.filter(
    (t) => t.cost <= s.budget && t.patches.every((p) => free.includes(p)),
  );
}
type Choice = {
  id: string;
  worst: number;
  mean: number;
  cost: number;
  branches: Branch[];
};
type Branch = {
  answer: string;
  size: number;
  pairs: number;
  probability: number;
  budget: number;
  blankLeft: boolean;
  next: Choice;
};
export function recommend(s: Position & { pending?: string }, cheap = false) {
  const cache = new Map<string, Choice[]>();
  const compare = (a: Choice, b: Choice) => {
    if (cheap && a.id !== b.id) {
      const price = (id: string) =>
        collection.tests.find((t) => t.id === id)?.cost ?? Infinity;
      return price(a.id) - price(b.id) || ascii(a.id, b.id);
    }
    const diff = (v: number) => (Math.abs(v) <= 1e-9 ? 0 : v);
    return (
      a.worst - b.worst ||
      diff(a.mean - b.mean) ||
      diff(a.cost - b.cost) ||
      (a.id === "STOP" ? -1 : b.id === "STOP" ? 1 : ascii(a.id, b.id))
    );
  };
  function choose(
    pool: World[],
    tests: Probe[],
    credits: number,
    blank: boolean,
    conditions: string[],
  ): Choice[] {
    const key = JSON.stringify([
      conditions.slice().sort(),
      tests.map((t) => t.id),
      credits,
      blank,
    ]);
    const saved = cache.get(key);
    if (saved) return saved;
    const { pairs } = counts(pool);
    const result: Choice[] = [
      { id: "STOP", worst: pairs, mean: pairs, cost: 0, branches: [] },
    ];
    cache.set(key, result);
    if (!pairs) return result;
    for (const t of tests) {
      if (t.cost > credits) continue;
      const budget = credits - t.cost,
        rest = tests.filter(
          (u) =>
            u.cost <= budget && !u.patches.some((p) => t.patches.includes(p)),
        );
      const branches: Branch[] = [];
      for (const answer of blank ? ["yes", "no", "blank"] : ["yes", "no"]) {
        const skip = answer === "blank",
          next = skip ? pool : pool.filter((w) => w.answers[t.id] === answer);
        if (!next.length) continue;
        const probability = skip
          ? 0.2
          : ((blank ? 0.8 : 1) * next.length) / pool.length;
        const best = choose(
          next,
          rest,
          budget,
          blank && !skip,
          skip ? conditions : [...conditions, t.id + "=" + answer],
        )[0];
        branches.push({
          answer,
          probability,
          budget,
          blankLeft: blank && !skip,
          size: next.length,
          pairs: best.worst,
          next: best,
        });
      }
      result.push({
        id: t.id,
        branches,
        worst: Math.max(...branches.map((b) => b.pairs)),
        mean: branches.reduce((n, b) => n + b.probability * b.next.mean, 0),
        cost: branches.reduce(
          (n, b) => n + b.probability * b.next.cost,
          t.cost,
        ),
      });
    }
    return result.sort(compare);
  }
  const pool = survivors(s.readings);
  const choices =
    !pool.length || s.pending
      ? []
      : choose(
          pool,
          remaining(s),
          s.budget,
          !s.readings.some((r) => r.answer === "blank"),
          [],
        );
  return {
    preferred: choices[0]?.id ?? "Suspended",
    choices,
    states: cache.size,
  };
}
