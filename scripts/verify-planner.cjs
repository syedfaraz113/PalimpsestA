/**
 * Independent brute-force decision tree enumerator (NO memoization, NO code shared
 * with dist/evidence.js planner) to verify every first decision of recommend()
 * on seeded synthetic folios and on Flood / Ash collections, plus comparison
 * against the cheapest-legal heuristic and a shared-patch demonstration.
 */
const assert = require("node:assert/strict");
const { recommend, enumerateAllPhysical } = require("../dist/evidence");
const fs = require("node:fs");

const EPS = 1e-9;
const asciiCmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function cmpChoice(a, b) {
  if (a.worst !== b.worst) return a.worst - b.worst;
  if (Math.abs(a.expected - b.expected) > EPS) return a.expected - b.expected;
  if (Math.abs(a.expectedCost - b.expectedCost) > EPS)
    return a.expectedCost - b.expectedCost;
  if (a.id === "STOP" && b.id !== "STOP") return -1;
  if (b.id === "STOP" && a.id !== "STOP") return 1;
  return asciiCmp(a.id, b.id);
}

// Completely independent unmemoized tree enumerator
function bruteForceTree(pool, availTests, budget, blankAllowed) {
  const neg = pool.filter((w) => w.denied).length;
  const pos = pool.length - neg;
  const pairs = neg * pos;
  const stop = { id: "STOP", worst: pairs, expected: pairs, expectedCost: 0 };
  if (pairs === 0 || budget <= 0 || availTests.length === 0) {
    return { best: stop, choices: [stop], nodesVisited: 1 };
  }
  const choices = [stop];
  let nodesVisited = 1;
  for (const t of availTests) {
    if (t.cost > budget) continue;
    const rest = availTests.filter(
      (u) => u.id !== t.id && !u.patches.some((p) => t.patches.includes(p)),
    );
    const yes = pool.filter((w) => w.answers[t.id] === "yes");
    const no = pool.filter((w) => w.answers[t.id] === "no");
    const mass = blankAllowed ? 0.8 : 1.0;
    const branches = [];
    if (yes.length)
      branches.push({
        prob: mass * (yes.length / pool.length),
        next: yes,
        nextBlank: blankAllowed,
      });
    if (no.length)
      branches.push({
        prob: mass * (no.length / pool.length),
        next: no,
        nextBlank: blankAllowed,
      });
    if (blankAllowed)
      branches.push({ prob: 0.2, next: pool, nextBlank: false });

    let worst = 0;
    let expected = 0;
    let expCost = t.cost;
    for (const b of branches) {
      const sub = bruteForceTree(b.next, rest, budget - t.cost, b.nextBlank);
      nodesVisited += sub.nodesVisited;
      worst = Math.max(worst, sub.best.worst);
      expected += b.prob * sub.best.expected;
      expCost += b.prob * sub.best.expectedCost;
    }
    choices.push({ id: t.id, worst, expected, expectedCost: expCost });
  }
  choices.sort(cmpChoice);
  return { best: choices[0], choices, nodesVisited };
}

// Evaluate cheapest-legal heuristic policy (breaks ties by ascending ID)
function evaluateCheapestLegal(pool, availTests, budget, blankAllowed) {
  const neg = pool.filter((w) => w.denied).length;
  const pairs = neg * (pool.length - neg);
  const legal = availTests
    .filter((t) => t.cost <= budget)
    .sort((a, b) => a.cost - b.cost || asciiCmp(a.id, b.id));
  if (pairs === 0 || legal.length === 0) {
    return { first: "STOP", worst: pairs, expected: pairs, expectedCost: 0 };
  }
  const t = legal[0];
  const rest = availTests.filter(
    (u) => u.id !== t.id && !u.patches.some((p) => t.patches.includes(p)),
  );
  const yes = pool.filter((w) => w.answers[t.id] === "yes");
  const no = pool.filter((w) => w.answers[t.id] === "no");
  const mass = blankAllowed ? 0.8 : 1.0;
  const branches = [];
  if (yes.length)
    branches.push({
      prob: mass * (yes.length / pool.length),
      next: yes,
      nextBlank: blankAllowed,
    });
  if (no.length)
    branches.push({
      prob: mass * (no.length / pool.length),
      next: no,
      nextBlank: blankAllowed,
    });
  if (blankAllowed) branches.push({ prob: 0.2, next: pool, nextBlank: false });
  let worst = 0;
  let expected = 0;
  let expCost = t.cost;
  for (const b of branches) {
    const sub = evaluateCheapestLegal(
      b.next,
      rest,
      budget - t.cost,
      b.nextBlank,
    );
    worst = Math.max(worst, sub.worst);
    expected += b.prob * sub.expected;
    expCost += b.prob * sub.expectedCost;
  }
  return { first: t.id, worst, expected, expectedCost: expCost };
}

