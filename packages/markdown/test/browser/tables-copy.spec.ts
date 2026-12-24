import { test, expect, type Page } from "@playwright/test";
import { open } from "./harness";

const TABLE =
  "para\n\n| a | b | c |\n|---|---|---|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n\nafter\n";

/** The clipboard's text, read by pasting it into a box beside the editor. */
async function clipboardText(page: Page): Promise<string> {
  await page.evaluate(() => {
    const box = document.body.appendChild(document.createElement("textarea"));
    box.focus();
  });
  await page.keyboard.press("Control+v");
  const box = page.locator("body > textarea");
  const text = await box.inputValue();
  await box.evaluate((element) => element.remove());
  return text;
}

for (const shortcut of ["Control+c", "Meta+c"]) {
  test(`${shortcut} copies a column selected through its handle`, async ({
    page,
  }) => {
    await open(page, TABLE);
    const table = page.locator(".hybrid-table");
    await table
      .locator('.table-column-handle[data-index="1"]')
      .click({ force: true });
    await expect(table.locator(".table-cell-selected")).toHaveCount(3);
    await page.keyboard.press(shortcut);
    await expect(table.locator(".table-cell-selected")).toHaveCount(3);
    expect(await page.evaluate(() => window.harness.text)).toBe(TABLE);
    expect(await clipboardText(page)).toBe(
      "| b   |\n| --- |\n| 2   |\n| 5   |",
    );
  });
}

test("row and rectangular selections copy Markdown tables, one cell its text", async ({
  page,
}) => {
  await open(page, TABLE);
  const table = page.locator(".hybrid-table");
  await table
    .locator('.table-row-handle[data-index="1"]')
    .click({ force: true });
  await page.keyboard.press("Control+c");
  expect(await clipboardText(page)).toBe(
    "| 1   | 2   | 3   |\n| --- | --- | --- |",
  );
  await table
    .locator('.table-row-handle[data-index="1"]')
    .click({ force: true });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Control+c");
  expect(await clipboardText(page)).toBe(
    "| 1   | 2   |\n| --- | --- |\n| 4   | 5   |",
  );
  const first = table.locator(".table-cell-content").nth(3);
  await first.click();
  await first.click({ modifiers: ["Shift"] });
  await table
    .locator(".table-cell-content")
    .nth(4)
    .click({ modifiers: ["Shift"] });
  await first.click({ modifiers: ["Shift"] });
  await expect(table.locator(".table-cell-selected")).toHaveCount(1);
  await page.keyboard.press("Control+c");
  expect(await clipboardText(page)).toBe("1");
});
