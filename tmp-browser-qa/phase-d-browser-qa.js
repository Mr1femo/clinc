/**
 * Phase D — Dashboard browser QA (Arabic RTL)
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3000";
const PASSWORD = "Password123!";
const OUT = path.join(__dirname, "phase-d-browser-qa.json");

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
  await page.waitForTimeout(700);
}

async function openDash(page) {
  await page.goto(`${BASE}/ar/dashboard`, { waitUntil: "networkidle", timeout: 60000 });
  await page.waitForTimeout(1200);
  return page.locator("body").innerText();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ locale: "ar-SA", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();

  try {
    const dir = await page.goto(`${BASE}/ar/login`).then(async () => page.locator("html").getAttribute("dir"));
    if (dir === "rtl") pass("Login RTL");
    else fail("RTL missing");

    // Reception
    await login(page, "reception@alnoor.local");
    let body = await openDash(page);
    if (/لوحة|المواعيد|اليوم|محجوز/.test(body) || /\d/.test(body)) pass("Reception dashboard");
    else fail("Reception dash empty/unexpected", { snippet: body.slice(0, 200) });
    if (/الأشعة|فتح الطابور/.test(body) && /قيد الانتظار/.test(body) && body.includes("فتح الطابور")) {
      // reception shouldn't look like radiology specialty home exclusively
    }
    if (!/فتح الطابور/.test(body)) pass("Reception is not specialty queue home");
    else fail("Reception unexpectedly shows specialty queue CTA");

    // Doctor
    await login(page, "dr.ali@alnoor.local");
    body = await openDash(page);
    if (/اليوم|بالانتظار|نتائج|طلبات/.test(body) || /dashboard/i.test(body)) pass("Doctor dashboard");
    else fail("Doctor dash unexpected", { snippet: body.slice(0, 200) });

    // Manager
    await login(page, "manager@alnoor.local");
    body = await openDash(page);
    if (/مرضى اليوم|الزيارات|الإيراد|المختبر/.test(body)) pass("Manager admin dashboard");
    else fail("Manager dash unexpected", { snippet: body.slice(0, 200) });

    // Center admin
    await login(page, "admin@alnoor.local");
    body = await openDash(page);
    if (/مرضى اليوم|الزيارات|الأطباء/.test(body)) pass("Center Admin dashboard");
    else fail("Admin dash unexpected", { snippet: body.slice(0, 200) });

    // Super admin
    await login(page, "superadmin@alnoor.local");
    body = await openDash(page);
    if (/مرضى اليوم|الزيارات|الإيراد/.test(body)) pass("Super Admin dashboard");
    else fail("Super admin dash unexpected", { snippet: body.slice(0, 200) });

    // Radiology — specialty home, not reception
    await login(page, "radiology@alnoor.local");
    body = await openDash(page);
    if (/الأشعة/.test(body) && /فتح الطابور/.test(body)) pass("Radiology specialty dashboard");
    else fail("Radiology not specialty home", { snippet: body.slice(0, 300) });
    if (/محجوز/.test(body) && !/الأشعة/.test(body)) fail("Radiology looks like reception");
    else pass("Radiology not routed to reception-only view");

    // Referral
    await login(page, "referral@alnoor.local");
    body = await openDash(page);
    if (/الإحالات/.test(body) && /فتح الطابور/.test(body)) pass("Referral specialty dashboard");
    else fail("Referral not specialty home", { snippet: body.slice(0, 300) });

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
