import { divisions } from "../packages/boq-library/src/categories.ts";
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
  await page.locator('.quick a[href="#/reports"]').click();
  await page.locator(".engineeringReport").waitFor();
  await page.reload();
  await page.locator(".engineeringReport a[href='#/']").click();
  await page.locator(".welcome").waitFor();
  await page.locator('aside a[href="#/library"]').click();
  const categories = page.locator(".libGrid button");
  await categories.first().waitFor();
  const roots = divisions.filter((c) => c.parentId === null);
  assert.equal(await categories.count(), roots.length);
  for (const [index, c] of roots.entries()) {
    assert.equal(await categories.nth(index).getAttribute("data-code"), c.code);
    assert.ok((await categories.nth(index).innerText()).includes(c.name.ar));
  }
  assert.equal(await page.locator(".pending").count(), 0);
  await page.reload();
  await page.locator('[data-code="02"]').click();
  await page.locator('.lib a[href="#/takeoff/compaction"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "حدل التربة والانتفاخ والانكماش" })
    .waitFor();
  await page
    .getByRole("button", { name: "مختبر بروكتور", exact: true })
    .click();
  await page
    .getByRole("button", { name: "إضافة نقطة مختبرية", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "الفحوصات الميدانية", exact: true })
    .click();
  await page
    .getByRole("button", { name: "إضافة فحص ميداني", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "الطبقات والحادلات", exact: true })
    .click();
  await page
    .getByRole("button", { name: "إضافة حادلة", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "المراجع والكيل", exact: true })
    .click();
  await page
    .getByRole("button", { name: "نقل المقبول إلى BOQ", exact: true })
    .waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();

  await page.locator('.lib a[href="#/takeoff/grading"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "تسوية الموقع والقطع والردم" })
    .waitFor();
  await page
    .getByRole("button", { name: "إضافة منطقة", exact: true })
    .waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();

  await page.locator('.lib a[href="#/takeoff/subbase"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "الردم بالسبيس والحصى" })
    .waitFor();
  await page
    .getByRole("button", { name: "إضافة منطقة", exact: true })
    .waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();

  await page.locator('.lib a[href="#/takeoff/imported"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "الردم بالتربة المستوردة" })
    .waitFor();
  await page
    .getByRole("button", { name: "إضافة منطقة", exact: true })
    .waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();

  await page.locator('.lib a[href="#/takeoff/underfloor"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "الردم تحت الأرضيات" })
    .waitFor();
  await page
    .getByRole("button", { name: "إضافة منطقة", exact: true })
    .waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();

  await page.locator('.lib a[href="#/takeoff/backfill"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "الردم حول الأسس" })
    .waitFor();
  await page
    .getByRole("button", { name: "إضافة منطقة", exact: true })
    .waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();

  await page.locator('.lib a[href="#/takeoff/rock"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "الحفريات الصخرية" })
    .waitFor();
  await page
    .getByRole("button", { name: "إضافة منطقة", exact: true })
    .waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();

  await page.locator('.lib a[href="#/takeoff/bulk"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "الحفريات العامة والكتلية" })
    .waitFor();
  await page
    .getByRole("button", { name: "إضافة منطقة", exact: true })
    .waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();
  await page.locator('.lib a[href="#/takeoff/trench"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "حفريات الخنادق والأنابيب" })
    .waitFor();
  await page
    .getByRole("button", { name: "إضافة أنبوب", exact: true })
    .waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();
  await page.locator('.lib a[href="#/takeoff/raft"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "حفريات الأسس الحصيرية" })
    .waitFor();
  await page
    .getByRole("button", { name: "إضافة بئر أو حفرة أو تغليظ" })
    .waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();
  await page.locator('.lib a[href="#/takeoff/strip"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "حفريات الأسس الشريطية" })
    .waitFor();
  await page.locator(".scBody textarea").first().waitFor();
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();
  await page.locator('.lib a[href="#/takeoff/footings"]').click();
  await page
    .locator(".scTitle h2")
    .filter({ hasText: "حفريات الأسس المنفصلة" })
    .waitFor();
  assert.equal(await page.locator(".scTabs button").count(), 4);
  console.log("Isolated footing page loaded");
  await page.locator('aside a[href="#/library"]').click();
  await page.locator('[data-code="02"]').click();
  await page.locator('.lib a[href="#/takeoff"]').click();
  const calc = page.locator(".scBody");
  await calc.locator("fieldset select").first().selectOption("rectangle");
  await calc.getByLabel("L (m)").fill("30");
  await calc.getByLabel("W (m)").fill("20");
  await calc.locator(".tick input").check();
  assert.match(await page.locator(".scStats dd").nth(2).innerText(), /600 m²/);
  const tab = (name) => calc.getByRole("button", { name, exact: true }).click();
  await tab("المخلفات");
  await calc.getByText("إضافة تجمع").click();
  await calc.getByLabel("Zone ID").selectOption("Z01");
  await calc.getByLabel("A (m²)").fill("20");
  await calc.getByLabel("السماكة", { exact: true }).fill("10");
  await calc.getByLabel(/كثافة حجمية/).fill("750");
  await calc.getByLabel("مصدر الكثافة").fill("test survey");
  assert.match(await page.locator(".scStats dd").nth(5).innerText(), /1500 kg/);
  await tab("النقل");
  await calc.locator(".tick input").check();
  for (const [i, v] of ["4", "1", "0.5", "20", "10", "test"].entries())
    await calc.locator(".scFields input").nth(i).fill(v);
  assert.match(await page.locator(".scStats dd").last().innerText(), /60 km/);
  await tab("الكيل والدفع");
  await calc.getByLabel("Item ID").fill("SC-test");
  await calc.getByText("نسخ للمخطط").click();
  await calc.getByText("نسخ للمنفذ").click();
  await calc.getByLabel("المقبول").fill("590");
  await calc.getByLabel(/سند بند الدفع/).fill("test clause");
  await calc.getByLabel(/رقم وثيقة/).fill("test approval");
  await calc.getByText("نقل المقبول إلى BOQ").click();
  await calc.locator('a[href="#/boq"]').click();
  await page
    .locator(".master details")
    .filter({ has: page.locator(".scBody") })
    .locator("summary")
    .first()
    .click();
  await page.locator(".scBody").getByText("SC-test").waitFor();
  assert.match(await page.locator(".scBody tbody").innerText(), /590/);
  console.log("Clearing calculator and accepted BOQ transfer passed");
  await page.locator('aside a[href="#/library"]').click();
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
    "BOQ library: library divisions, nested category, custom item, reference, formula link and version history passed",
  );
  await page.goto(new URL("design-system/", root).href);
  await page.locator(".hero").waitFor();
  assert.deepEqual(errors, []);
  console.log("Navigation, reload and design guide passed");
} finally {
  await browser.close();
}

// Verify the published reader, archive and report using a fresh browser context.
await import("./test-drawings.mjs");
