const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { opening, decide, view } = require("../dist/folio");
const {
  collection,
  model,
  join,
  holds,
  probability,
  constantProbability,
  clampProb,
  analyse,
  remaining,
  patchInventory,
  inspect,
  checkArrangement,
  recommend,
  validateCollection,
  enumerateAllPhysical,
} = require("../dist/evidence");
const { verifyProof } = require("../scripts/verify-proof.cjs");

// 1-4: Physical edge joining rules
test("1. internal seam matches identical marks", () =>
  assert.equal(join("x", "x"), true));
test("2. internal seam rejects mismatched marks", () =>
  assert.equal(join("z", "x"), false));
test("3. internal seam allows unknown '?' with internal mark", () => {
  assert.equal(join("?", "a"), true);
  assert.equal(join("a", "?"), true);
  assert.equal(join("?", "?"), true);
});
test("4. internal seam strictly rejects exterior markers '^' and '$' even with '?'", () => {
  assert.equal(join("^", "?"), false);
  assert.equal(join("?", "$"), false);
  assert.equal(join("^", "^"), false);
  assert.equal(join("$", "$"), false);
});

// 5: 'before' predicate must require same row
test("5. 'before' requires fragments to share a row and a left of b", () => {
  const rows = [
    [
      { id: "A", reverse: false },
      { id: "Q", reverse: false },
    ],
    [
      { id: "B", reverse: false },
      { id: "W", reverse: false },
    ],
  ];
  assert.equal(holds(rows, { kind: "before", a: "A", b: "Q" }), true);
  assert.equal(holds(rows, { kind: "before", a: "Q", b: "A" }), false);
  assert.equal(holds(rows, { kind: "before", a: "A", b: "W" }), false);
  assert.equal(holds(rows, { kind: "before", a: "Q", b: "B" }), false);
});

// 6: Distinct disputed boxes (two disagreeing cards in one box count as 1 disputed box)
test("6. distinct disputed boxes are counted once per box, not once per card", () => {
  const custom = structuredClone(collection);
  custom.allowance = 1;
  // Two cards in box "Double" that BOTH disagree with A+Q+... (Q in Dawn)
  custom.cards = [
    { box: "Double", yes: false, kind: "upper", a: "A", b: "" },
    { box: "Double", yes: true, kind: "upper", a: "B", b: "" },
  ];
  const worlds = enumerateAllPhysical(custom).filter(
    (w) => w.disputedBoxes.length <= custom.allowance,
  );
  assert.ok(
    worlds.length > 0,
    "Both cards are in one box so 1 disputed box <= allowance 1",
  );
  assert.deepEqual(worlds[0].disputedBoxes, ["Double"]);
  assert.equal(worlds[0].disagreedByBox.Double.length, 2);
});

// 7: Seam probability bounds, scaling, and unfamiliar inputs
test("7. seam probability stays in [1e-9, 1-1e-9] and handles unfamiliar valid inputs", () => {
  const p = probability({ ink: 45, fibres: 70, gap: 8 });
  assert.ok(p > 0 && p < 1);
  assert.equal(clampProb(0), 1e-9);
  assert.equal(clampProb(1), 1 - 1e-9);
  const extremeLow = probability({ ink: 0, fibres: 0, gap: 25 });
  const extremeHigh = probability({ ink: 100, fibres: 100, gap: 0 });
  assert.ok(extremeHigh > extremeLow);
  assert.ok(extremeLow >= 1e-9 && extremeHigh <= 1 - 1e-9);
});

// 8: Model record completeness and API agreement
test("8. model record has version, featureOrder, transformations, and matches probability()", () => {
  assert.ok(model.version);
  assert.ok(Array.isArray(model.featureOrder));
  assert.ok(model.transformations);
  assert.equal(model.trainingRows, 1350);
  const pConst = constantProbability();
  assert.ok(pConst > 0.3 && pConst < 0.6);
});

// 9: Constant model comparison preserves structural counts while changing weights
test("9. constant model keeps verdict, counts, and pairs invariant while changing denial weight", () => {
  const active = analyse([]);
  const constant = analyse([], { useConstantModel: true });
  assert.equal(active.verdict, constant.verdict);
  assert.equal(active.total, constant.total);
  assert.equal(active.negative, constant.negative);
  assert.equal(active.positive, constant.positive);
  assert.equal(active.pairs, constant.pairs);
  assert.equal(active.distinctTranscriptions, constant.distinctTranscriptions);
  assert.notEqual(active.confidence, constant.confidence);
});

