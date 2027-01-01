// Capture only the local dashboard. Authentication stays in this temporary browser context.
const { chromium } = require("playwright-core"),
  fs = require("node:fs");
async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1800 },
    });
    const base = "http://127.0.0.1:3100";
    const login = await page.request.post(base + "/login", {
      data: { user: "admin", password: process.env.GRAFANA_PASSWORD },
    });
    if (!login.ok()) throw Error("Dashboard login failed");
    await page.goto(
      base + "/d/palimpsest/palimpsest?orgId=1&from=now-5m&to=now&kiosk",
    );
    await page.getByText("API reachability", { exact: true }).first().waitFor();
    await page.waitForTimeout(4000);
    await page.screenshot({ path: "evidence/grafana.png", fullPage: true });
    const alerts = JSON.parse(fs.readFileSync("evidence/alerts.json"));
    if (
      !alerts.data.alerts.some(
        (x) => x.labels.alertname === "ReplicaLost" && x.state === "firing",
      )
    )
      throw Error("No firing redundancy alert captured");
    console.log("Dashboard captured and ReplicaLost verified");
  } finally {
    await browser.close();
  }
}
main();
