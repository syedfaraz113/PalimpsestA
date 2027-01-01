const rows = require("../data/archive.json"),
  fs = require("fs");
const train = rows.filter((x) => x.batch <= 75),
  dev = rows.filter((x) => x.batch > 75 && x.batch <= 90);
const mean = (a) => a.reduce((a, b) => a + b, 0) / a.length;
const constant = mean(train.map((r) => r.joined));
function features(s) {
  const a = s.ink / 100,
    b = s.fibres / 100,
    c = s.gap / 25;
  return [1, a, b, c, a * b, a * c, b * c, a * a, b * b, c * c];
}
function fit(n) {
  const w = Array(n).fill(0);
  function predict(x) {
    return 1 / (1 + Math.exp(-w.reduce((z, v, i) => z + v * x[i], 0)));
  }
  const data = train.map((s) => [features(s), s.joined]);
  for (let epoch = 0; epoch < 200; epoch++)
    for (const [x, y] of data) {
      const delta = (y - predict(x)) * 0.025;
      for (let i = 0; i < n; i++) w[i] += delta * x[i];
    }
  return {
    w,
    development: mean(dev.map((s) => (s.joined - predict(features(s))) ** 2)),
  };
}
const logit = fit(4),
  quadratic = fit(10);
const methods = {
  constant: {
    development: mean(dev.map((s) => (s.joined - constant) ** 2)),
    w: [Math.log(constant / (1 - constant))],
  },
  logit,
  quadratic,
};
const selected = Object.keys(methods).sort(
  (a, b) => methods[a].development - methods[b].development,
)[0];
const model = {
  version: "seam-2",
  source: "data/archive.json",
  sha256: require("crypto")
    .createHash("sha256")
    .update(fs.readFileSync("data/archive.json"))
    .digest("hex"),
  command: "npm run train",
  fit: "1-75",
  development: "76-90",
  evaluation: "91-120",
  order: "file order, zero initialization, 200 passes, SGD step .025",
  features: [
    "1",
    "a=ink/100",
    "b=fibres/100",
    "c=gap/25",
    "ab",
    "ac",
    "bc",
    "aa",
    "bb",
    "cc",
  ],
  constant,
  methods,
  selected,
  w: methods[selected].w,
};
fs.writeFileSync("data/model.json", JSON.stringify(model, null, 2) + "\n");
console.log(selected, logit.development, quadratic.development);
