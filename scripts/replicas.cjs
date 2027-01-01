// Standalone verification harness for a disposable database. Uses a local reverse proxy.
const http = require("http"),
  { spawn } = require("child_process"),
  fs = require("fs"),
  assert = require("assert/strict");
if (!process.env.DATABASE_URL || !process.env.REDIS_URL)
  throw Error("Use disposable PostgreSQL and Redis services");
process.env.BASE_URL = "http://127.0.0.1:3090";
const { run } = require("./load.cjs"),
  { request, login, field } = require("./rehearsal.cjs");
const workers = new Map();
let index = 0;
const edge = http.createServer((req, res) => {
  const choices = [...workers.keys()];
  const upstream = http.request(
    {
      host: "127.0.0.1",
      port: choices[index++ % choices.length],
      path: req.url,
      method: req.method,
      headers: req.headers,
    },
    (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    },
  );
  upstream.on("error", () => {
    res.writeHead(502);
    res.end();
  });
  req.pipe(upstream);
});
async function start(port) {
  const name = port === 3001 ? "west" : "east";
  const out = fs.openSync("exports/" + name + ".log", "a");
  const child = spawn(process.execPath, ["dist/main.js"], {
    env: { ...process.env, PORT: String(port), INSTANCE: name },
    stdio: ["ignore", out, out],
  });
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 100));
    try {
      const res = await fetch("http://127.0.0.1:" + port + "/health");
      if (res.ok) {
        workers.set(port, child);
        return;
      }
    } catch {}
  }
  child.kill();
  throw Error("Startup failed");
}
async function stop(port) {
  const child = workers.get(port);
  workers.delete(port);
  await new Promise((r) => {
    child.once("exit", r);
    child.kill();
  });
}
async function main() {
  fs.mkdirSync("exports", { recursive: true });
  edge.listen(3090, "127.0.0.1");
  try {
    await Promise.all([start(3000), start(3001)]);
    const token = await login("curator");
    const events = await field(require("../data/hearing.json"), "publication");
    const check = async () => {
      const nodes = new Set();
      for (let i = 0; i < 6; i++) {
        const r = await fetch(
          process.env.BASE_URL + "/api/folio/publication?at=7",
          { headers: { Authorization: "Bearer " + token } },
        );
        nodes.add(r.headers.get("x-node"));
        assert.deepEqual(await r.json(), events.at(-1).response);
      }
      assert.equal(nodes.size, 2);
      console.log("Published v7 identical on", ...nodes);
    };
    await check();
    await run("healthy");
    await run("interrupted", (up) => (up ? start(3001) : stop(3001)));
    await check();
    for (const port of workers.keys())
      fs.writeFileSync(
        "evidence/" + port + ".prom",
        await (await fetch("http://127.0.0.1:" + port + "/metrics")).text(),
      );
  } finally {
    edge.close();
    for (const child of workers.values()) child.kill();
  }
}
main();
