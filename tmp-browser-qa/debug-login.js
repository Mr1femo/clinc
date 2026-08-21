const { chromium } = require("playwright");

(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const p = await b.newPage();
  p.on("console", (m) => console.log("CONSOLE", m.type(), m.text()));
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  const res = await p.goto("http://localhost:3000/ar/login", { waitUntil: "domcontentloaded", timeout: 60000 });
  console.log("status", res && res.status());
  await p.waitForTimeout(4000);
  console.log("url", p.url());
  console.log("title", await p.title());
  const html = await p.content();
  console.log("len", html.length);
  console.log("has type=email", /type=["']email["']/.test(html));
  console.log("body", (await p.locator("body").innerText().catch(() => "NOBODY")).slice(0, 800));
  console.log("inputs", await p.locator("input").count());
  await p.screenshot({ path: "tmp-browser-qa/login-debug.png", fullPage: true });
  await b.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
