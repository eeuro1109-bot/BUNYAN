import { chromium } from "playwright-core";
import axe from "axe-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
});
try {
  const page = await browser.newPage({ colorScheme: "light" });
  await page.goto("http://localhost:5173/design-system");
  await page.locator(".hero").waitFor();
  await page.addScriptTag({ content: axe.source });
  await page.evaluate(() => document.fonts.ready);
  for (const lang of ["ar", "en"]) {
    if (lang === "en") {
      await page.locator(".lang").focus();
      await page.keyboard.press("Enter");
    }
    assert.equal(
      await page.locator("html").getAttribute("dir"),
      lang === "ar" ? "rtl" : "ltr",
    );
    for (const theme of ["light", "dark"]) {
      if ((await page.locator("html").getAttribute("data-theme")) !== theme)
        await page.locator(".mode").click();
      assert.equal(
        await page.locator("html").getAttribute("data-theme"),
        theme,
      );
      for (const width of [320, 768, 1041, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width,
        );
        const overlap = await page.evaluate(() => {
          const a = document.querySelector(".drawing").getBoundingClientRect(),
            b = document.querySelector("h1").getBoundingClientRect();
          return (
            Math.min(a.right, b.right) - Math.max(a.left, b.left) >
              a.width * 0.2 && b.top < a.bottom
          );
        });
        assert(!overlap);
        const violations = await page.evaluate(async () =>
          (
            await window.axe.run(document, {
              runOnly: {
                type: "tag",
                values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"],
              },
            })
          ).violations.map((v) => [v.id, v.nodes[0].target]),
        );
        assert.deepEqual(
          violations,
          [],
          lang + " " + theme + " " + width + " " + JSON.stringify(violations),
        );
      }
      for (const id of [1, 2, 4, 3, 0]) {
        await page.locator("#nav-" + id).focus();
        await page.keyboard.press("Enter");
        assert.equal(
          await page.locator("[aria-current]").getAttribute("id"),
          "nav-" + id,
        );
        if (id === 3) {
          await page.keyboard.press("Tab");
          await page.keyboard.press("Tab");
          assert(
            await page
              .locator("input")
              .evaluate((e) => e.matches(":focus-visible")),
          );
          await page.keyboard.type("BOQ-002");
          assert.equal(await page.locator("tbody tr").count(), 1);
          await page.locator("input").fill("");
        }
      }
      console.log(lang, theme, "passed");
    }
  }
} finally {
  await browser.close();
}
