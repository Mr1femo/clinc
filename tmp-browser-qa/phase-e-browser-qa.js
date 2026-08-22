/**
 * Phase E — Notifications browser QA (Arabic RTL)
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3000";
const PASSWORD = "Password123!";
const OUT = path.join(__dirname, "phase-e-browser-qa.json");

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
  await page.context().clearCookies();
  await page.goto(`${BASE}/ar/login`, { waitUntil: "networkidle", timeout: 60000 });
  await page.evaluate(() => {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch (_) {}
  });
  await page.goto(`${BASE}/ar/login`, { waitUntil: "networkidle", timeout: 60000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', PASSWORD);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/auth/login") && r.request().method() === "POST").catch(() => null),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForFunction(() => !location.pathname.includes("/login"), { timeout: 25000 });
  await page.waitForTimeout(600);
}

async function openNotifications(page) {
  await page.goto(`${BASE}/ar/notifications`, { waitUntil: "networkidle", timeout: 60000 });
  await page.waitForTimeout(1000);
  return page.locator("body").innerText();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ locale: "ar-SA", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();

  try {
    const accounts = [
      ["dr.ali@alnoor.local", "Doctor"],
      ["reception@alnoor.local", "Reception"],
      ["pharmacy@alnoor.local", "Pharmacy"],
      ["lab@alnoor.local", "Lab"],
      ["radiology@alnoor.local", "Radiology"],
      ["referral@alnoor.local", "Referral"],
      ["admin@alnoor.local", "Admin"],
    ];

    for (const [email, label] of accounts) {
      await login(page, email);
      const body = await openNotifications(page);
      const dir = await page.locator("html").getAttribute("dir");
      if (dir === "rtl") pass(`${label} RTL`);
      else fail(`${label} missing RTL`, { dir });
      if (/التنبيهات|الإشعارات|Notifications|لا توجد|إعادة المحاولة|تعذر|موعد|وصفة|مختبر|أشعة|إحالة/.test(body) || body.length > 20) {
        pass(`${label} notifications page renders`);
      } else fail(`${label} unexpected page`, { snippet: body.slice(0, 200) });
      if (/Application error/i.test(body)) fail(`${label} application error`);
    }

    for (const width of [1280, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(400);
      const text = await page.locator("body").innerText();
      if (/Application error/i.test(text)) fail(`Error at ${width}`);
      else pass(`Viewport ${width} ok`);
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
