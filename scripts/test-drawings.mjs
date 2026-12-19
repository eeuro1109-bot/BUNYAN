import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
});
try {
  const p = await b.newPage({
    locale: "ar",
    viewport: { width: 1440, height: 900 },
  });
  p.setDefaultTimeout(12000);
  const base = new URL(process.argv[2] || "http://localhost:5173/");
  base.searchParams.set("drawings-check", String(Date.now()));
  const root = base.href;
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setContent(
    '<p>C1 length=4m width=3m height=2m count=1</p><p style="break-before:page">Sheet: A2</p>',
  );
  const buffer = await p.pdf();
  await p.goto(root + "#/drawings");
  const button = (name) => p.getByRole("button", { name, exact: true });
  await p
    .locator("input[type=file]")
    .setInputFiles({ name: "test.pdf", mimeType: "application/pdf", buffer });
  await button("بدء التحليل").click();
  await button("+ عنصر").first().waitFor();
  await button("+").click();
  await p.getByText("Sheet: A2", { exact: true }).waitFor();
  await button("−").click();
  await button("فهرسة كل الصفحات واستخراج الأبعاد المكتوبة").click();
  await p.locator(".plans tbody tr").first().waitFor();
  assert.equal(await p.locator(".plans tbody tr").count(), 1);
  assert.equal(await button("إضافة إلى جدول الكميات").count(), 0);
  await button("تعديل").click();
  const editor = p.locator(".panelForm");
  await editor.locator("select").nth(1).selectOption("division-04");
  await editor.locator("select").nth(2).selectOption("columns");
  await editor.getByLabel("نسبة الخلط").fill("1:2:4");
  await editor.getByLabel("معامل الحجم الجاف").selectOption("1.54");
  await editor.getByLabel("الهدر").fill("0");
  await button("حفظ للمراجعة").click();
  await button("اعتماد وحساب").click();

  await button("إضافة إلى جدول الكميات").click();
  await p.locator(".plans tbody a").waitFor();
  await p.reload();
  await p.locator(".plans select").first().selectOption({ index: 1 });
  await p.locator(".plans tbody a").waitFor();
  await p.goto(root + "#/reports");
  await p.locator(".engineeringReport table").first().waitFor();
  assert((await p.locator(".engineeringReport").innerText()).includes("24"));
  const [download] = await Promise.all([
    p.waitForEvent("download"),
    button("Excel").click(),
  ]);
  assert.equal(download.suggestedFilename(), "BUNYAN-Report.xlsx");
  assert.ok((await p.pdf({ preferCSSPageSize: true })).length > 5000);
  const img = await p.screenshot({
    clip: { x: 0, y: 0, width: 128, height: 128 },
  });
  await p.goto(root + "#/drawings");
  await p
    .locator("input[type=file]")
    .setInputFiles({ name: "scan.png", mimeType: "image/png", buffer: img });
  await button("بدء التحليل").click();
  await p.locator("canvas").waitFor();
  await button("+ عنصر عند المؤشر").click();
  await editor.locator("select").nth(1).selectOption({ index: 1 });
  await editor.getByLabel("وسم العنصر").fill("Identity 2");
  await editor.getByLabel("العدد").fill("1");
  await button("حفظ للمراجعة").click();
  await button("اعتماد وحساب").click();
  await p
    .getByText(/بانتظار حاسبة/)
    .first()
    .waitFor();
  assert.equal(await button("إضافة إلى جدول الكميات").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "PDF, PNG, approval, calculation, BOQ, archive, XLSX and print passed",
  );
} finally {
  await b.close();
}
