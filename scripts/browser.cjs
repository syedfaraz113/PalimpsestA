const { chromium } = require("playwright-core"),
  a = require("node:assert/strict"),
  fs = require("fs");
const base = process.env.BASE_URL || "http://127.0.0.1:3000",
  id = "desk-" + Date.now();
async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    fs.mkdirSync("evidence", { recursive: true });
    const errors = [];
    async function desk(role, width, route = "lab") {
      const p = await browser.newPage({
        viewport: { width, height: width === 390 ? 844 : 850 },
      });
      p.setDefaultTimeout(15000);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(base + "/#/folio/" + id + "/" + route);
      await p.locator("select").selectOption(role);
      await p
        .locator("input[type=password]")
        .fill(process.env[role.toUpperCase() + "_PASSWORD"] || role + "-local");
      await p.getByText("Sign in", { exact: true }).click();
      await p.locator(".meta-strip").filter({ hasText: id }).first().waitFor();
      return p;
    }
    const click = (p, t) =>
      p.getByRole("button", { name: t, exact: true }).click();
    const curator = await desk("curator", 1366);
    await click(curator, "Open folio for Study");
    await curator.getByRole("heading", { name: /T6 \(cost 1/ }).waitFor();
    await click(curator, "Authorise T4");
    await curator.getByText("Pending Inspection · T4").waitFor();
    console.log("PASS curator opens and authorises", id);
    const examiner = await desk("examiner", 390);
    a.ok(
      await examiner.evaluate(
        () => document.documentElement.scrollWidth <= 390,
      ),
    );
    await examiner.screenshot({
      path: "evidence/examiner.png",
      fullPage: true,
    });
    await click(examiner, "Record yes");
    await examiner.getByText("Transcript Revision (Appeal Rule)").waitFor();
    await curator.getByText(/Synced live folio .* at v3/).waitFor();
    await click(curator, "Submit for Review");
    await curator.locator(".meta-strip").filter({ hasText: "v4" }).waitFor();
    console.log("PASS mobile examiner and cross-session polling");
    const historian = await desk("historian", 1366);
    await click(historian, "Publish Finding");
    await historian.locator(".meta-strip").filter({ hasText: "v5" }).waitFor();
    await historian.getByRole("link", { name: "Journal & Replay" }).click();
    await click(historian, "v1");
    await historian.getByText("Leave Historical v1").waitFor();
    await historian.getByRole("link", { name: "Reading Table" }).click();
    await click(historian, "Pin for comparison");
    await click(historian, "Challenge with opposing reading");
    await historian.locator(".strip-diff").first().waitFor();
    await historian.screenshot({
      path: "evidence/reading.png",
      fullPage: true,
    });
    await click(historian, "Load top ranked");
    await click(historian, "Check arrangement");
    await historian.locator(".check-ok").waitFor();
    await click(historian, "Sign out");
    await historian.getByText("Sign in", { exact: true }).waitFor();
    a.deepEqual(errors, []);
    console.log(
      "PASS historian publishes, freezes v1, compares, checks and signs out",
    );
  } finally {
    await browser.close();
  }
}
run();
