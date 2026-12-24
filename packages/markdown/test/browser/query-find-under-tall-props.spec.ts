/**
 * Regression for Live Preview / find under a tall Sources sheet (#100):
 * - clicking an embedded ```query block must land near its source
 * - Find for a token below the sheet must scroll to that token, not empty map space
 *
 * insertText already jumps to match 1; Enter is Find *next* (match 2). Assert
 * the highlighted match is the token and on screen — not that Enter re-selects
 * the first hit.
 */
import { expect, test, type Page } from "@playwright/test";
import { open } from "./harness";

function note(rowCount: number): string {
  const fields = Array.from(
    { length: rowCount },
    (_, i) => `field${i}: value ${i}`,
  ).join("\n");
  return `---\n${fields}\nsources: plain citation\n---\n# H1\n\n\`\`\`query\ntag:#fixture\n\`\`\`\n\nAfter query UniqueFindToken paragraph.\n\nFinal line UniqueFindToken again.\n`;
}

async function constrain(page: Page) {
  await page.addStyleTag({
    content:
      "#app, #app .cm-editor, #app .cm-scroller { height: 640px !important; max-height: 640px !important; } #app .cm-scroller { overflow: auto !important; }",
  });
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
}

test("query widget under tall Sources remains clickable near its source", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await open(page, note(28));
  await constrain(page);
  await page.evaluate(() =>
    window.harness.reveal(window.harness.text.indexOf("After query")),
  );
  const query = page.locator(".embedded-search, .hybrid-query").first();
  await expect(query).toBeVisible();
  await query.click();
  const head = await page.evaluate(
    async () => (await window.harness.viewState()).head,
  );
  const text = await page.evaluate(() => window.harness.text);
  const at = text.indexOf("```query");
  expect(Math.abs(head - at)).toBeLessThan(80);
});

test("Find under tall Sources scrolls to a body token, not empty space", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await open(page, note(30));
  await constrain(page);
  // Start at the top (inside tall Sources) so Find must scroll into the body.
  await page.evaluate(() => window.harness.reveal(0));
  const caret = () =>
    page.evaluate(async () => (await window.harness.viewState()).head);
  const before = await caret();
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("textbox", { name: "Find..." });
  await expect(find).toBeFocused();
  await page.keyboard.insertText("UniqueFindToken");

  // As in Obsidian, the match is highlighted and the selection stays put.
  const match = page.locator(".cm-searchMatch-selected");
  const count = page.locator(".mw-find-count");
  await expect(count).toHaveText("1 / 2");
  await expect(match).toHaveText("UniqueFindToken");
  await expect(match).toBeInViewport();
  await expect(page.locator(".cm-line").filter({ has: match })).toContainText(
    "After query",
  );

  // Enter advances Find next (match 2 when match 1 is already current).
  await page.keyboard.press("Enter");
  await expect(count).toHaveText("2 / 2");
  await expect(match).toBeInViewport();
  await expect(page.locator(".cm-line").filter({ has: match })).toContainText(
    "Final line",
  );
  expect(await caret()).toBe(before);
});
