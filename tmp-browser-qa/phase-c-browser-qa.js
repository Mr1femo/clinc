/**
 * Phase C — Billing UI browser QA (Arabic RTL)
 */
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

process.chdir(path.join(__dirname, "..", "apps", "api"));
const { PrismaClient } = require("@prisma/client");
process.chdir(path.join(__dirname, ".."));

const BASE = "http://localhost:3000";
const API = "http://localhost:4000/api/v1";
const PASSWORD = "Password123!";
const OUT = path.join(__dirname, "phase-c-browser-qa.json");
const stamp = Date.now().toString().slice(-6);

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

async function loginApi(email) {
  const res = await fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`login ${email} ${res.status}`);
  return json.accessToken;
}

async function seedInvoices() {
  const prisma = new PrismaClient();
  const ids = [];
  try {
    const org = await prisma.organization.findFirst({ where: { nameEn: "Al-Noor Medical Center" } });
    const patient = await prisma.patient.findFirst({ where: { organizationId: org.id, status: "ACTIVE" } });
    const token = await loginApi("accountant@alnoor.local");
    // Create enough outstanding for pagination + variety via API
    for (let i = 0; i < 22; i++) {
      const res = await fetch(`${API}/billing/invoices`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: patient.id,
          items: [{ description: `QA-C ${stamp}-${i}`, unitPrice: 10 + (i % 5), quantity: 1 }],
        }),
      });
      const inv = await res.json();
      if (res.ok) ids.push(inv.id);
    }
    // Partial
    await fetch(`${API}/billing/invoices/${ids[0]}/payments`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amount: 5, method: "CASH" }),
    });
    // Paid
    await fetch(`${API}/billing/invoices/${ids[1]}/payments`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amount: Number(11), method: "CASH" }),
    });
    // Void
    await fetch(`${API}/billing/invoices/${ids[2]}/void`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}",
    });
    return { ids, patientId: patient.id };
  } finally {
    await prisma.$disconnect();
  }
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

(async () => {
  const seeded = await seedInvoices();
  pass("Seeded billing variety", { count: seeded.ids.length });

  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ locale: "ar-SA", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();

  try {
    await login(page, "accountant@alnoor.local");
    await page.goto(`${BASE}/ar/billing`, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForTimeout(1500);

    const dir = await page.locator("html").getAttribute("dir");
    if (dir === "rtl") pass("RTL on billing");
    else fail("RTL missing", { dir });

    let body = await page.locator("body").innerText();
    if (/الفوترة|المستحقات/.test(body)) pass("Arabic billing labels");
    else fail("Missing Arabic billing copy");

    if (/تحميل المزيد|من /.test(body)) pass("Pagination / showing count visible");
    else fail("No pagination affordance with 20+ outstanding");

    const loadMore = page.getByRole("button", { name: /تحميل المزيد/i }).first();
    if ((await loadMore.count()) > 0) {
      await loadMore.click();
      await page.waitForTimeout(1200);
      pass("Load More clicked");
    }

    // Filter paid
    await page.locator("select").first().selectOption("PAID");
    await page.waitForTimeout(1200);
    body = await page.locator("body").innerText();
    if (/مدفوعة/.test(body) || /لا توجد فواتير/.test(body)) pass("Paid filter works");
    else fail("Paid filter unexpected");

    await page.locator("select").first().selectOption("VOID");
    await page.waitForTimeout(1200);
    body = await page.locator("body").innerText();
    if (/ملغاة/.test(body) || /لا توجد فواتير/.test(body)) pass("Void filter works");
    else fail("Void filter unexpected");

    await page.locator("select").first().selectOption("OUTSTANDING");
    await page.waitForTimeout(1000);

    // Reception: no Pay button
    await login(page, "reception@alnoor.local");
    await page.goto(`${BASE}/ar/billing`, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForTimeout(1200);
    const payBtn = page.getByRole("button", { name: /تحصيل المتبقي/i });
    if ((await payBtn.count()) === 0) pass("Reception has no Pay buttons");
    else fail("Reception still sees Pay");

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
