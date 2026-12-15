import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { setTimeout as delay } from "node:timers/promises";

const root = new URL(process.argv[2]);
assert.equal(root.pathname, "/BUNYAN/");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage({ locale: "ar" });
  const resources = new Set();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    const kind = response.request().resourceType();
    if (!["script", "stylesheet", "font"].includes(kind)) return;
    if ((!response.ok() && response.status() !== 304) || !response.url().startsWith(root.href + "assets/"))
      errors.push(response.url());
    resources.add(kind);
  });
  // A new Pages deployment may briefly serve the previous index.
  const entry = process.env.EXPECTED_ENTRY;
  const script = entry ? `script[src="/BUNYAN/assets/${entry}"]` : "script[type=module]";
  for (let i = 0; i < 20; i++) {
    const url = new URL(root);
    url.searchParams.set("check", String(Date.now()));
    await page.goto(url.href);
    if (await page.locator(script).count()) break;
    await delay(3000);
  }
  assert.equal(await page.locator(script).count(), 1, "Expected production entry is missing");
  await page.locator("#root .welcome").waitFor({ timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
  assert.equal(await page.locator(".workspace").evaluate(e => getComputedStyle(e).display), "flex");
  for (const kind of ["script", "stylesheet", "font"]) assert(resources.has(kind), kind);
  console.log("Dashboard, JavaScript, CSS and fonts loaded", root.href);
  await page.locator('.quick a[href="#/boq"]').click();
  await page.locator(".pending").waitFor();
  await page.reload();
  await page.locator(".pending a").click();
  await page.locator(".welcome").waitFor();
  await page.goto(new URL("design-system/", root).href);
  await page.locator(".hero").waitFor();
  assert.deepEqual(errors, []);
  console.log("Navigation, reload and design guide passed");
} finally {
  await browser.close();
}
