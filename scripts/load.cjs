const { login, request } = require("./rehearsal.cjs"),
  os = require("os"),
  fs = require("fs"),
  { execFileSync } = require("child_process");
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
async function run(mode = "healthy", change) {
  const token = await login("curator"),
    runId = mode + "-" + Date.now(),
    samples = [],
    events = [];
  const seed = 241934;
  const headers = {
    Authorization: "Bearer " + token,
    "Content-Type": "application/json",
  };
  async function perform(i) {
    const write = i >= 0 && i % 10 === 0,
      id = write ? runId + "-" + i : "warm-" + ((Math.abs(i) * 17 + seed) % 10);
    const key = write ? "decision-" + i : undefined;
    const started = Date.now(),
      t = performance.now();
    try {
      const r = await fetch(base + "/api/folio/" + id, {
        headers,
        method: write ? "POST" : "GET",
        body: write
          ? JSON.stringify({ key, action: "open", version: 0 })
          : undefined,
        signal: AbortSignal.timeout(8000),
      });
      const data = await r.json();
      return {
        i,
        started,
        ms: performance.now() - t,
        id,
        key,
        node: r.headers.get("x-node"),
        request: r.headers.get("x-request-id"),
        status: r.status,
        ok: r.ok && data.version === (write ? 1 : 0),
      };
    } catch (e) {
      return {
        i,
        started,
        ms: performance.now() - t,
        id,
        key,
        status: e.name,
        ok: false,
      };
    }
  }
  for (let i = -100; i < 0; i++)
    if (!(await perform(i)).ok) throw Error("Warm-up failed");
  const t = performance.now();
  let cursor = 0;
  async function clients(end) {
    await Promise.all(
      Array.from({ length: 20 }, async () => {
        while (cursor < end) samples.push(await perform(cursor++));
      }),
    );
  }
  async function switchNode(up) {
    const start = Date.now();
    await change(up);
    events.push({ after: cursor, up, start, complete: Date.now() });
  }
  if (change) {
    await clients(200);
    await switchNode(false);
    try {
      await clients(700);
    } finally {
      await switchNode(true);
    }
  }
  await clients(1000);
  const seconds = (performance.now() - t) / 1000;
  const writes = samples.filter((x) => x.key);
  for (const x of writes) {
    const rows = await request("api/folio/" + x.id + "/events", token);
    x.matches = rows.filter(
      (r) => r.key === x.key && r.actor === "curator",
    ).length;
    if (!x.matches && !x.ok) {
      const retry = await perform(x.i);
      x.retry = retry.status;
      x.matches = (
        await request("api/folio/" + x.id + "/events", token)
      ).filter((r) => r.key === x.key).length;
    }
  }
  function stats(a) {
    const times = a
      .filter((x) => x.ok)
      .map((x) => x.ms)
      .sort((a, b) => a - b);
    return {
      n: times.length,
      p50: times[Math.ceil(times.length * 0.5) - 1],
      p95: times[Math.ceil(times.length * 0.95) - 1],
    };
  }
  const failures = samples.filter((x) => !x.ok);
  const summary = {
    runId,
    seed,
    cpu: os.cpus()[0].model,
    cores: os.availableParallelism(),
    ramBytes: os.totalmem(),
    platform: os.platform(),
    node: process.version,
    clients: 20,
    warm: 100,
    total: samples.length,
    seconds,
    throughput: 1000 / seconds,
    reads: stats(samples.filter((x) => !x.key)),
    writes: stats(writes),
    all: stats(samples),
    errors: failures.length,
    timeouts: failures.filter((x) => x.status === "TimeoutError").length,
    deliberateConflicts: 0,
    reconciled: writes.filter((x) => x.matches === 1).length,
    instances: Object.fromEntries(
      [...new Set(samples.map((x) => x.node))].map((n) => [
        n,
        samples.filter((x) => x.node === n).length,
      ]),
    ),
    events,
  };
  fs.mkdirSync("evidence", { recursive: true });
  fs.writeFileSync(
    "evidence/" + mode + "-load.json",
    JSON.stringify({ summary, samples }, null, 2),
  );
  console.log(summary);
  if (
    summary.reconciled !== 100 ||
    (!change && (failures.length >= 10 || summary.reads.p95 >= 500))
  )
    process.exitCode = 1;
}
module.exports = { run };
if (require.main === module) {
  const docker = process.argv.includes("--interrupt");
  run(
    docker ? "interrupted" : "healthy",
    docker
      ? async (up) => {
          execFileSync("docker", ["compose", up ? "start" : "stop", "west"]);
          if (!up) await new Promise((r) => setTimeout(r, 25000));
          else {
            execFileSync("docker", [
              "compose",
              "up",
              "-d",
              "--no-build",
              "--wait",
              "west",
            ]);
            execFileSync("docker", [
              "compose",
              "exec",
              "-T",
              "edge",
              "nginx",
              "-s",
              "reload",
            ]);
          }
        }
      : null,
  );
}
