const rows = require("../data/archive.json");
const { probability, model } = require("../dist/evidence");
const test = rows.filter((r) => r.batch > 90);
const mean = (a) => a.reduce((n, v) => n + v, 0) / a.length;
function summary(predict) {
  const bins = Array.from({ length: 5 }, () => []);
  const obs = test.map((row) => {
    const p = predict(row);
    bins[Math.min(4, Math.floor(p * 5))].push({ p, y: row.joined });
    return (p - row.joined) ** 2;
  });
  return {
    n: obs.length,
    brier: mean(obs),
    bands: bins.map((b, i) => ({
      lower: i / 5,
      n: b.length,
      predicted: mean(b.map((s) => s.p)),
      observed: mean(b.map((s) => s.y)),
    })),
  };
}
console.log(
  JSON.stringify(
    Object.fromEntries(
      Object.entries(model.methods).map(([name, m]) => [
        name,
        summary((s) => probability(s, m.w)),
      ]),
    ),
    null,
    2,
  ),
);
