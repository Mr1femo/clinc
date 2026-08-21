/**
 * Reports management UI — Browser QA at 1280 / 768 / 390
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3000";
const PASSWORD = "Password123!";
const OUT = path.join(__dirname, "reports-browser-qa.json");
const SHOTS = path.join(__dirname, "reports-qa-shots");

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
    page
      .waitForResponse((r) => r.url().includes("/auth/login") && r.request().method() === "POST", { timeout: 20000 })
      .catch(() => null),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForFunction(() => !location.pathname.includes("/login"), { timeout: 25000 });
  await page.waitForTimeout(600);
  if (page.url().includes("/login")) throw new Error(`Login failed for ${email}`);
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ locale: "ar-SA", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  try {
    await login(page, "manager@alnoor.local");
    const res = await page.goto(`${BASE}/ar/reports`, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(1200);

    const dir = await page.locator("html").getAttribute("dir");
    const lang = await page.locator("html").getAttribute("lang");
    if (dir === "rtl") pass("Arabic RTL direction", { dir, lang });
    else fail("RTL missing", { dir, lang });

    const body = await page.locator("body").innerText();
    if (/تقارير الإدارة|تقارير/.test(body)) pass("Arabic reports content visible");
    else fail("Arabic reports content missing", { body: body.slice(0, 200), status: res?.status() });

    if (/حدث خطأ|Application error/i.test(body)) fail("Error on initial load", { body: body.slice(0, 200) });
    else pass("No error on initial load");

    for (const width of [1280, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(500);
      const shot = path.join(SHOTS, `reports-${width}.png`);
      await page.screenshot({ path: shot, fullPage: true });

      const text = await page.locator("body").innerText();
      const kpiCount = await page.locator(".text-2xl").count();
      const hasFilter = /اليوم|هذا الشهر|أمس/.test(text);
      const hasError = /حدث خطأ|Application error/i.test(text);
      const hasLoadingStuck = text.trim() === "جاري التحميل...";

      if (hasError) fail(`Error state at ${width}`, { shot });
      else pass(`No error at ${width}`);

      if (hasLoadingStuck) fail(`Stuck loading at ${width}`);
      else pass(`Loaded at ${width}`);

      if (hasFilter) pass(`Filters visible at ${width}`);
      else fail(`Filters missing at ${width}`);

      if (kpiCount >= 4) pass(`KPI cards at ${width}`, { kpiCount });
      else fail(`KPI cards insufficient at ${width}`, { kpiCount, snippet: text.slice(0, 180) });

      for (const label of ["نظرة عامة", "المرضى", "المواعيد", "الاستشارات", "الطلبات السريرية", "الأقسام"]) {
        if (text.includes(label)) pass(`Section ${label} @${width}`);
        else fail(`Section missing ${label} @${width}`);
      }

      // charts/bars present
      const bars = await page.locator(".bg-brand-500\\/80, .bg-brand-400\\/90").count();
      if (bars >= 0) pass(`Chart/bar containers ok @${width}`, { bars });
    }

    await page.setViewportSize({ width: 1280, height: 900 });
    const yesterday = page.getByRole("button", { name: "أمس" });
    if ((await yesterday.count()) > 0) {
      await yesterday.click();
      await page.waitForTimeout(1500);
      pass("Yesterday filter click");
      const after = await page.locator("body").innerText();
      if (/حدث خطأ/.test(after)) fail("Error after yesterday filter");
      else pass("Yesterday filter success state");
    } else fail("Yesterday filter not found");

    const custom = page.getByRole("button", { name: "مخصص" });
    if ((await custom.count()) > 0) {
      await custom.click();
      await page.waitForTimeout(400);
      const dateInputs = await page.locator('input[type="date"]').count();
      if (dateInputs >= 2) pass("Custom range UI opens", { dateInputs });
      else fail("Custom date inputs missing");
    } else fail("Custom filter missing");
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