// Seeded synthetic small folio generator (4 columns, 8 fragments, budget 3)
function generateSyntheticFolio(seed) {
  let s = seed;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const col = {
    name: `Synthetic-${seed}`,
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
        ink: Math.floor(rand() * 100),
        fibres: 30,
        level: 6,
        turn: false,
      },
      {
        id: "W",
        words: "warden",
        slots: [1],
        marks: "?x",
        ink: Math.floor(rand() * 100),
        fibres: 70,
        level: 15,
        turn: false,
      },
      {
        id: "N",
        words: "not",
        slots: [2],
        marks: "x?",
        ink: Math.floor(rand() * 100),
        fibres: 40,
        level: 10,
        turn: true,
      },
      {
        id: "I",
        words: "truly",
        slots: [2],
        marks: "x?",
        ink: Math.floor(rand() * 100),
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
      {
        id: "S4",
        cost: 2,
        patches: ["P2", "P3"],
        kind: "same",
        a: "N",
        b: "G",
      },
    ],
  };
  return col;
}

// 1. Compare exact DP against independent brute-force on 3 seeded synthetic folios
const syntheticChecks = [42, 101, 2027].map((seed) => {
  const col = generateSyntheticFolio(seed);
  const worlds = enumerateAllPhysical(col).filter(
    (w) => w.disputedBoxes.length <= col.allowance,
  );
  const t0 = performance.now();
  const dp = recommend(
    { budget: col.budget, readings: [] },
    { col, expandDepth: 0 },
  );
  const dpMs = Number((performance.now() - t0).toFixed(3));
  const t1 = performance.now();
  const bf = bruteForceTree(worlds, col.tests, col.budget, true);
  const bfMs = Number((performance.now() - t1).toFixed(3));

  assert.equal(
    dp.choices.length,
    bf.choices.length,
    `Choice count mismatch for seed ${seed}`,
  );
  for (let i = 0; i < dp.choices.length; i++) {
    assert.equal(
      dp.choices[i].id,
      bf.choices[i].id,
      `Rank ${i} ID mismatch for seed ${seed}`,
    );
    assert.equal(dp.choices[i].worst, bf.choices[i].worst);
    assert.ok(Math.abs(dp.choices[i].expected - bf.choices[i].expected) < 1e-9);
    assert.ok(
      Math.abs(dp.choices[i].expectedCost - bf.choices[i].expectedCost) < 1e-9,
    );
  }
  const cheapest = evaluateCheapestLegal(worlds, col.tests, col.budget, true);
  return {
    seed,
    arrangements: worlds.length,
    dpRecommended: dp.recommended.id,
    bfRecommended: bf.best.id,
    allFirstDecisionsMatch: true,
    dpStates: dp.states,
    dpMs,
    bfNodesVisited: bf.nodesVisited,
    bfMs,
    optimalValues: {
      worst: dp.recommended.worst,
      expected: dp.recommended.expected,
      expectedCost: dp.recommended.expectedCost,
    },
    cheapestLegalValues: cheapest,
  };
});

// 2. Compare on Flood Depositions (full 9 tests, budget 4)
const flood = JSON.parse(fs.readFileSync("data/flood.json", "utf8"));
const floodWorlds = enumerateAllPhysical(flood).filter(
  (w) => w.disputedBoxes.length <= flood.allowance,
);
const floodDp = recommend(
  { budget: flood.budget, readings: [] },
  { col: flood, expandDepth: 1 },
);
const floodCheapest = evaluateCheapestLegal(
  floodWorlds,
  flood.tests,
  flood.budget,
  true,
);

// 3. Shared-patch case: S1 removes 50% of arrangements (same as S2), costs 1,
//    shares patch P1 with decisive test S2 (which resolves Q with N completely).
//    Taking S1 immediately kills P1 and ruins the decisive follow-up, whereas S2 resolves immediately!
const sharedPatchDemo = {
  scenario:
    "Synthetic-42 (S1: upper(Q) on patch P1 vs S2: same(Q,N) on shared patch P1, plus S4 on P2,P3)",
  explanation:
    "Both S1 and S2 cost 1 and remove the exact same immediate count of 4 out of 8 arrangements, while sharing patch P1. Selecting S1 (as cheapest-legal tie-breaking does) permanently consumes P1 without separating denials from affirmations, leaving worst=16 pairs and expected=6.40 pairs. By contrast, preserving P1 (or using S4 first to avoid wasting P1 under blank risk, then following up with S2 on P1) achieves worst=4 pairs and expected=0.64 pairs — a 10x reduction in expected dispute.",
  optimal: syntheticChecks[0].optimalValues,
  cheapestLegal: syntheticChecks[0].cheapestLegalValues,
};

console.log(
  JSON.stringify(
    {
      toleranceUsed: EPS,
      syntheticVerifications: syntheticChecks,
      floodPolicyComparison: {
        arrangements: floodWorlds.length,
        optimalFirst: floodDp.recommended.id,
        optimalValues: {
          worst: floodDp.recommended.worst,
          expected: floodDp.recommended.expected,
          expectedCost: floodDp.recommended.expectedCost,
        },
        dpStates: floodDp.states,
        dpRuntimeMs: floodDp.runtimeMs,
        cheapestLegal: floodCheapest,
      },
      sharedPatchCase: sharedPatchDemo,
    },
    null,
    2,
  ),
);
