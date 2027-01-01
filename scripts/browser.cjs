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
      p.setDefaultTimeout(9000);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(base + "/#/" + route + "?folio=" + id);
      await p.locator("select").selectOption(role);
      await p
        .locator("input[type=password]")
        .fill(process.env[role.toUpperCase() + "_PASSWORD"] || role + "-local");
      await p.getByText("Sign in", { exact: true }).click();
      await p
        .getByText(new RegExp(id + " /"))
        .first()
        .waitFor();
      return p;
    }
    const click = (p, t) =>
      p.getByRole("button", { name: t, exact: true }).click();
    const curator = await desk("curator", 1366);
    await click(curator, "Open collection");
    await curator.getByText(/Recommended · T6/).waitFor();
    await click(curator, "Use T4");
    await curator.getByText("Pending · T4").waitFor();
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
    await examiner.getByText("Transcript revision").waitFor();
    await curator.getByText(/v3 ·/).waitFor();
    await click(curator, "Submit for review");
    await curator.getByText(/Review \/ v4/).waitFor();
    console.log("PASS mobile examiner and cross-session polling");
    const historian = await desk("historian", 1366);
    await click(historian, "Publish finding");
    await historian.getByText(/Published \/ v5/).waitFor();
    await historian.getByText("Ledger", { exact: true }).click();
    await click(historian, "v1");
    await historian.getByText("Ledger · version 1").waitFor();
    await historian.getByRole("link", { name: "Reconstructions" }).click();
    await click(historian, "Pin reading");
    await click(historian, "Opposing reading");
    await historian.locator("mark").first().waitFor();
    await historian.screenshot({
      path: "evidence/reading.png",
      fullPage: true,
    });
    await click(historian, "Check order");
    await historian.getByText("Admitted", { exact: true }).waitFor();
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
