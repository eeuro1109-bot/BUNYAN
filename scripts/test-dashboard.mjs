import { chromium } from "playwright-core";
import axe from "axe-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage({ colorScheme: "light" });
  page.setDefaultTimeout(4000);
  await page.goto("http://localhost:5173");
  await page.locator(".welcome").waitFor();
  await page.addScriptTag({ content: axe.source });
  await page.evaluate(() => document.fonts.ready);
  for (const lang of ["ar", "en"]) {
    if (lang === "en") await page.locator(".lang").click();
    assert.equal(
      await page.locator("html").getAttribute("dir"),
      lang === "ar" ? "rtl" : "ltr",
    );
    for (const theme of ["light", "dark"]) {
      if ((await page.locator("html").getAttribute("data-theme")) !== theme)
        await page.locator(".mode").click();
      for (const width of [320, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 820 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width,
        );
        const errors = await page.evaluate(async () =>
          (
            await window.axe.run(document, {
              runOnly: {
                type: "tag",
                values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"],
              },
            })
          ).violations.map((v) => [
            v.id,
            v.nodes[0].target,
            v.nodes[0].failureSummary,
          ]),
        );
        assert.deepEqual(errors, []);
        if (width < 981) {
          await page.locator(".menu").focus();
          await page.keyboard.press("Enter");
          await page.locator("dialog[open]").waitFor();
          await page.keyboard.press("Escape");
          assert(
            await page.locator(".menu").evaluate((el) => el.matches(":focus")),
          );
        } else {
          await page.locator("aside button").click();
          assert(await page.locator(".compact").isVisible());
          await page.locator("aside button").click();
        }
      }
      await page.locator(".welcome a").click();
      await page.locator(".pending").waitFor();
      assert.equal(
        await page.locator("main h2").textContent(),
        lang === "ar" ? "قيد التطوير" : "In development",
      );
      await page.goBack();
      await page.locator(".welcome").waitFor();
      console.log(lang, theme, "dashboard passed");
    }
  }
  for (const link of await page.locator("aside nav a").all()) {
    await link.click();
    await page.waitForFunction(
      (href) =>
        document.querySelector("aside [aria-current]")?.getAttribute("href") ===
        href,
      await link.getAttribute("href"),
    );
    assert.equal(await link.getAttribute("aria-current"), "page");
  }
  await page.setViewportSize({ width: 360, height: 780 });
  await page.locator(".menu").click();
  await page.locator("dialog nav a").first().click();
  await page.locator(".welcome").waitFor();
  assert(!(await page.locator("dialog").isVisible()));
} finally {
  await browser.close();
}
