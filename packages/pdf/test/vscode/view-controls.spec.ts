import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { paths } from "./state";
import {
  closeAllEditors,
  command,
  expect,
  openFile,
  pdfViewer,
  quickInputTitled,
  showPage,
  statusBarEntry,
  test,
  viewerHasKeyboard,
} from "./workbench";
import type { Page } from "@playwright/test";

/** One real-editor spec covers native commands, the chrome picker and durable reopening. */
test("PDF view commands change the active panel and its choices survive closing and reopening", async ({
  workbench: page,
}) => {
  const settingsFile = path.join(paths.userData, "User", "settings.json");
  const original = readFileSync(settingsFile, "utf8");
  writeFileSync(
    settingsFile,
    JSON.stringify({
      ...(JSON.parse(original) as object),
      "lumiere.pdf.view.restoreOnReopen": true,
    }),
  );
  try {
    await body(page);
  } finally {
    writeFileSync(settingsFile, original);
  }
});

async function body(page: Page): Promise<void> {
  await openFile(page, "docs/outline.pdf");
  let viewer = await pdfViewer(page);
  // Commands sent while the engine starts have nothing to act on yet.
  await expect(viewer.locator(".page img").first()).toBeVisible();
  // A view command gives the keyboard back to the viewer a moment after its
  // palette closed; the next palette, opened before then, loses the focus to
  // it and closes (viewerHasKeyboard). Wait for it before the next one.
  const view = async (title: string) => {
    await command(page, title);
    await viewerHasKeyboard(viewer);
  };
  await view("PDF: Single Page");
  await view("PDF: Continuous Scrolling");
  await view("PDF: Vertical Scrolling");
  await view("PDF: Actual Size (100%)");
  await expect(statusBarEntry(page, /^100%$/u)).toBeVisible();
  await expect
    .poll(() =>
      viewer
        .locator(".page")
        .first()
        .evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBe(300);
  await showPage(page, viewer, 1);

  await view("PDF: Two Pages (1–2, 3–4)");
  await view("PDF: Fit Page");
  await view("PDF: Page-by-page Scrolling");
  // A tall window can show several pages at 100%, changing the native current
  // page during fit/layout changes. Start the paging checks from a known page.
  await showPage(page, viewer, 1);
  const indexes = () =>
    viewer
      .locator(".page")
      .evaluateAll((pages) =>
        pages.map((element) =>
          Number((element as HTMLElement).dataset.pageIndex),
        ),
      );
  await expect.poll(indexes).toEqual([0, 1]);
  await view("PDF: Next Page");
  await expect.poll(indexes).toEqual([2, 3]);
  await expect(
    viewer.locator('.page[data-page-index="2"] > img').first(),
  ).toBeVisible();
  await showPage(page, viewer, 4);
  await expect.poll(indexes).toEqual([2, 3]);
  await view("PDF: Previous Page");
  await expect.poll(indexes).toEqual([0, 1]);
  await expect(
    viewer.locator('.page[data-page-index="0"] > img').first(),
  ).toBeVisible();
  await view("PDF: Two Pages with Cover (1, 2–3)");
  await expect.poll(indexes).toEqual([0]);
  await view("PDF: Next Page");
  await expect.poll(indexes).toEqual([1, 2]);
  await expect(
    viewer.locator('.page[data-page-index="1"] > img').first(),
  ).toBeVisible();
  await expect(
    viewer.locator('.page[data-page-index="2"] > img').first(),
  ).toBeVisible();
  await view("PDF: Horizontal Scrolling");
  await expect(viewer.locator(".viewer")).toHaveAttribute(
    "data-scroll-direction",
    "horizontal",
  );
  await page.locator('.part.statusbar [id$="lumiere.pdf.view"]').click();
  await expect(quickInputTitled(page, /^PDF View$/u)).toBeVisible();
  await page
    .locator(".quick-input-list .monaco-list-row")
    .filter({ hasText: /^Fit page/iu })
    .click();
  await expect(statusBarEntry(page, /^Fit Page/u)).toBeVisible();
  await viewerHasKeyboard(viewer);
  await view("PDF: Actual Size (100%)");
  await expect(statusBarEntry(page, /^100%$/u)).toBeVisible();
  await closeAllEditors(page);
  await openFile(page, "docs/outline.pdf");
  viewer = await pdfViewer(page);
  await expect(viewer.locator(".viewer")).toHaveAttribute(
    "data-page-layout",
    "spreadCover",
  );
  await expect(viewer.locator(".viewer")).toHaveAttribute(
    "data-scroll-mode",
    "paged",
  );
  await expect(viewer.locator(".viewer")).toHaveAttribute(
    "data-scroll-direction",
    "horizontal",
  );
  await expect(
    viewer.locator('.page[data-page-index="1"] > img').first(),
  ).toBeVisible();
  await expect.poll(indexes).toEqual([1, 2]);
  await expect(statusBarEntry(page, /^100%$/u)).toBeVisible();

  // Other real-editor specs start from the usual view of this shared fixture.
  await view("PDF: Continuous Scrolling");
  await view("PDF: Single Page");
  await view("PDF: Vertical Scrolling");
  await view("PDF: Fit Width");
  await showPage(page, viewer, 1);
}
