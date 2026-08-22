/**
 * v1.2 final Arabic browser smoke (Playwright + system Chrome).
 * Checkpoint only — does not modify app code.
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3000";
const EMAIL = "reception@alnoor.local";
const PASSWORD = "Password123!";
const OUT = path.join(__dirname, "v1.2-browser-smoke.json");

const routes = [
  "/ar/dashboard",
  "/ar/patients",
  "/ar/appointments",
  "/ar/reports",
  "/ar/billing",
  "/ar/notifications",
  "/ar/laboratory",
  "/ar/pharmacy",
  "/ar/nursing",
  "/ar/radiology",
  "/ar/referrals",
];

const report = { startedAt: new Date().toISOString(), results: [], defects: [] };

function pass(msg, extra) {
  report.results.push({ status: "PASS", msg, ...extra });
  console.log("PASS", msg);
}
function fail(msg, extra) {
  report.results.push({ status: "FAIL", msg, ...extra });
  report.defects.push({ msg, ...extra });
  console.log("FAIL", msg, extra || "");
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

  try {
    const loginRes = await page.goto(`${BASE}/ar/login`, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!loginRes || loginRes.status() >= 400) throw new Error(`login status ${loginRes && loginRes.status()}`);
    await page.waitForSelector('input[type="email"]', { timeout: 20000 });
    const dir = await page.locator("html").getAttribute("dir");
    if (dir !== "rtl") fail("login_rtl", { dir });
    else pass("login_page_rtl", { dir });

    await page.fill('input[type="email"]', EMAIL);
    await page.fill('input[type="password"]', PASSWORD);
    await Promise.all([
      page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 30000 }),
      page.click('button[type="submit"]'),
    ]);
    pass("login_submit", { url: page.url() });

    for (const route of routes) {
      const res = await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.waitForTimeout(900);
      const status = res?.status() ?? 0;
      const text = await page.locator("body").innerText().catch(() => "");
      const htmlDir = await page.locator("html").getAttribute("dir");
      const hasError = /Something went wrong|Application error|Unhandled|TypeError/i.test(text);
      if (status >= 400 || hasError || !text.trim()) {
        fail(`page_${route}`, { status, hasError, empty: !text.trim(), dir: htmlDir });
      } else {
        pass(`page_${route}`, { status, dir: htmlDir });
      }
    }
  } catch (e) {
    fail("fatal", { err: String(e.message || e) });
  } finally {
    await browser.close();
  }

  report.finishedAt = new Date().toISOString();
  report.passed = report.results.filter((r) => r.status === "PASS").length;
  report.failed = report.results.filter((r) => r.status === "FAIL").length;
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, out: OUT }, null, 2));
  process.exit(report.failed ? 1 : 0);
})();
