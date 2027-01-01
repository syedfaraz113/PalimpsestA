const { login, request } = require("./rehearsal.cjs"),
  assert = require("assert/strict");
async function run() {
  const token = await login("curator"),
    id = "cache-" + Date.now(),
    path = "api/folio/" + id;
  async function read(tag) {
    const start = performance.now(),
      s = await request(path, token),
      ms = performance.now() - start;
    const metrics = await (await fetch("http://127.0.0.1:3000/metrics")).text();
    console.log(
      tag,
      id,
      s.version,
      ms.toFixed(3) + "ms",
      metrics
        .split("\n")
        .filter((l) => l.startsWith("palimpsest_cache_reads_total{"))
        .join(" "),
    );
    return s.version;
  }
  assert.equal(await read("cold"), 0);
  assert.equal(await read("warm"), 0);
  await request(path, token, { action: "open", version: 0, key: "one" });
  assert.equal(await read("after commit"), 1);
  assert.equal(await read("repeat"), 1);
}
run();
