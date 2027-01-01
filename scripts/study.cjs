const { enumerate, reference, proof } = require("./reference.cjs");
const {
  collection: c,
  analyse,
  recommend,
  revision,
  inspect,
  inventory,
} = require("../dist/evidence");
const { opening, decide } = require("../dist/folio");
const assert = require("assert/strict");
const worlds = enumerate(c);
const control = reference(c, worlds);
let state = opening();
const start = performance.now(),
  plan = recommend(state),
  ms = performance.now() - start;
assert.equal(control.choices.length, plan.choices.length);
control.choices.forEach((x, i) => {
  assert.equal(x.id, plan.choices[i].id);
  for (const k of ["mean", "cost", "worst"])
    assert(Math.abs(x[k] - plan.choices[i][k]) <= 1e-9);
});
const snapshots = [];
for (const cmd of require(
  process.env.COLLECTION === "ash"
    ? "../data/appeal.json"
    : "../data/hearing.json",
)) {
  state = decide(
    state,
    { ...cmd, version: state.version },
    ["record", "revise"].includes(cmd.action)
      ? "examiner"
      : cmd.action === "publish"
        ? "historian"
        : "curator",
  );
  const f = analyse(state.readings);
  for (const x of f.checks.concat([
    { ids: state.readings.map((r) => r.test), ...f },
  ])) {
    const p = proof(
      worlds,
      state.readings.filter((r) => x.ids.includes(r.test)),
    );
    for (const k in p) assert.equal(p[k], x[k]);
  }
  if (["open", "record", "revise", "publish"].includes(cmd.action)) {
    const policy = recommend(state, { expandDepth: 0 }),
      constant = analyse(state.readings, c.allowance, true);
    const blank = state.readings.map((r) => {
      const readings = state.readings.map((x) =>
          r === x ? { ...x, answer: "blank" } : x,
        ),
        a = analyse(readings);
      return {
        instead: r.test,
        total: a.total,
        verdict: a.verdict,
        preferred: recommend({ ...state, readings }).preferred,
      };
    });
    snapshots.push({
      state,
      patches: inventory(state),
      finding: f,
      witnesses: [f.candidates[0]?.key, f.contrast]
        .filter(Boolean)
        .map((k) => inspect(k, state.readings)),
      constant: {
        top: constant.candidates[0],
        denialWeight: constant.confidence,
      },
      blank,
      policy,
    });
  }
}
console.log(
  JSON.stringify(
    {
      revision,
      control,
      ms,
      states: plan.states,
      cheap: recommend(opening(), true).choices[0],
      snapshots,
    },
    null,
    2,
  ),
);
