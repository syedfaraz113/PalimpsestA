const { test } = require("node:test"),
  a = require("assert/strict");
const { decide, opening, view } = require("../dist/folio");
const {
  join,
  holds,
  analyse,
  inspect,
  collection: c,
  recommend,
  remaining,
  validate,
  probability,
  model,
} = require("../dist/evidence");
const { reference, enumerate } = require("../scripts/reference.cjs");
function act(
  s,
  action,
  test,
  answer,
  reason,
  actor = ["record", "revise"].includes(action)
    ? "examiner"
    : action === "publish"
      ? "historian"
      : "curator",
) {
  return decide(s, { version: s.version, action, test, answer, reason }, actor);
}
const study = act(opening(), "open"),
  pending = act(study, "authorise", "T4"),
  blank = act(pending, "record", "T4", "blank"),
  yes = act(pending, "record", "T4", "yes");
const f = analyse([]),
  worlds = enumerate(c);
test("unknown cannot replace exterior", () => a.equal(join("?", "$"), false));
test("internal caret excluded", () => a.equal(join("^", "^"), false));
test("before across rows false", () =>
  a.equal(
    holds([[{ id: "D" }], [{ id: "Q" }]], { kind: "before", a: "D", b: "Q" }),
    false,
  ));
test("separate boxes from cards", () =>
  a.ok(
    worlds.some(
      (w) => Object.values(inspect(w.key, []).boxes).flat().length > 1,
    ),
  ));
test("all reference witnesses admitted", () => {
  a.equal(f.total, worlds.length);
  worlds.forEach((w) => a.equal(inspect(w.key, []).denied, w.d));
});
test("physical versus textual", () =>
  a.deepEqual([f.total, f.transcriptions, f.pairs], [32, 4, 256]));
test("opposing witness", () =>
  a.notEqual(inspect(f.contrast, []).denied, f.candidates[0].denied));
test("constant mass", () => a.equal(analyse([], 1, true).confidence, 0.5));
test("logit scaling", () =>
  a.equal(
    probability({ ink: 0, fibres: 0, gap: 25 }),
    1 / (1 + Math.exp(-model.w[0] - model.w[3])),
  ));
test("unrecognised card", () =>
  a.throws(() =>
    validate({ ...c, cards: [{ ...c.cards[0], kind: "other" }] }),
  ));
test("duplicate ID", () =>
  a.throws(() =>
    validate({ ...c, fragments: c.fragments.map(() => c.fragments[0]) }),
  ));
test("zero cost", () =>
  a.throws(() => validate({ ...c, tests: [{ ...c.tests[0], cost: 0 }] })));
test("no overbudget", () =>
  a.equal(remaining({ ...study, budget: 0 }).length, 0));
test("pending spends immediately", () => a.equal(pending.budget, 3));
test("pending consumes shared patch", () =>
  a.ok(!remaining(pending).some((t) => t.id === "T2")));
test("blank consumes shared patch", () =>
  a.ok(!remaining(blank).some((t) => t.id === "T2")));
test("blank leaves population", () => a.equal(view(blank).finding.total, 32));
test("second blank", () =>
  a.throws(() => act(act(blank, "authorise", "T5"), "record", "T5", "blank")));
test("cannot rewrite blank", () =>
  a.throws(() => act(blank, "revise", "T4", "yes", "reason")));
test("must change answer", () =>
  a.throws(() => act(yes, "revise", "T4", "yes", "reason")));
test("must explain appeal", () =>
  a.throws(() => act(yes, "revise", "T4", "no", " ")));
test("appeal preserves budget and original", () => {
  const s = act(yes, "revise", "T4", "no", "image");
  a.deepEqual(
    [s.budget, s.readings[0].revision, yes.readings[0].answer],
    [3, 2, "yes"],
  );
});
test("unexpected payload", () => a.throws(() => act(study, "submit", "T4")));
test("wrong operator", () =>
  a.throws(() =>
    act(study, "submit", undefined, undefined, undefined, "examiner"),
  ));
test("cannot submit pending", () => a.throws(() => act(pending, "submit")));
test("cannot record another inspection", () =>
  a.throws(() => act(pending, "record", "T5", "no")));
test("published immutable", () =>
  a.throws(() => act(act(act(study, "submit"), "publish"), "authorise", "T4")));
test("proof needs both readings", () => {
  const result = analyse([...yes.readings, { test: "T5", answer: "no" }]);
  a.deepEqual(result.core, ["T4", "T5"]);
  a.equal(result.checks.length, 4);
});
test("exact opening options and tolerance", () => {
  const control = reference(c, worlds),
    plan = recommend(study);
  a.equal(plan.preferred, "T6");
  control.choices.forEach((r, i) => {
    const p = plan.choices[i];
    a.equal(p.id, r.id);
    for (const k of ["cost", "mean", "worst"])
      a.ok(Math.abs(p[k] - r[k]) <= 1e-9);
  });
});
test("no blank branch after blank", () =>
  a.ok(
    recommend(blank).choices.every((x) =>
      x.branches.every((b) => b.answer !== "blank"),
    ),
  ));
test("stop with no budget", () =>
  a.equal(recommend({ ...study, budget: 0 }).preferred, "STOP"));
test("Ash appeal and minimum repairs", () =>
  require("child_process").execFileSync(
    process.execPath,
    [
      "-e",
      `
const a=require('assert/strict'),e=require('./dist/evidence'),f=require('./dist/folio');let s=f.opening()
for(const cmd of require('./data/appeal.json')){
s=f.decide(s,{...cmd,version:s.version},['record','revise'].includes(cmd.action)?'examiner':cmd.action==='publish'?'historian':'curator')
const v=e.analyse(s.readings)
if(s.version===7){a.equal(v.confidence,null);a.deepEqual(v.core,['L1','L2','L3']);a.deepEqual(v.repair,['L1']);a.equal(e.recommend(s).choices.length,0)}
if(s.version===8){a.equal(v.verdict,'Affirmed');a.deepEqual(v.core,['L1']);a.equal(s.budget,0)}
}`,
    ],
    { env: { ...process.env, COLLECTION: "ash" } },
  ));
