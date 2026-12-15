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
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    const kind = response.request().resourceType();
    if (!["script", "stylesheet", "font"].includes(kind)) return;
    if (
      (!response.ok() && response.status() !== 304) ||
      !response.url().startsWith(root.href + "assets/")
    )
      errors.push(response.url());
    resources.add(kind);
  });
  // A new Pages deployment may briefly serve the previous index.
  const entry = process.env.EXPECTED_ENTRY;
  const script = entry
    ? `script[src="/BUNYAN/assets/${entry}"]`
    : "script[type=module]";
  for (let i = 0; i < 20; i++) {
    const url = new URL(root);
    url.searchParams.set("check", String(Date.now()));
    await page.goto(url.href);
    if (await page.locator(script).count()) break;
    await delay(3000);
  }
  assert.equal(
    await page.locator(script).count(),
    1,
    "Expected production entry is missing",
  );
  await page.locator("#root .welcome").waitFor({ timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
  assert.equal(
    await page
      .locator(".workspace")
      .evaluate((e) => getComputedStyle(e).display),
    "flex",
  );
  for (const kind of ["script", "stylesheet", "font"])
    assert(resources.has(kind), kind);
  console.log("Dashboard, JavaScript, CSS and fonts loaded", root.href);
  await page.locator('.quick a[href="#/boq"]').click();
  await page.locator(".pending").waitFor();
  await page.reload();
  await page.locator(".pending a").click();
  await page.locator(".welcome").waitFor();
  await page.locator('aside a[href="#/library"]').click();
  const categories = page.locator(".libGrid button");
  await categories.first().waitFor();
  assert.equal(await categories.count(), 23);
  assert.match(
    await categories.last().innerText(),
    /البنود المالية والتعاقدية/,
  );
  assert.equal(await page.locator(".pending").count(), 0);
  await page.reload();
  await page.locator('[data-code="04"]').click();
  await page.getByRole("button", { name: "إضافة تصنيف فرعي" }).click();
  const fill = (key, text) =>
    page.locator(`.libForm [name="${key}"]`).fill(text);
  const save = () => page.locator('.libForm button[type="submit"]').click();
  await fill("nameAr", "تصنيف اختبار");
  await fill("nameEn", "Test category");
  await save();
  await page.locator('[data-code="04.01"]').click();
  await page.getByRole("button", { name: "إضافة بند مخصص" }).click();
  await fill("nameAr", "بند اختبار");
  await fill("nameEn", "Test item");
  await fill("descriptionAr", "وصف اختبار");
  await fill("descriptionEn", "Test description");
  await page.selectOption('[name="unit"]', "boq.m3");
  await page.selectOption('[name="mode"]', "both");
  await page.selectOption('[name="reference"]', "iq-boq");
  await save();
  const item = page.locator(".libItem");
  await item.locator("summary").click();
  assert.match(await item.innerText(), /quantities:m3:1/);
  assert.match(await item.innerText(), /المرجع غير متوفر/);
  await item.getByRole("button").click();
  await fill("descriptionEn", "Updated description");
  await save();
  await item.locator("summary").click();
  await page.locator(".lang").click();
  assert.match(await item.innerText(), /Updated description/);
  await item.locator("select").selectOption("1");
  assert.match(await item.innerText(), /Test description/);
  await page.locator(".lang").click();
  console.log(
    "BOQ library: 23 divisions, nested category, custom item, reference, formula link and version history passed",
  );
  await page.goto(new URL("design-system/", root).href);
  await page.locator(".hero").waitFor();
  assert.deepEqual(errors, []);
  console.log("Navigation, reload and design guide passed");
} finally {
  await browser.close();
}
