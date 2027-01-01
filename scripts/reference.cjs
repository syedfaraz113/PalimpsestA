// Independent proof. Place both strips of each column before moving right.
function enumerate(c) {
  const at = new Map(),
    out = [];
  function visit(n) {
    const x = n >> 1,
      y = n % 2;
    if (x === c.length) {
      function truth({ kind, a, b }) {
        const u = at.get(a),
          v = at.get(b);
        if (kind === "turned") return u.flip;
        if (kind === "upper") return !u.y;
        return u.y === v.y && (kind === "same" || u.x < v.x);
      }
      if (
        new Set(c.cards.filter((t) => truth(t) !== t.yes).map((t) => t.box))
          .size > c.allowance
      )
        return;
      const key = [0, 1]
        .map((y) =>
          [...at]
            .filter(([_, t]) => t.y === y)
            .map(([id, t]) => id + (t.flip ? "-" : "+"))
            .join("."),
        )
        .join("/");
      out.push({
        key,
        d: at.get("Q").y === at.get("N").y,
        ...Object.fromEntries(
          c.tests.map((t) => [t.id, truth(t) ? "yes" : "no"]),
        ),
      });
      return;
    }
    for (const t of c.fragments) {
      if (at.has(t.id) || !t.slots.includes(x) || (!x && t.id !== "AB"[y]))
        continue;
      for (const flip of t.turn ? [true, false] : [false]) {
        const [l, r] = flip ? [...t.marks].reverse() : t.marks;
        if (x === 0 ? l !== "^" : "^$".includes(l)) continue;
        if (x === c.length - 1 ? r !== "$" : "^$".includes(r)) continue;
        if (x) {
          const prev = [...at.values()].find((v) => v.x === x - 1 && v.y === y);
          if (l !== prev.r && l !== "?" && prev.r !== "?") continue;
        }
        at.set(t.id, { x, y, r, flip });
        visit(n + 1);
        at.delete(t.id);
      }
    }
  }
  visit(0);
  return out;
}
function proof(worlds, readings) {
  const pool = worlds.filter((w) =>
    readings.every((r) => r.answer === "blank" || w[r.test] === r.answer),
  );
  const negative = pool.filter((w) => w.d).length;
  return { total: pool.length, negative, positive: pool.length - negative };
}
function reference(c, worlds) {
  const states = new Set(),
    start = performance.now();
  function tree(pool, money, used, blank) {
    states.add(
      JSON.stringify([pool.map((w) => w.key), money, [...used].sort(), blank]),
    );
    const d = pool.filter((w) => w.d).length,
      pairs = d * (pool.length - d);
    const options = [{ id: "STOP", worst: pairs, mean: pairs, cost: 0 }];
    if (pairs)
      for (const t of c.tests) {
        if (t.cost > money || t.patches.some((x) => used.includes(x))) continue;
        const z = { id: t.id, cost: t.cost, worst: 0, mean: 0 };
        for (const a of ["blank", "yes", "no"]) {
          if (a === "blank" && !blank) continue;
          const sub = pool.filter((w) => a === "blank" || w[t.id] === a);
          if (!sub.length) continue;
          const p =
            a === "blank"
              ? 0.2
              : (sub.length / pool.length) * (blank ? 0.8 : 1);
          const child = tree(
            sub,
            money - t.cost,
            used.concat(t.patches),
            blank && a !== "blank",
          )[0];
          z.worst = Math.max(z.worst, child.worst);
          z.mean += child.mean * p;
          z.cost += child.cost * p;
        }
        options.push(z);
      }
    return options.sort((x, y) => {
      for (const k of ["worst", "mean", "cost"])
        if (Math.abs(x[k] - y[k]) > 1e-9) return x[k] - y[k];
      return x.id === "STOP" || (y.id !== "STOP" && x.id < y.id) ? -1 : 1;
    });
  }
  return {
    choices: tree(worlds, c.budget, [], true),
    states: states.size,
    ms: performance.now() - start,
  };
}
module.exports = { proof, enumerate, reference };
if (require.main === module) {
  const fs = require("fs"),
    c = JSON.parse(fs.readFileSync(process.argv[2])),
    events = JSON.parse(fs.readFileSync(process.argv[3])),
    active = new Map();
  for (const { command: x } of events.slice(
    0,
    Number(process.argv[4] ?? events.length),
  ))
    if (x.answer) active.set(x.test, x);
  const worlds = enumerate(c);
  console.log(proof(worlds, [...active.values()]));
}