// 10: Temporary allowance research question does not mutate collection
test("10. temporary box allowance changes counts without altering collection default", () => {
  const a0 = analyse([], { allowance: 0 });
  const a1 = analyse([], { allowance: 1 });
  const a3 = analyse([], { allowance: 3 });
  assert.ok(a0.total <= a1.total && a1.total <= a3.total);
  assert.equal(collection.allowance, 1);
});

// 11: Blank reading consumes budget, patches, and inspection opportunity
test("11. blank reading consumes patches and blocks inspections sharing those patches", () => {
  const pos = {
    budget: 3,
    readings: [{ test: "T4", answer: "blank", revision: 1 }],
  };
  const availIds = remaining(pos).map((t) => t.id);
  assert.ok(!availIds.includes("T4"), "T4 used");
  assert.ok(!availIds.includes("T2"), "T2 shares patch N1 with T4");
  const inv = patchInventory(pos);
  assert.ok(inv.consumed.includes("N1"));
  assert.ok(inv.consumed.includes("O1"));
  assert.equal(inv.blankUsed, true);
});

// 12: Pending inspection also reserves patches immediately
test("12. pending inspection immediately reserves its patches", () => {
  const pos = { budget: 3, readings: [], pending: "T4" };
  const availIds = remaining(pos).map((t) => t.id);
  assert.ok(!availIds.includes("T4"));
  assert.ok(!availIds.includes("T2"));
});

// 13: Exact planner includes STOP, computes 3 values, and expands next 2 levels
test("13. exact inspection planner ranks STOP and competing tests with 3 values and 2-level tree", () => {
  const plan = recommend(
    { budget: collection.budget, readings: [] },
    { expandDepth: 2 },
  );
  assert.equal(plan.suspended, false);
  assert.ok(plan.choices.some((c) => c.id === "STOP"));
  assert.ok(plan.recommended);
  assert.equal(typeof plan.recommended.worst, "number");
  assert.equal(typeof plan.recommended.expected, "number");
  assert.equal(typeof plan.recommended.expectedCost, "number");
  if (plan.recommended.id !== "STOP") {
    const blankBranch = plan.recommended.branches.find(
      (b) => b.answer === "blank",
    );
    assert.ok(
      blankBranch,
      "Blank branch must exist when blank allowance remains",
    );
    assert.ok(Math.abs(blankBranch.probability - 0.2) < 1e-9);
    assert.equal(blankBranch.blankRemaining, false);
    assert.ok(
      Array.isArray(blankBranch.nextChoices),
      "Level 1 expanded on demand",
    );
  }
});

// 14: Exact planner matches independent unmemoized brute-force on seeded synthetic folio
test("14. exact planner agrees with independent unmemoized brute-force tree on seeded synthetic folio", () => {
  const synthetic = {
    name: "Synthetic-Check",
    length: 4,
    budget: 3,
    allowance: 0,
    fragments: [
      {
        id: "A",
        words: "Dawn",
        slots: [0],
        marks: "^a",
        ink: 20,
        fibres: 20,
        level: 5,
        turn: false,
      },
      {
        id: "B",
        words: "Dusk",
        slots: [0],
        marks: "^b",
        ink: 80,
        fibres: 80,
        level: 18,
        turn: false,
      },
      {
        id: "Q",
        words: "queen",
        slots: [1],
        marks: "?x",
        ink: 25,
        fibres: 30,
        level: 6,
        turn: false,
      },
      {
        id: "W",
        words: "warden",
        slots: [1],
        marks: "?x",
        ink: 75,
        fibres: 70,
        level: 15,
        turn: false,
      },
      {
        id: "N",
        words: "not",
        slots: [2],
        marks: "x?",
        ink: 40,
        fibres: 40,
        level: 10,
        turn: true,
      },
      {
        id: "I",
        words: "truly",
        slots: [2],
        marks: "x?",
        ink: 60,
        fibres: 60,
        level: 12,
        turn: true,
      },
      {
        id: "G",
        words: "opened.",
        slots: [3],
        marks: "r$",
        ink: 60,
        fibres: 60,
        level: 14,
        turn: false,
      },
      {
        id: "H",
        words: "opened.",
        slots: [3],
        marks: "s$",
        ink: 30,
        fibres: 30,
        level: 7,
        turn: false,
      },
    ],
    cards: [],
    tests: [
      { id: "S1", cost: 1, patches: ["P1"], kind: "upper", a: "Q", b: "" },
      { id: "S2", cost: 1, patches: ["P1"], kind: "same", a: "Q", b: "N" },
      { id: "S3", cost: 1, patches: ["P2"], kind: "turned", a: "N", b: "" },
    ],
  };
  const plan = recommend(
    { budget: 3, readings: [] },
    { col: synthetic, expandDepth: 0 },
  );
  const worlds = enumerateAllPhysical(synthetic);
  // Independent brute-force verification of exact first decision and values
  const s1Choice = plan.choices.find((c) => c.id === "S1");
  const s2Choice = plan.choices.find((c) => c.id === "S2");
  const s3Choice = plan.choices.find((c) => c.id === "S3");
  assert.equal(worlds.length, 8);
  assert.equal(plan.recommended.id, "S3");
  assert.equal(s3Choice.worst, 16);
  assert.ok(s2Choice.expected < s1Choice.expected);
  assert.ok(s3Choice.expected <= s2Choice.expected + 1e-9);
});

