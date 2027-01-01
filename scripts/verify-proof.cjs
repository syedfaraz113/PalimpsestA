/**
 * Independent standalone proof checker.
 * ZERO imports from dist/evidence.js or dist/folio.js.
 * Independently re-enumerates all physically valid arrangements from the opening
 * collection JSON, applies legacy box allowance + active nonblank readings, and
 * verifies whether the claimed Affirmed/Denied proof holds.
 */
const fs = require("node:fs");

function independentJoin(l, r) {
  if (l === "^" || l === "$" || r === "^" || r === "$") return false;
  return l === "?" || r === "?" || l === r;
}

function independentHolds(rows, rule) {
  const rowOf = (id) => rows.findIndex((r) => r.some((x) => x.id === id));
  const aRow = rowOf(rule.a);
  const bRow = rowOf(rule.b);
  if (aRow === -1) return false;
  if (rule.kind === "upper") return aRow === 0;
  if (rule.kind === "same") return bRow !== -1 && aRow === bRow;
  if (rule.kind === "turned")
    return rows[aRow].some((x) => x.id === rule.a && x.reverse);
  if (rule.kind === "before") {
    if (aRow !== bRow || bRow === -1) return false;
    return (
      rows[aRow].findIndex((x) => x.id === rule.a) <
      rows[bRow].findIndex((x) => x.id === rule.b)
    );
  }
  return false;
}

function verifyProof(collection, readings, claimedVerdict, supportingKey) {
  const size = collection.length;
  const used = new Set();
  const rows = [[], []];
  let totalPhysical = 0;
  let legacyAdmissible = 0;
  let survivingDenials = 0;
  let survivingAffirmations = 0;
  let supportingVerified = false;

  const nonblank = readings.filter((r) => r.answer !== "blank");
  const testMap = new Map(collection.tests.map((t) => [t.id, t]));

  function dfs(n) {
    if (n === 2 * size) {
      totalPhysical++;
      const disputed = new Set();
      for (const c of collection.cards) {
        if (independentHolds(rows, c) !== c.yes) disputed.add(c.box);
      }
      if (disputed.size > collection.allowance) return;
      legacyAdmissible++;
      for (const r of nonblank) {
        const probe = testMap.get(r.test);
        const actual = independentHolds(rows, probe) ? "yes" : "no";
        if (actual !== r.answer) return;
      }
      const isDenial = independentHolds(rows, { kind: "same", a: "Q", b: "N" });
      if (isDenial) survivingDenials++;
      else survivingAffirmations++;
      const key = rows
        .map((row) => row.map((t) => t.id + (t.reverse ? "-" : "+")).join("."))
        .join("/");
      if (supportingKey && key === supportingKey) supportingVerified = true;
      return;
    }
    const col = n % size;
    const r = Math.floor(n / size);
    const line = rows[r];
    for (const f of collection.fragments) {
      if (used.has(f.id) || !f.slots.includes(col)) continue;
      if (col === 0 && f.id !== (r === 0 ? "A" : "B")) continue;
      const flips = f.turn ? [false, true] : [false];
      for (const reverse of flips) {
        const left = f.marks[reverse ? 1 : 0];
        const right = f.marks[reverse ? 0 : 1];
        if (col === 0 && left !== "^") continue;
        if (col === size - 1 && right !== "$") continue;
        if (col > 0 && !independentJoin(line[col - 1].right, left)) continue;
        line.push({ ...f, reverse, left, right });
        used.add(f.id);
        dfs(n + 1);
        used.delete(f.id);
        line.pop();
      }
    }
  }

  dfs(0);
  const actualVerdict =
    survivingDenials + survivingAffirmations === 0
      ? "Conflict"
      : survivingDenials === 0
        ? "Affirmed"
        : survivingAffirmations === 0
          ? "Denied"
          : "Disputed";

  const ok =
    actualVerdict === claimedVerdict &&
    (!supportingKey || supportingVerified) &&
    (claimedVerdict === "Affirmed"
      ? survivingDenials === 0 && survivingAffirmations > 0
      : claimedVerdict === "Denied"
        ? survivingAffirmations === 0 && survivingDenials > 0
        : true);

  return {
    verified: ok,
    claimedVerdict,
    independentlyComputedVerdict: actualVerdict,
    totalPhysicalChecked: totalPhysical,
    legacyAdmissible,
    survivingDenials,
    survivingAffirmations,
    supportingKeyVerified: supportingKey ? supportingVerified : null,
  };
}

if (require.main === module) {
  const pkgPath = process.argv[2];
  if (!pkgPath) {
    console.error(
      "Usage: node scripts/verify-proof.cjs <evidence-package.json>",
    );
    process.exit(1);
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const col = pkg.openingCollection;
  const readings = pkg.state.readings;
  const verdict = pkg.state.finding.verdict;
  const supportKey = pkg.state.finding.proof?.supportingArrangement || null;
  const result = verifyProof(col, readings, verdict, supportKey);
  console.log(JSON.stringify(result, null, 2));
  if (!result.verified) process.exitCode = 1;
}

module.exports = { verifyProof };
