const { login, request } = require("./rehearsal.cjs"),
  a = require("assert/strict");
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
async function run() {
  const id = "race-" + Date.now(),
    path = "api/folio/" + id,
    curator = await login("curator"),
    examiner = await login("examiner");
  async function send(body, token = curator, url = base) {
    const r = await fetch(url + "/" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    });
    return {
      status: r.status,
      data: await r.json(),
      node: r.headers.get("X-Node"),
      request: r.headers.get("X-Request-Id"),
    };
  }
  const first = { action: "open", version: 0, key: "alpha" },
    second = { ...first, key: "beta" };
  a.equal((await send(first, "")).status, 401);
  a.equal((await send(first, examiner)).status, 403);
  a.equal((await send({ ...first, test: "T4" })).status, 400);
  a.equal((await send({ ...first, foo: 1 })).status, 400);
  const [x, y] = await Promise.all([
    send(first),
    send(second, curator, process.env.OTHER_URL || base),
  ]);
  a.deepEqual([x.status, y.status].sort(), [201, 409]);
  console.log(
    "PASS access, DTO, concurrent open",
    x.status,
    x.node,
    y.status,
    y.node,
  );
  const winning = x.status === 201 ? first : second;
  const cmd = { action: "authorise", test: "T4", key: "pick", version: 1 };
  a.equal((await send(cmd)).status, 201);
  a.equal((await send({ ...cmd, test: "T6" })).status, 409);
  a.deepEqual((await send(winning)).data, (x.status === 201 ? x : y).data);
  a.equal((await request(path + "?at=0", curator)).phase, "Sealed");
  a.equal((await request(path + "?at=1", curator)).phase, "Study");
  a.equal((await request(path, curator)).phase, "Pending");
  await a.rejects(request(path + "?at=3", examiner));
  const rows = await request(path + "/events", curator);
  a.equal(rows.length, 2);
  a.equal(rows[0].request, (x.status === 201 ? x : y).request);
  console.log(
    "PASS immutable version reads, full identity, original reply and journal linkage",
    id,
    rows[0].request,
  );
  const { probability } = require("../dist/evidence");
  let n = 0;
  for (const { ink, fibres, gap } of require("../data/archive.json").filter(
    (r) => r.batch > 90,
  )) {
    const s = { ink, fibres, gap };
    a.equal((await request("api/predict", examiner, s)).p, probability(s));
    n++;
  }
  console.log("PASS API probability equality", n);
}
run();
