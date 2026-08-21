const { chromium } = require("playwright");

(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await b.newContext({ locale: "ar-SA", viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  await p.goto("http://localhost:3000/ar/login", { waitUntil: "networkidle", timeout: 45000 });
  console.log("login url", p.url());
  console.log("dir", await p.locator("html").getAttribute("dir"));
  await p.fill('input[type="email"]', "manager@alnoor.local");
  await p.fill('input[type="password"]', "Password123!");
  await Promise.all([
    p.waitForResponse((r) => r.url().includes("/auth/login") && r.request().method() === "POST").catch(() => null),
    p.click('button[type="submit"]'),
  ]);
  await p.waitForFunction(() => !location.pathname.includes("/login"), { timeout: 25000 });
  console.log("after login", p.url());
  await p.goto("http://localhost:3000/ar/reports", { waitUntil: "domcontentloaded", timeout: 45000 });
  await p.waitForTimeout(1500);
  console.log("reports url", p.url());
  console.log("dir2", await p.locator("html").getAttribute("dir"));
  console.log("body", (await p.locator("body").innerText()).slice(0, 1200));
  await p.screenshot({ path: "tmp-browser-qa/reports-qa-shots/debug.png", fullPage: true });
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
