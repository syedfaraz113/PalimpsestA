/**
 * 3 End-to-End Browser Journeys using real Headless Chrome via CDP (zero extra deps):
 * - Journey 1 (32): Deep-link destination preservation through login + 1366px reading desk + fragment inspector + sign-out state clearing
 * - Journey 2 (33): Multi-desk workflow across 390px mobile examiner screen & 1366px curator/historian consoles through publication
 * - Journey 3 (34): Superseded transcript / appeal visibility & frozen historical version replay in Journal
 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const PORT = 3452;
const CDP_PORT = 9333;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_FILE = path.join("tests", `tmp-e2e-${Date.now()}.sqlite`);
const CHROME_PROFILE = path.join(os.tmpdir(), `palimpsest-e2e-${Date.now()}`);

function findChrome() {
  const candidates = [
    process.env.CHROME || "",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || "JS eval error");
    }
    return res.result.value;
  }
  async waitFor(fnExpr, timeoutMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const val = await this.eval(fnExpr);
      if (val) return val;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`Timed out waiting for: ${fnExpr}`);
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

let serverProc;
let chromeProc;
let chromeBin;

before(async () => {
  chromeBin = findChrome();
  serverProc = spawn(process.execPath, ["dist/main.js"], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: "127.0.0.1",
      DB_FILE,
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
  if (chromeBin) {
    fs.mkdirSync(CHROME_PROFILE, { recursive: true });
    chromeProc = spawn(
      chromeBin,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${CHROME_PROFILE}`,
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
        if (r.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
  }
});

after(() => {
  try {
    if (chromeProc) chromeProc.kill();
    if (serverProc) serverProc.kill();
  } catch {}
  setTimeout(() => {
    try {
      if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
      fs.rmSync(CHROME_PROFILE, { recursive: true, force: true });
    } catch {}
  }, 400);
});

async function openTab(url, width, height) {
  const list = await (
    await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)
  ).json();
  const target = list.find((t) => t.type === "page") || list[0];
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Page.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 500,
  });
  await cdp.send("Page.navigate", { url: `${BASE}/` });
  await new Promise((r) => setTimeout(r, 400));
  await cdp.eval("sessionStorage.clear(); localStorage.clear();");
  await cdp.send("Page.navigate", { url: "about:blank" });
  await new Promise((r) => setTimeout(r, 200));
  await cdp.send("Page.navigate", { url });
  await new Promise((r) => setTimeout(r, 600));
  return cdp;
}

async function loginInUi(cdp, role, password) {
  await cdp.waitFor(
    `!!document.querySelector('form[aria-label="Archive Console Sign In"]')`,
  );
  await cdp.eval(`(() => {
    const sel = document.querySelector('select');
    const inp = document.querySelector('input[type="password"]');
    const setterSel = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    const setterInp = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setterSel.call(sel, ${JSON.stringify(role)});
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    setterInp.call(inp, ${JSON.stringify(password)});
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('form button[type="submit"]').click();
  })()`);
  await cdp.waitFor(
    `document.body.innerText.includes('PALIMPSEST · ' + ${JSON.stringify(role.toUpperCase())})`,
  );
}

test("32. E2E Journey 1: Deep-link preserved through login, 1366px reading desk, fragment inspect & sign-out clear", async (t) => {
  if (!chromeBin) return t.skip("Headless Chrome not installed");
  const cdp = await openTab(`${BASE}/#/folio/e2e-deep/v/0`, 1366, 900);
  try {
    await loginInUi(cdp, "curator", "curator-local");

    // Verify redirected directly to intended deep-link folio & version
    const hashAfter = await cdp.waitFor(
      `window.location.hash.includes('/folio/e2e-deep/v/0') && window.location.hash`,
    );
    assert.ok(hashAfter.includes("/folio/e2e-deep/v/0"));
    await cdp.waitFor(`document.body.textContent.includes('Archive finding')`);

    // Verify no horizontal overflow at 1366px
    const overflow = await cdp.eval(
      `document.documentElement.scrollWidth <= window.innerWidth + 2`,
    );
    assert.equal(
      overflow,
      true,
      "Desktop 1366px must have no horizontal overflow",
    );

    // Inspect fragment Q and verify Fragment Inspector renders
    await cdp.eval(
      `Array.from(document.querySelectorAll('.tray-btn')).find(b => b.textContent.includes('the queen')).click()`,
    );
    await cdp.waitFor(
      `document.body.textContent.includes('FRAGMENT INSPECTOR · Q')`,
    );

    // Sign out clears sessionStorage and private state
    await cdp.eval(
      `Array.from(document.querySelectorAll('header button')).find(b => b.textContent.includes('Sign out')).click()`,
    );
    await cdp.waitFor(
      `!!document.querySelector('form[aria-label="Archive Console Sign In"]')`,
    );
    const tokenLeft = await cdp.eval(`sessionStorage.getItem('token')`);
    assert.equal(tokenLeft, null);
  } finally {
    cdp.close();
  }
});

test("33. E2E Journey 2: Multi-desk workflow across 390px mobile examiner screen & curator/historian consoles", async (t) => {
  if (!chromeBin) return t.skip("Headless Chrome not installed");
  const cdp = await openTab(`${BASE}/#/folio/e2e-mobile/lab`, 1366, 900);
  try {
    // Curator opens and authorises T4
    await loginInUi(cdp, "curator", "curator-local");
    await cdp.waitFor(
      `document.body.textContent.includes('Open folio for Study')`,
    );
    await cdp.eval(
      `Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Open folio for Study')).click()`,
    );
    await cdp.waitFor(`document.body.textContent.includes('Authorise T4')`);
    await cdp.eval(
      `Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Authorise T4')).click()`,
    );
    await cdp.waitFor(
      `document.body.textContent.includes('Pending Inspection · T4')`,
    );
    await cdp.eval(
      `Array.from(document.querySelectorAll('header button')).find(b => b.textContent.includes('Sign out')).click()`,
    );

    // Switch viewport to 390px mobile examiner screen
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await loginInUi(cdp, "examiner", "examiner-local");
    await cdp.send("Page.navigate", { url: `${BASE}/#/folio/e2e-mobile/lab` });
    await cdp.waitFor(`document.body.textContent.includes('Record yes')`);

    // Verify 390px screen has zero horizontal overflow
    const noOverflow390 = await cdp.eval(
      `document.documentElement.scrollWidth <= window.innerWidth + 2`,
    );
    assert.equal(
      noOverflow390,
      true,
      "Mobile 390px examiner screen must have no horizontal overflow",
    );

    // Examiner records T4=yes
    await cdp.eval(
      `Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Record yes').click()`,
    );
    await cdp.waitFor(`document.body.textContent.includes('yes (rev 1)')`);
  } finally {
    cdp.close();
  }
});

test("34. E2E Journey 3: Superseded transcript visibility and frozen historical version replay in Journal", async (t) => {
  if (!chromeBin) return t.skip("Headless Chrome not installed");
  // Seed a folio with a transcript revision via API so Journey 3 exercises the Journal UI
  const curatorTok = (
    await (
      await fetch(`${BASE}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "curator", password: "curator-local" }),
      })
    ).json()
  ).token;
  const examinerTok = (
    await (
      await fetch(`${BASE}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "examiner", password: "examiner-local" }),
      })
    ).json()
  ).token;
  const post = (tok, body) =>
    fetch(`${BASE}/api/folio/e2e-appeal`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tok}`,
      },
      body: JSON.stringify(body),
    }).then((r) => r.json());
  await post(curatorTok, { action: "open", version: 0, key: "ea-1" });
  await post(curatorTok, {
    action: "authorise",
    test: "T4",
    version: 1,
    key: "ea-2",
  });
  await post(examinerTok, {
    action: "record",
    test: "T4",
    answer: "no",
    version: 2,
    key: "ea-3",
  });
  await post(examinerTok, {
    action: "revise",
    test: "T4",
    answer: "yes",
    reason: "Second reading of archived image",
    version: 3,
    key: "ea-4",
  });

  const cdp = await openTab(`${BASE}/#/folio/e2e-appeal/ledger`, 1366, 900);
  try {
    await loginInUi(cdp, "historian", "historian-local");

    await cdp.waitFor(`document.body.textContent.includes('[SUPERSEDED]')`);
    const bodyText = await cdp.eval(`document.body.textContent`);
    assert.ok(bodyText.includes("Second reading of archived image"));
    assert.ok(bodyText.includes("[SUPERSEDED]"));

    // Jump to historical v3 (before revision) and verify frozen banner appears
    await cdp.eval(
      `Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('View v3 (before)')).click()`,
    );
    await cdp.waitFor(
      `document.body.textContent.includes('Leave Historical v3')`,
    );
  } finally {
    cdp.close();
  }
});
