const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { verifyProof } = require("../scripts/verify-proof.cjs");

const PORT = 3451;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_FILE = path.join("tests", `tmp-api-${Date.now()}.sqlite`);
let proc;
let tokens = {};

async function req(urlPath, token, body) {
  const r = await fetch(`${BASE}/${urlPath}`, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: r.status, ok: r.ok, headers: r.headers, json };
}

before(async () => {
  proc = spawn(process.execPath, ["dist/main.js"], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: "127.0.0.1",
      DB_FILE,
      INSTANCE_ID: "api-test-node",
      RELEASE_ID: "test-rel-1",
      DATABASE_URL: "",
      REDIS_URL: "",
    },
    stdio: "ignore",
  });
  for (let i = 0; i < 40; i++) {
    try {
      const h = await fetch(`${BASE}/health`);
      if (h.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  for (const role of ["curator", "examiner", "historian"]) {
    const r = await req("login", "", { name: role, password: `${role}-local` });
    assert.equal(r.status, 201);
    tokens[role] = r.json.token;
  }
});

after(() => {
  if (proc) proc.kill();
  setTimeout(() => {
    try {
      if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
    } catch {}
  }, 300);
});

test("26. /health and /metrics expose release, instance header, and Prometheus counters", async () => {
  const h = await req("health");
  assert.equal(h.status, 200);
  assert.equal(h.json.ok, true);
  assert.equal(h.headers.get("x-node"), "api-test-node");
  assert.equal(h.headers.get("x-release"), "test-rel-1");
  assert.ok(h.headers.get("x-request-id"));

  const m = await req("metrics");
  assert.equal(m.status, 200);
  assert.ok(String(m.json).includes("palimpsest_http_seconds"));
  assert.ok(String(m.json).includes("palimpsest_decisions_total"));
});

test("27. authentication returns 401 for missing/invalid token and 403 for wrong role", async () => {
  const noAuth = await req("api/collection");
  assert.equal(noAuth.status, 401);
  const badLogin = await req("login", "", {
    name: "curator",
    password: "wrong-password",
  });
  assert.equal(badLogin.status, 401);
  const wrongRole = await req("api/folio/auth-check", tokens.examiner, {
    action: "open",
    version: 0,
    key: "wrong-role-k1",
  });
  assert.equal(wrongRole.status, 403);
});

test("28. malformed input and unknown fields return 400 and leave folio state unchanged", async () => {
  const extraField = await req("api/folio/malformed-test", tokens.curator, {
    action: "open",
    version: 0,
    key: "bad-k1",
    unknownField: "nope",
  });
  assert.equal(extraField.status, 400);
  const wrongPayload = await req("api/folio/malformed-test", tokens.curator, {
    action: "open",
    version: 0,
    key: "bad-k2",
    test: "T4",
  });
  assert.equal(wrongPayload.status, 400);
  const state = await req("api/folio/malformed-test", tokens.curator);
  assert.equal(state.json.version, 0);
  assert.equal(state.json.phase, "Sealed");
});

test("29. idempotent replay returns original snapshot; reused key with different meaning returns 409", async () => {
  const fId = "idem-test";
  const openCmd = { action: "open", version: 0, key: "idem-open-1" };
  const r1 = await req(`api/folio/${fId}`, tokens.curator, openCmd);
  assert.equal(r1.status, 201);
  assert.equal(r1.json.version, 1);

  // Advance folio to v2
  const r2 = await req(`api/folio/${fId}`, tokens.curator, {
    action: "authorise",
    test: "T4",
    version: 1,
    key: "idem-auth-2",
  });
  assert.equal(r2.status, 201);
  assert.equal(r2.json.version, 2);

  // Replay original v0 open command -> MUST return original v1 snapshot, NOT current v2!
  const replay = await req(`api/folio/${fId}`, tokens.curator, openCmd);
  assert.equal(replay.status, 201);
  assert.equal(replay.json.version, 1);
  assert.equal(replay.json.phase, "Study");

  // Reuse key with different action/evidence -> MUST return 409 Conflict!
  const conflict = await req(`api/folio/${fId}`, tokens.curator, {
    action: "authorise",
    test: "T5",
    version: 1,
    key: "idem-auth-2",
  });
  assert.equal(conflict.status, 409);
});

test("30. two concurrent competing commands on same version: exactly one advances, one gets 409", async () => {
  const fId = "race-test";
  await req(`api/folio/${fId}`, tokens.curator, {
    action: "open",
    version: 0,
    key: "race-open",
  });
  const [a, b] = await Promise.all([
    req(`api/folio/${fId}`, tokens.curator, {
      action: "authorise",
      test: "T4",
      version: 1,
      key: "race-a",
    }),
    req(`api/folio/${fId}`, tokens.curator, {
      action: "authorise",
      test: "T6",
      version: 1,
      key: "race-b",
    }),
  ]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [201, 409]);
  const live = await req(`api/folio/${fId}`, tokens.historian);
  assert.equal(live.json.version, 2);
});

test("31. full Flood hearing rehearsal, historical ?at=V isolation, portable evidence package, and independent proof", async () => {
  const fId = "hearing-api";
  const cmds = JSON.parse(fs.readFileSync("data/hearing.json", "utf8"));
  let v = 0;
  for (const cmd of cmds) {
    const role =
      cmd.action === "record" || cmd.action === "revise"
        ? "examiner"
        : cmd.action === "publish"
          ? "historian"
          : "curator";
    const r = await req(`api/folio/${fId}`, tokens[role], {
      ...cmd,
      version: v,
      key: `h-${v}`,
    });
    assert.equal(
      r.status,
      201,
      `Failed at step ${v}: ${JSON.stringify(r.json)}`,
    );
    v = r.json.version;
  }
  assert.equal(v, 7);

  // Historical version reads remain isolated and out-of-range returns 400
  const v0 = await req(`api/folio/${fId}?at=0`, tokens.historian);
  assert.equal(v0.json.version, 0);
  assert.equal(v0.json.finding.verdict, "Disputed");
  const v3 = await req(`api/folio/${fId}?at=3`, tokens.historian);
  assert.equal(v3.json.version, 3);
  assert.equal(v3.json.readings.length, 1);
  const badV = await req(`api/folio/${fId}?at=99`, tokens.historian);
  assert.equal(badV.status, 400);

  // Portable evidence package has no bearer token/secret and passes independent proof verification
  const pkg = await req(`api/folio/${fId}/evidence`, tokens.historian);
  assert.equal(pkg.status, 200);
  const rawStr = JSON.stringify(pkg.json);
  assert.ok(
    !rawStr.includes(tokens.historian),
    "Evidence package must not leak bearer token",
  );
  const proofRes = verifyProof(
    pkg.json.openingCollection,
    pkg.json.state.readings,
    pkg.json.state.finding.verdict,
    pkg.json.state.finding.proof.supportingArrangement,
  );
  assert.equal(proofRes.verified, true);
});
