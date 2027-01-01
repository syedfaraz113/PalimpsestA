const test = require("node:test"),
  assert = require("assert/strict"),
  fs = require("fs"),
  { execFileSync } = require("child_process");
const { enumerate, reference } = require("../scripts/reference.cjs");
const original = require("../data/flood.json");
let seed = 241934;
const random = () =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
for (let i = 0; i < 5; i++) {
  const c = {
    name: "Test " + i,
    budget: 2,
    allowance: i % 2,
    length: 4,
    fragments: original.fragments
      .filter((x) => "ABQWNIGH".includes(x.id))
      .map((t, j) => ({
        ...t,
        slots: [j >> 1],
        marks: ["^x", "xx", "xx", "x$"][j >> 1],
        turn: j === 2 || j === 4,
        ink: Math.floor(random() * 101),
      })),
    tests: [
      { kind: "upper", a: "Q", id: "U", cost: 1, patches: ["p"] },
      { kind: "before", a: "Q", b: "N", id: "P", cost: 1, patches: ["q"] },
      {
        kind: "turned",
        a: "N",
        id: "T",
        cost: 1,
        patches: [i % 2 ? "p" : "r"],
      },
    ],
    cards: [
      { box: "A", kind: "same", a: "N", b: "H", yes: random() < 0.5 },
      { box: "A", kind: "turned", a: "Q", yes: random() < 0.5 },
    ],
  };
  test("seed 241934 • joint enumeration and control " + i, () => {
    const name = "test-" + process.pid + "-" + i,
      path = "data/" + name + ".json";
    fs.writeFileSync(path, JSON.stringify(c));
    try {
      const worlds = enumerate(c),
        control = reference(c, worlds);
      const result = JSON.parse(
        execFileSync(
          process.execPath,
          [
            "-e",
            "const e=require('./dist/evidence');console.log(JSON.stringify([e.analyse([]),e.recommend({budget:2,readings:[]})]))",
          ],
          { env: { ...process.env, COLLECTION: name } },
        ),
      );
      assert.equal(result[0].total, worlds.length);
      assert.equal(result[0].negative, worlds.filter((w) => w.d).length);
      assert.deepEqual(
        result[1].choices.map((x) => x.id),
        control.choices.map((x) => x.id),
      );
      for (const [j, row] of control.choices.entries())
        for (const k of ["mean", "cost", "worst"])
          assert.ok(Math.abs(row[k] - result[1].choices[j][k]) < 1e-9);
    } finally {
      fs.unlinkSync(path);
    }
  });
}
