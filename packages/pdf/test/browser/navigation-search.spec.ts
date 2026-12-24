import { expect, test } from "@playwright/test";
import {
  open,
  messages,
  lastView,
  pageOffset,
  sendAction,
  PAGE_WIDTH,
} from "./viewer-support";

test("a location sent while the PDF loads opens its page and flashes its box", async ({
  page,
}) => {
  const location = {
    page: 5,
    viewRect: { left: 72, top: 83, width: 134, height: 21 },
  };
  await page.goto(`/?goto=${encodeURIComponent(JSON.stringify(location))}`);
  const highlight = page.locator(
    '.page[data-page-index="4"] .location-highlight',
  );
  await expect(highlight).toBeVisible();
  await expect.poll(() => lastView(page)).toMatchObject({ page: 5 });
  const box = (await highlight.boundingBox())!;
  const viewport = (await page.locator(".viewport").boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(viewport.y);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.y + viewport.height);
});

test("going to the current page again goes back to its top", async ({
  page,
}) => {
  await open(page);
  await sendAction(page, { action: "goToPage", page: 7 });
  await expect.poll(() => pageOffset(page, 7)).toBeLessThanOrEqual(16);
  const top = (await pageOffset(page, 7))!;
  await page
    .locator(".viewport")
    .evaluate((viewport) => viewport.scrollBy(0, 150));
  await expect.poll(() => pageOffset(page, 7)).toBeLessThan(top - 100);
  // The viewer has seen the scroll, still on page 7: until then it takes the
  // page's top for the place it is at, and has nowhere to go.
  const view = async () => (await lastView(page)) as { top: number };
  await expect.poll(async () => (await view()).top).toBeGreaterThan(0);
  expect(await view()).toMatchObject({ page: 7 });

  await sendAction(page, { action: "goToPage", page: 7 });
  await expect.poll(() => pageOffset(page, 7)).toBe(top);
});

test("links in the PDF open their page, or ask the extension to open a web address", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("link", { name: "Go to page 5" }).click();
  await expect.poll(() => lastView(page)).toMatchObject({ page: 5 });
  // The link points 130 points down page 5, which is where the viewer opens.
  const scale =
    (await page.locator('.page[data-page-index="4"]').boundingBox())!.width /
    PAGE_WIDTH;
  await expect
    .poll(async () => Math.abs((await pageOffset(page, 5))! + 130 * scale))
    .toBeLessThan(2);

  await sendAction(page, { action: "goToPage", page: 2 });
  await page
    .getByRole("link", { name: "Open https://example.com/paper" })
    .click();
  await expect
    .poll(async () =>
      (await messages(page)).find((message) => message.type === "openExternal"),
    )
    .toEqual({ type: "openExternal", url: "https://example.com/paper" });
});

test("search counts matches across pages and steps through them", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("ControlOrMeta+f");
  const input = page.getByRole("searchbox", { name: "Find in PDF" });
  await expect(input).toBeFocused();
  await input.fill("Second line");
  await expect(page.locator(".search-count")).toHaveText("1 of 12");
  await input.press("Enter");
  await expect(page.locator(".search-count")).toHaveText("2 of 12");
  // The viewer follows the match.
  await expect.poll(() => lastView(page)).toMatchObject({ page: 2 });
  await input.press("Shift+Enter");
  await input.press("Shift+Enter");
  await expect(page.locator(".search-count")).toHaveText("12 of 12");
  await expect.poll(() => lastView(page)).toMatchObject({ page: 12 });

  // Find again while the bar is open focuses it and selects the text.
  await page
    .locator('.page[data-page-index="11"]')
    .click({ position: { x: 10, y: 10 } });
  await expect(input).not.toBeFocused();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(input).toBeFocused();
  expect(
    await input.evaluate((element: HTMLInputElement) => [
      element.selectionStart,
      element.selectionEnd,
    ]),
  ).toEqual([0, 11]);
  await input.press("Escape");
  await expect(input).toHaveCount(0);
});

test("a new search starts at the current page", async ({ page }) => {
  await open(page);
  await sendAction(page, { action: "goToPage", page: 7 });
  await sendAction(page, { action: "find" });
  await page
    .getByRole("searchbox", { name: "Find in PDF" })
    .fill("Second line");
  await expect(page.locator(".search-count")).toHaveText("7 of 12");
  await expect.poll(() => lastView(page)).toMatchObject({ page: 7 });
});
