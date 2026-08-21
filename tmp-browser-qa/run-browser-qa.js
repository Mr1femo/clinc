/**
 * Final Browser QA — Arabic RTL (Playwright + system Chrome)
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3000";
const PASSWORD = "Password123!";
const OUT = path.join(__dirname, "browser-qa-report.json");
const SHOTS = path.join(__dirname, "browser-qa-shots");

const roles = {
  reception: {
    email: "reception@alnoor.local",
    expect: ["/appointments", "/patients", "/billing"],
    forbid: ["/laboratory", "/pharmacy", "/nursing", "/radiology", "/referrals"],
  },
  doctor: {
    email: "dr.ali@alnoor.local",
    expect: ["/appointments", "/patients", "/referrals"],
    forbid: ["/laboratory", "/pharmacy", "/nursing", "/radiology"],
  },
  lab: {
    email: "lab@alnoor.local",
    expect: ["/patients", "/laboratory"],
    forbid: ["/pharmacy", "/nursing", "/radiology", "/referrals", "/appointments"],
  },
  pharmacy: {
    email: "pharmacy@alnoor.local",
    expect: ["/patients", "/pharmacy"],
    forbid: ["/laboratory", "/nursing", "/radiology", "/referrals"],
  },
  nurse: {
    email: "nurse@alnoor.local",
    expect: ["/patients", "/nursing", "/appointments"],
    forbid: ["/laboratory", "/pharmacy", "/radiology", "/referrals"],
  },
  radiology: {
    email: "radiology@alnoor.local",
    expect: ["/patients", "/radiology"],
    forbid: ["/laboratory", "/pharmacy", "/nursing", "/referrals"],
  },
  referral: {
    email: "referral@alnoor.local",
    expect: ["/patients", "/referrals"],
    forbid: ["/laboratory", "/pharmacy", "/nursing", "/radiology"],
  },
  manager: {
    email: "manager@alnoor.local",
    expect: ["/appointments", "/patients"],
    forbid: ["/laboratory", "/pharmacy", "/nursing", "/radiology", "/referrals"],
  },
  admin: {
    email: "admin@alnoor.local",
    expect: ["/patients", "/radiology"],
    forbid: [],
  },
  super: {
    email: "superadmin@alnoor.local",
    expect: ["/laboratory", "/pharmacy", "/nursing", "/radiology", "/referrals"],
    forbid: [],
  },
};

const report = {
  startedAt: new Date().toISOString(),
  results: [],
  defects: [],
  pages: [],
  navigation: {},
  viewports: {},
  rtl: {},
};

function log(...a) {
  console.log(new Date().toISOString().slice(11, 19), ...a);
}
function pass(area, msg, extra) {
  report.results.push({ status: "PASS", area, msg, ...extra });
  log("PASS", area, msg);
}
function fail(area, msg, extra) {
  report.results.push({ status: "FAIL", area, msg, ...extra });
  report.defects.push({ area, msg, ...extra });
  log("FAIL", area, msg);
}
function note(area, msg, extra) {
  report.results.push({ status: "NOTE", area, msg, ...extra });
  log("NOTE", area, msg);
}

async function login(page, email) {
  log("login", email);
  await page.goto(`${BASE}/ar/login`, { waitUntil: "networkidle", timeout: 45000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', PASSWORD);
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/auth/login") && r.request().method() === "POST", { timeout: 20000 }).catch(() => null),
    page.click('button[type="submit"]'),
  ]);
  // Client-side navigation to dashboard
  await page.waitForFunction(() => !location.pathname.includes("/login"), { timeout: 25000 });
  await page.waitForTimeout(600);
  const url = page.url();
  if (url.includes("/login")) throw new Error(`Login failed for ${email}, still on login`);
  log("logged in", url);
}

async function navHrefs(page) {
  return page.locator("aside nav a").evaluateAll((as) => as.map((a) => a.getAttribute("href") || ""));
}

async function assertRtl(page, area) {
  const dir = await page.locator("html").getAttribute("dir");
  const lang = await page.locator("html").getAttribute("lang");
  report.rtl[area] = { dir, lang };
  if (dir === "rtl") pass(area, `RTL dir=${dir} lang=${lang}`);
  else fail(area, `Expected RTL, got dir=${dir} lang=${lang}`);
}

async function open(page, route, area) {
  const res = await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(700);
  const status = res?.status() ?? 0;
  const body = await page.locator("body").innerText().catch(() => "");
  const crashed = /Application error|Unhandled Runtime|Something went wrong/i.test(body);
  if (status >= 500 || crashed) {
    fail(area, `Broken page ${route} status=${status}`, { body: body.slice(0, 120) });
    await page.screenshot({ path: path.join(SHOTS, `${area.replace(/\W+/g, "_")}.png`), fullPage: true }).catch(() => {});
  } else {
    pass(area, `Loaded ${route}`, { status });
    report.pages.push(route);
  }
  return body;
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });

  for (const [role, cfg] of Object.entries(roles)) {
    const ctx = await browser.newContext({ locale: "ar-SA", viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    try {
      await login(page, cfg.email);
      await assertRtl(page, `${role}:login`);
      const hrefs = await navHrefs(page);
      report.navigation[role] = hrefs;
      for (const exp of cfg.expect) {
        if (hrefs.some((h) => h.includes(exp))) pass(`nav:${role}`, `has ${exp}`);
        else fail(`nav:${role}`, `missing ${exp}`, { hrefs });
      }
      for (const forb of cfg.forbid) {
        if (hrefs.some((h) => h.includes(forb))) fail(`nav:${role}`, `unauthorized ${forb}`, { hrefs });
        else pass(`nav:${role}`, `hidden ${forb}`);
      }

      if (role === "reception") {
        await open(page, "/ar/patients", "reception:patients");
        await open(page, "/ar/patients/new", "reception:patients-new");
        await open(page, "/ar/appointments", "reception:appointments");
        await assertRtl(page, "reception:appointments");
        const body = await open(page, "/ar/patients", "reception:patients2");
        const link = page.locator('a[href*="/ar/patients/"], a[href*="/patients/"]').filter({ hasNotText: /new|جديد/i }).first();
        if (await link.count()) {
          await link.click();
          await page.waitForTimeout(1200);
          report.pages.push(page.url().replace(BASE, ""));
          await assertRtl(page, "reception:patient-profile");
          const tabs = (await page.locator("button, [role=tab]").allTextContents()).join("|");
          if (/مختبر|وصفات|تمريض|أشعة|حساسية|تشخيص|إحالات|أدوية/i.test(tabs)) {
            fail("reception:privacy", `Clinical tabs visible: ${tabs}`);
          } else pass("reception:privacy", "No clinical tabs for reception");
        } else note("reception:privacy", "No patient link found");
      }

      if (role === "doctor") {
        await open(page, "/ar/patients", "doctor:patients");
        await open(page, "/ar/appointments", "doctor:appointments");
        await open(page, "/ar/referrals", "doctor:referrals");
        await assertRtl(page, "doctor:referrals");
        const link = page.locator('a[href*="/patients/"]').first();
        await page.goto(`${BASE}/ar/patients`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(900);
        const pl = page.locator('a[href*="/patients/"]').filter({ hasNotText: /new|جديد/i }).first();
        if (await pl.count()) {
          await pl.click();
          await page.waitForTimeout(1200);
          report.pages.push(page.url().replace(BASE, ""));
          const tabs = (await page.locator("button").allTextContents()).join("|");
          if (/إحالات|Referrals/i.test(tabs)) pass("doctor:profile", "Referrals tab present");
          else note("doctor:profile", `Tabs: ${tabs.slice(0, 200)}`);
          if (/مختبر|وصفات|تمريض|أشعة/i.test(tabs)) pass("doctor:profile", "Clinical tabs present");
        }
      }

      if (role === "lab") await open(page, "/ar/laboratory", "lab:queue");
      if (role === "pharmacy") await open(page, "/ar/pharmacy", "pharmacy:queue");
      if (role === "nurse") await open(page, "/ar/nursing", "nurse:queue");
      if (role === "radiology") {
        await open(page, "/ar/radiology", "radiology:queue");
        await assertRtl(page, "radiology:queue");
      }
      if (role === "referral") await open(page, "/ar/referrals", "referral:queue");
    } catch (e) {
      fail(`role:${role}`, String(e.message || e));
      await page.screenshot({ path: path.join(SHOTS, `err_${role}.png`), fullPage: true }).catch(() => {});
    } finally {
      await ctx.close();
    }
  }

  // Responsive
  for (const vp of [
    { name: "desktop", width: 1280, height: 800 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    const ctx = await browser.newContext({ locale: "ar-SA", viewport: { width: vp.width, height: vp.height } });
    const page = await ctx.newPage();
    try {
      await login(page, roles.doctor.email);
      for (const route of ["/ar/patients", "/ar/appointments", "/ar/referrals"]) {
        await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(600);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 4);
        const dir = await page.locator("html").getAttribute("dir");
        if (overflow) fail(`viewport:${vp.name}`, `overflow on ${route}`);
        else pass(`viewport:${vp.name}`, `ok ${route}`);
        if (dir !== "rtl") fail(`viewport:${vp.name}`, `not rtl on ${route}`);
      }
      await page.screenshot({ path: path.join(SHOTS, `${vp.name}.png`), fullPage: true });
      report.viewports[vp.name] = "PASS";
    } catch (e) {
      report.viewports[vp.name] = "FAIL";
      fail(`viewport:${vp.name}`, String(e.message || e));
    } finally {
      await ctx.close();
    }
  }

  // Empty/search state
  {
    const ctx = await browser.newContext({ locale: "ar-SA", viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      await login(page, roles.lab.email);
      const body = await open(page, "/ar/laboratory", "states:lab");
      if (body && body.length > 10) pass("states:lab", "Queue page rendered content");
      // bad login error state
      await page.evaluate(() => localStorage.clear());
      await page.goto(`${BASE}/ar/login`);
      await page.fill('input[type="email"]', "bad@alnoor.local");
      await page.fill('input[type="password"]', "wrong");
      await page.click('button[type="submit"]');
      await page.waitForTimeout(1500);
      const err = await page.locator("body").innerText();
      if (/خطأ|error|invalid|فشل|غير/i.test(err) || page.url().includes("/login")) pass("states:login-error", "Error/stay-on-login after bad credentials");
      else note("states:login-error", "Could not confirm error copy");
    } catch (e) {
      fail("states", String(e.message || e));
    } finally {
      await ctx.close();
    }
  }

  await browser.close();
  report.finishedAt = new Date().toISOString();
  report.summary = {
    pass: report.results.filter((r) => r.status === "PASS").length,
    fail: report.results.filter((r) => r.status === "FAIL").length,
    note: report.results.filter((r) => r.status === "NOTE").length,
  };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  log("SUMMARY", report.summary);
  log("DEFECTS", report.defects.length);
  for (const d of report.defects) log("-", d.area, d.msg);
  process.exit(report.defects.length ? 2 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
