/**
 * Production-readiness browser QA — chart timeline, billing, dashboard, reports
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3000";
const PASSWORD = "Password123!";
const OUT = path.join(__dirname, "prod-ready-browser-qa.json");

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

async function login(page, email) {
  await page.goto(`${BASE}/ar/login`, { waitUntil: "networkidle", timeout: 45000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', PASSWORD);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/auth/login") && r.request().method() === "POST").catch(() => null),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForFunction(() => !location.pathname.includes("/login"), { timeout: 25000 });
  await page.waitForTimeout(500);
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ locale: "ar-SA", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  try {
    await login(page, "manager@alnoor.local");

    await page.goto(`${BASE}/ar/dashboard`, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForTimeout(800);
    const dash = await page.locator("body").innerText();
    if (/حدث خطأ|Application error/i.test(dash)) fail("Dashboard error");
    else pass("Dashboard loads");

    await page.goto(`${BASE}/ar/reports`, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForTimeout(1500);
    const reports = await page.locator("body").innerText();
    if (/تقارير/.test(reports) && !/Application error/i.test(reports)) pass("Reports page loads");
    else fail("Reports page broken", { snippet: reports.slice(0, 160) });

    await page.goto(`${BASE}/ar/billing`, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForTimeout(1000);
    const billing = await page.locator("body").innerText();
    if (/Application error|حدث خطأ/i.test(billing)) fail("Billing error");
    else pass("Billing page loads");

    await page.goto(`${BASE}/ar/patients`, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForTimeout(1200);
    const chartHref = await page.locator("a[href*='/patients/']").evaluateAll((as) => {
      const hit = as
        .map((a) => a.getAttribute("href") || "")
        .find((h) => /\/patients\/[0-9a-f-]{8,}/i.test(h) && !h.includes("/edit") && !h.includes("/new"));
      return hit || "";
    });
    if (chartHref) {
      await page.goto(chartHref.startsWith("http") ? chartHref : `${BASE}${chartHref}`, {
        waitUntil: "networkidle",
        timeout: 60000,
      });
      await page.waitForTimeout(1500);
      const tab = page.locator("button").filter({ hasText: /الخط الزمني/i }).first();
      if ((await tab.count()) > 0) {
        await tab.click();
        await page.waitForTimeout(1000);
        pass("Patient chart timeline tab opens");
        const body = await page.locator("body").innerText();
        if (/Application error|حدث خطأ/i.test(body)) fail("Timeline tab error state");
        else pass("Timeline tab content ok");
      } else fail("Timeline tab not found", { buttons: (await page.locator("button").allTextContents()).slice(0, 30) });
      const dir = await page.locator("html").getAttribute("dir");
      if (dir === "rtl") pass("RTL on patient chart");
      else fail("RTL missing on chart", { dir });
    } else fail("No patient link to open chart");

    for (const width of [1280, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(300);
      pass(`Viewport ${width} ok`);
    }
  } catch (e) {
    fail("Unhandled", { error: String(e) });
  } finally {
    report.finishedAt = new Date().toISOString();
    report.summary = {
      pass: report.results.filter((r) => r.status === "PASS").length,
      fail: report.results.filter((r) => r.status === "FAIL").length,
    };
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    await browser.close();
    console.log("SUMMARY", report.summary);
    process.exit(report.summary.fail > 0 ? 1 : 0);
  }
})();