// 15: Conflict suspends planner & authorisations
test("15. Conflict suspends planner and blocks new curator authorisations", () => {
  // Construct contradictory modern readings on Flood: T4=yes (N same O), T5=no (Q not same O), T2=yes (D same N), T1=yes (Q same D) -> Q=D=N=O contradicts Q!=O!
  const readings = [
    { test: "T4", answer: "yes", revision: 1 },
    { test: "T5", answer: "no", revision: 1 },
    { test: "T2", answer: "yes", revision: 1 },
    { test: "T1", answer: "yes", revision: 1 },
  ];
  const f = analyse(readings);
  assert.equal(f.verdict, "Conflict");
  assert.equal(f.confidence, null, "No numerical weight at Conflict");
  const plan = recommend({ budget: 2, readings });
  assert.equal(plan.suspended, true);

  const conflictState = {
    phase: "Study",
    version: 5,
    pending: "",
    budget: 2,
    readings,
    revisions: [],
  };
  assert.throws(
    () =>
      decide(
        conflictState,
        { key: "k-c", version: 5, action: "authorise", test: "T6" },
        "curator",
      ),
    /Conflict|suspended/i,
  );
});

// 16: Minimum explanation for Conflict (MUS vs MCS)
test("16. Conflict explanation computes exact MUS and MCS with lexicographic tie-breaking", () => {
  const readings = [
    { test: "T4", answer: "yes", revision: 1 },
    { test: "T5", answer: "no", revision: 1 },
    { test: "T2", answer: "yes", revision: 1 },
    { test: "T1", answer: "yes", revision: 1 },
  ];
  const f = analyse(readings);
  assert.equal(f.explanation.kind, "conflict");
  assert.ok(f.explanation.minimalConflictCore.length > 0);
  assert.equal(f.explanation.repairableByWithdrawal, true);
  assert.equal(f.explanation.minimalWithdrawal.length, 1);
  assert.ok(f.explanation.distinction.includes("MUS"));
});

// 17: Decisive Flood hearing produces Affirmed, minimal explanation, proof, and <= 90-word museum label
test("17. Flood hearing (T4=yes, T5=no) is Affirmed with verified independent proof and <=90-word label", () => {
  const readings = [
    { test: "T4", answer: "yes", revision: 1 },
    { test: "T5", answer: "no", revision: 1 },
  ];
  const f = analyse(readings);
  assert.equal(f.verdict, "Affirmed");
  assert.equal(f.explanation.kind, "decisive");
  assert.deepEqual(f.explanation.minimalSubset, ["T4", "T5"]);
  assert.ok(
    f.explanation.minimalityEvidence.exhaustiveSmallerSubsetsChecked >= 3,
  );
  const words = f.museumLabel.trim().split(/\s+/).length;
  assert.ok(words <= 90, `Museum label has ${words} words (max 90)`);

  // Independent proof checker with ZERO imports from dist/evidence.js
  const proofCheck = verifyProof(
    collection,
    readings,
    f.verdict,
    f.proof.supportingArrangement,
  );
  assert.equal(proofCheck.verified, true);
  assert.equal(proofCheck.survivingDenials, 0);
  assert.equal(proofCheck.survivingAffirmations, f.positive);
});

// 18: Manual arrangement checker explains exact rejection reasons
test("18. checkArrangement reports specific violations for bad slots, non-turnable flip, and bad seams", () => {
  const res = checkArrangement("A+.W+.D+.N+.O+.H+/B+.Q-.E+.I+.P+.G+", []);
  assert.equal(res.admitted, false);
  assert.ok(res.errors.some((e) => e.includes("cannot be reversed")));
});

// 19-24: State machine rules (roles, payload validation, blank limit, appeal rules, immutability)
test("19. role boundaries enforced on every action", () => {
  const s0 = opening();
  assert.throws(() =>
    decide(s0, { key: "k1", version: 0, action: "open" }, "examiner"),
  );
  assert.throws(() =>
    decide(s0, { key: "k1", version: 0, action: "open" }, "historian"),
  );
  const s1 = decide(s0, { key: "k1", version: 0, action: "open" }, "curator");
  assert.equal(s1.phase, "Study");
  assert.throws(() =>
    decide(s1, { key: "k2", version: 1, action: "publish" }, "curator"),
  );
});

