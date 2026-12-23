/**
 * The host tells the editor which types the vault gives its properties and
 * whether the note's Properties are stored collapsed, on every open and again
 * whenever either changes. Only the properties sheet shows them, so only the
 * sheet takes them: no other block is drawn again.
 */
import { expect, test, type Page } from "@playwright/test";
import { open } from "./harness";

/** `rating: 3` is a number until the vault says it is text. */
const PROPERTIES = "---\nrating: 3\nstatus: open\n---\n";

function note(paragraphs: number): string {
  const body = Array.from(
    { length: paragraphs },
    (_, index) => `Body paragraph ${index}.`,
  ).join("\n\n");
  return `${PROPERTIES}# Heading\n\n${body}\n`;
}

/** The row's type button: a number typed as text keeps the number's control. */
const rating = (page: Page) =>
  page.locator('[data-property-row="rating"] button[data-property-type]');

/** How many times every block has been drawn again since the editor started. */
const redraws = (page: Page) => page.evaluate(() => window.harness.redraws());

/**
 * The host's answers to the editor's questions have been delivered and
 * handled: the host asked for both, and a request sent after them has come
 * back (the harness delivers messages in order).
 */
async function answered(page: Page) {
  await page.evaluate(async () => {
    while (window.harness.propertyAnswers < 2) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await window.harness.capture();
  });
}

test("a vault's property types and a collapsed note show in the sheet without drawing any block again", async ({
  page,
}) => {
  await open(page, note(30), "obsidian", {
    propertyTypes: { rating: "text" },
    propertiesCollapsed: true,
  });
  await expect(rating(page)).toHaveAttribute("title", "Text");
  const sheet = page.locator(".hybrid-properties .properties");
  await expect(sheet).toHaveClass(/is-collapsed/);
  await expect(page.locator("[data-properties-heading]")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await answered(page);
  expect(await redraws(page)).toBe(0);
});

test("a change of the vault's property types reaches the sheet without drawing any block again", async ({
  page,
}) => {
  await open(page, note(30));
  await expect(rating(page)).toHaveAttribute("title", "Number");
  await answered(page);
  await page.evaluate(async () => {
    window.harness.changePropertyTypes({ rating: "text" });
    await window.harness.capture();
  });
  await expect(rating(page)).toHaveAttribute("title", "Text");
  expect(await redraws(page)).toBe(0);
});

test("collapsing and expanding the sheet draws no other block again", async ({
  page,
}) => {
  await open(page, note(30));
  await answered(page);
  const heading = page.locator("[data-properties-heading]");
  for (const collapsed of [true, false]) {
    await heading.click();
    await expect(heading).toHaveAttribute("aria-expanded", String(!collapsed));
    // The host stores the change and echoes it back to this panel.
    await expect
      .poll(() => page.evaluate(() => window.harness.propertiesCollapsed))
      .toBe(collapsed);
    await page.evaluate(() => window.harness.capture());
    expect(await redraws(page)).toBe(0);
  }
});

test("a sheet scrolled out of the page shows a change of the types made meanwhile when it comes back", async ({
  page,
}) => {
  await open(page, note(400));
  await page.addStyleTag({
    content:
      "#app, #app .cm-editor, #app .cm-scroller { height: 640px !important; max-height: 640px !important; } #app .cm-scroller { overflow: auto !important; }",
  });
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  await expect(rating(page)).toHaveAttribute("title", "Number");
  await answered(page);
  const scroller = page.locator(".cm-scroller");
  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(page.locator(".hybrid-properties")).toHaveCount(0);
  await page.evaluate(async () => {
    window.harness.changePropertyTypes({ rating: "text" });
    await window.harness.capture();
  });
  await scroller.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(rating(page)).toHaveAttribute("title", "Text");
  expect(await redraws(page)).toBe(0);
});
