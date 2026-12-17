import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { unzipSync, strFromU8 } = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
)("fflate");
const root = process.argv[2] ?? "http://localhost:5173/";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(root + "#/boq");
  const master = page.locator(".master");
  await master.locator(".btitle button[data-variant=primary]").click();
  const dialog = master.locator("dialog");
  await dialog.locator("select").first().selectOption({ index: 1 });
  await dialog.locator("select").last().selectOption("boq.m3");
  await dialog.locator("textarea").fill("=1+1");
  await dialog.locator("input").fill("100");
  await dialog.locator("button").first().click();
  assert.equal(await master.locator(".ledger thead th").count(), 7);
  const toggle = master.getByRole("button", { name: "تفاصيل الحصر" });
  await toggle.click();
  const row = master.locator("tr[data-id]").first();
  async function edit(column, value) {
    const input = row.locator("td").nth(column).locator("input").first();
    await input.fill(value);
    await input.press("Tab");
  }

  await edit(3, "100");
  await edit(4, "5");
  await edit(7, "150000");
  const id = await row.getAttribute("data-id");
  await page.reload();
  await toggle.click();
  assert.equal(await row.getAttribute("data-id"), id);
  assert.equal(await row.locator("td").nth(5).innerText(), "105");
  assert.equal(await row.locator("td").nth(8).innerText(), "15,000,000");
  page.on("dialog", (d) => d.accept("CO-01"));
  await edit(6, "105");
  assert.equal(await row.locator("td").nth(8).innerText(), "15,750,000");
  async function download(type) {
    const event = page.waitForEvent("download");
    await master.getByText(type, { exact: true }).click();
    return readFile(await (await event).path());
  }
  const archive = unzipSync(await download("XLSX"));
  for (let i = 1; i <= 6; i++) {
    const sheet = strFromU8(archive["xl/worksheets/sheet" + i + ".xml"]);
    assert.match(sheet, /rightToLeft="1"/);
    assert.doesNotMatch(sheet, /<f>/);
    if (i === 1) assert.match(sheet, /<v>15750000<\/v>/);
    if (i === 6) {
      assert.match(sheet, /الاستقطاعات/);
      assert.match(sheet, /r="F3"[^>]*><v>100<\/v>/);
      assert.match(sheet, /r="H3"[^>]*><v>105<\/v>/);
    }
  }
  const csv = (await download("CSV")).toString();
  assert.ok(csv.startsWith("\ufeff"));
  assert.ok(csv.includes("'=1+1"));
  await master.locator(".band button").first().click();
  await page.emulateMedia({ media: "print" });
  assert.match(await master.locator(".printReport").innerText(), /15,750,000/);
  assert.ok(await master.locator("p.paper").isVisible());
  assert.ok((await page.pdf({ preferCSSPageSize: true })).length > 5000);
  await page.emulateMedia({ media: "screen" });
  const printMode = master.getByLabel("محتوى الطباعة");
  for (const mode of ["takeoff", "materials", "all"]) {
    await printMode.selectOption(mode);
    await page.emulateMedia({ media: "print" });
    const reports = master.locator(".printReport:visible");
    assert.equal(await reports.count(), mode === "all" ? 3 : 1);
    assert.equal(
      await master.locator(".settlement").isVisible(),
      mode === "all",
    );
    if (mode === "takeoff")
      assert.match(await reports.innerText(), /الاستقطاعات/);
    if (mode === "materials")
      assert.match(await reports.innerText(), /حصر المواد الأولية/);
    await page.emulateMedia({ media: "screen" });
  }
  await page.locator(".lang").click();
  await page.setViewportSize({ width: 375, height: 800 });
  assert.equal(await page.locator("html").getAttribute("dir"), "ltr");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  console.log(
    "BOQ payments, reload, XLSX, CSV, Arabic PDF and mobile LTR passed",
  );
} finally {
  await browser.close();
}