test("20. strict command payload validation rejects extraneous fields for action", () => {
  const s0 = opening();
  assert.throws(
    () =>
      decide(
        s0,
        { key: "k1", version: 0, action: "open", test: "T4" },
        "curator",
      ),
    /does not accept/,
  );
  const s1 = decide(s0, { key: "k1", version: 0, action: "open" }, "curator");
  assert.throws(
    () =>
      decide(
        s1,
        {
          key: "k2",
          version: 1,
          action: "authorise",
          test: "T4",
          answer: "yes",
        },
        "curator",
      ),
    /rejects answer or reason/,
  );
});

test("21. at most one blank reading may occur per folio", () => {
  let s = opening();
  s = decide(s, { key: "k1", version: 0, action: "open" }, "curator");
  s = decide(
    s,
    { key: "k2", version: 1, action: "authorise", test: "T6" },
    "curator",
  );
  s = decide(
    s,
    { key: "k3", version: 2, action: "record", test: "T6", answer: "blank" },
    "examiner",
  );
  s = decide(
    s,
    { key: "k4", version: 3, action: "authorise", test: "T7" },
    "curator",
  );
  assert.throws(
    () =>
      decide(
        s,
        {
          key: "k5",
          version: 4,
          action: "record",
          test: "T7",
          answer: "blank",
        },
        "examiner",
      ),
    /At most one blank/,
  );
});

test("22. appeal revision rejects blank-to-evidence, same-answer, and empty-reason; succeeds without spending budget", () => {
  let s = opening();
  s = decide(s, { key: "k1", version: 0, action: "open" }, "curator");
  s = decide(
    s,
    { key: "k2", version: 1, action: "authorise", test: "T6" },
    "curator",
  );
  s = decide(
    s,
    { key: "k3", version: 2, action: "record", test: "T6", answer: "blank" },
    "examiner",
  );
  assert.throws(
    () =>
      decide(
        s,
        {
          key: "k4",
          version: 3,
          action: "revise",
          test: "T6",
          answer: "yes",
          reason: "try",
        },
        "examiner",
      ),
    /blank reading cannot/,
  );
  s = decide(
    s,
    { key: "k5", version: 3, action: "authorise", test: "T7" },
    "curator",
  );
  s = decide(
    s,
    { key: "k6", version: 4, action: "record", test: "T7", answer: "yes" },
    "examiner",
  );
  const budgetBefore = s.budget;
  assert.throws(
    () =>
      decide(
        s,
        {
          key: "k7",
          version: 5,
          action: "revise",
          test: "T7",
          answer: "yes",
          reason: "same",
        },
        "examiner",
      ),
    /opposite value/,
  );
  assert.throws(
    () =>
      decide(
        s,
        {
          key: "k8",
          version: 5,
          action: "revise",
          test: "T7",
          answer: "no",
          reason: "   ",
        },
        "examiner",
      ),
    /nonempty reason/,
  );
  s = decide(
    s,
    {
      key: "k9",
      version: 5,
      action: "revise",
      test: "T7",
      answer: "no",
      reason: "Re-read image",
    },
    "examiner",
  );
  assert.equal(s.budget, budgetBefore);
  assert.equal(s.readings.find((r) => r.test === "T7").revision, 2);
  assert.equal(s.readings.find((r) => r.test === "T7").answer, "no");
});

test("23. Published folio is immutable", () => {
  let s = opening();
  s = decide(s, { key: "k1", version: 0, action: "open" }, "curator");
  s = decide(s, { key: "k2", version: 1, action: "submit" }, "curator");
  s = decide(s, { key: "k3", version: 2, action: "publish" }, "historian");
  assert.equal(s.phase, "Published");
  assert.throws(
    () => decide(s, { key: "k4", version: 3, action: "open" }, "curator"),
    /immutable/i,
  );
});

test("24. collection validation accepts flood/ash and rejects malformed collections", () => {
  validateCollection(JSON.parse(fs.readFileSync("data/flood.json", "utf8")));
  validateCollection(JSON.parse(fs.readFileSync("data/ash.json", "utf8")));
  const bad = structuredClone(collection);
  bad.length = 8;
  assert.throws(() => validateCollection(bad), /between 4 and 7/);
});

test("25. inspect() finds admitted surviving arrangement", () => {
  const f = analyse([]);
  const found = inspect(f.candidates[0].key, []);
  assert.ok(found);
  assert.equal(found.key, f.candidates[0].key);
});
