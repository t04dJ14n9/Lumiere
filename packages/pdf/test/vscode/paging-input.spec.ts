import type { Frame, Page } from "@playwright/test";
import {
  closeAllEditors,
  command,
  expect,
  focusViewer,
  openFile,
  pageLayout,
  pageLeft,
  pdfViewer,
  quickInputTitled,
  scrolledDown,
  statusBarEntry,
  test,
  viewerHasKeyboard,
  widthBeyondViewer,
} from "./workbench";

// Arrow keys and trackpad/wheel scrolling in the real editor, with the focus
// wherever it happens to be. The browser tests cover every mode combination.

const PDF = "docs/outline.pdf";

const shown = (viewer: Frame): Promise<number[]> =>
  viewer
    .locator(".page")
    .evaluateAll((pages) =>
      pages.map((element) =>
        Number((element as HTMLElement).dataset.pageIndex),
      ),
    );

const pageEntry = (page: Page, number: number) =>
  statusBarEntry(page, new RegExp(`^Page ${number} / 12$`, "u"));

/** A fresh viewer on the sample PDF in the defaults (continuous, single, vertical, fit width). */
async function openFresh(page: Page): Promise<Frame> {
  await closeAllEditors(page);
  await openFile(page, PDF);
  const viewer = await pdfViewer(page);
  await expect(viewer.locator(".page img").first()).toBeVisible();
  for (const label of [
    "VSCodian PDF: Continuous Scrolling",
    "VSCodian PDF: Single Page",
    "VSCodian PDF: Vertical Scrolling",
    "VSCodian PDF: Fit Width",
  ]) {
    await command(page, label);
  }
  await expect(pageEntry(page, 1)).toBeVisible();
  return viewer;
}

/**
 * Press a key once the webview has the keyboard: a command from the palette
 * gives the focus back to the editor a moment after it ran, and a key pressed
 * in that gap goes nowhere.
 */
async function press(page: Page, viewer: Frame, key: string): Promise<void> {
  await viewerHasKeyboard(viewer);
  await waitForScrollToStop(viewer);
  await page.keyboard.press(key);
}

// A key pressed during a page-turn animation starts from an intermediate place.
async function waitForScrollToStop(viewer: Frame): Promise<void> {
  // The first sample cannot establish rest; compare across a polling interval.
  let last: string | undefined;
  await expect
    .poll(
      async () => {
        const now = await pageLayout(viewer);
        const still = now === last;
        last = now;
        return still;
      },
      { intervals: [250] },
    )
    .toBe(true);
}

test("ArrowRight and ArrowLeft move between pages in the default view, right after opening and after a click", async ({
  workbench: page,
}) => {
  const viewer = await openFresh(page);
  // Right after the commands, with no click on the page: they return the focus
  // to the viewer, which takes a moment.
  await expect
    .poll(() => viewer.evaluate(() => document.hasFocus()))
    .toBe(true);
  await press(page, viewer, "ArrowRight");
  await expect(pageEntry(page, 2)).toBeVisible();
  await press(page, viewer, "ArrowLeft");
  await expect(pageEntry(page, 1)).toBeVisible();
  await focusViewer(page, viewer);
  await press(page, viewer, "ArrowRight");
  await expect(pageEntry(page, 2)).toBeVisible();
  await waitForScrollToStop(viewer);
  const top = () => scrolledDown(viewer);
  const beforePageDown = await top();
  await press(page, viewer, "PageDown");
  // PageDown pans a screen: which page is current depends on the window height.
  await expect.poll(top).toBeGreaterThan(beforePageDown);
  await press(page, viewer, "ArrowDown");
  // Left goes to the page before the one being read, which depends on the
  // window's height: press on until the first page.
  for (let i = 0; i < 4; i++) {
    await press(page, viewer, "ArrowLeft");
    await page.waitForTimeout(300);
  }
  await expect(pageEntry(page, 1)).toBeVisible();
});

test("after a command the viewer takes the keyboard even when VS Code drops its hand-off to the page", async ({
  workbench: page,
}) => {
  const viewer = await openFresh(page);
  await viewerHasKeyboard(viewer);
  // VS Code focuses the webview's frame, then hands the focus on to the page
  // from that frame (index.html) 50 ms later, a step a stale "blurred" report
  // can drop. Drop it every time: only the page's own check is left.
  await viewer.evaluate(() => {
    const focus = window.focus.bind(window);
    window.focus = () => {
      if (!new Error().stack?.includes("index.html")) {
        focus();
      }
    };
  });
  await command(page, "VSCodian PDF: Fit Page");
  await press(page, viewer, "ArrowRight");
  await expect(pageEntry(page, 2)).toBeVisible();
});

test("the arrows turn pages in page-by-page single, two-page and cover layouts, and keep working after the View picker", async ({
  workbench: page,
}) => {
  const viewer = await openFresh(page);
  await command(page, "VSCodian PDF: Fit Page");
  await command(page, "VSCodian PDF: Page-by-page Scrolling");
  await expect.poll(() => shown(viewer)).toEqual([0]);
  await press(page, viewer, "ArrowRight");
  await expect.poll(() => shown(viewer)).toEqual([1]);
  await press(page, viewer, "ArrowLeft");
  await expect.poll(() => shown(viewer)).toEqual([0]);

  await command(page, "VSCodian PDF: Two Pages (1–2, 3–4)");
  await expect.poll(() => shown(viewer)).toEqual([0, 1]);
  await press(page, viewer, "ArrowRight");
  await expect.poll(() => shown(viewer)).toEqual([2, 3]);
  await press(page, viewer, "PageUp");
  await expect.poll(() => shown(viewer)).toEqual([0, 1]);

  await command(page, "VSCodian PDF: Two Pages with Cover (1, 2–3)");
  await expect.poll(() => shown(viewer)).toEqual([0]);
  await press(page, viewer, "ArrowRight");
  await expect.poll(() => shown(viewer)).toEqual([1, 2]);

  // The status bar's View picker takes the focus; the keys work once it closes.
  await page.locator('.part.statusbar [id$="vscodian.pdf.view"]').click();
  await expect(quickInputTitled(page, /^PDF View$/u)).toBeVisible();
  await page
    .locator(".quick-input-list .monaco-list-row")
    .filter({ hasText: /^Fit page/iu })
    .click();
  await expect(statusBarEntry(page, /^Fit Page/u)).toBeVisible();
  // The extension gives the keyboard back to the viewer, not the status bar.
  await expect
    .poll(() => viewer.evaluate(() => document.hasFocus()))
    .toBe(true);
  await press(page, viewer, "ArrowRight");
  await expect.poll(() => shown(viewer)).toEqual([3, 4]);
  await press(page, viewer, "ArrowLeft");
  await expect.poll(() => shown(viewer)).toEqual([1, 2]);

  await command(page, "VSCodian PDF: Single Page");
  await command(page, "VSCodian PDF: Horizontal Scrolling");
  await focusViewer(page, viewer);
  const start = (await shown(viewer))[0]!;
  await press(page, viewer, "ArrowRight");
  await expect
    .poll(async () => (await shown(viewer))[0])
    .toBeGreaterThan(start);
  await command(page, "VSCodian PDF: Vertical Scrolling");
  await command(page, "VSCodian PDF: Continuous Scrolling");
});

test("zoomed in, the arrows pan; wheel and two-finger flicks travel across pages and turn one page in page-by-page mode", async ({
  workbench: page,
}) => {
  const viewer = await openFresh(page);
  await command(page, "VSCodian PDF: Actual Size (100%)");
  await focusViewer(page, viewer);
  const top = () => scrolledDown(viewer);
  // Two pages side by side are wider than the editor even at the top zoom.
  await command(page, "VSCodian PDF: Two Pages (1–2, 3–4)");
  await focusViewer(page, viewer);
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press("ControlOrMeta+Equal");
    await page.waitForTimeout(150);
  }
  await expect.poll(() => widthBeyondViewer(viewer)).toBeGreaterThan(100);
  // The last zoom step has settled: the pages no longer change.
  let settled = await pageLayout(viewer);
  await expect
    .poll(
      async () => {
        const now = await pageLayout(viewer);
        const same = now === settled;
        settled = now;
        return same;
      },
      { intervals: [400] },
    )
    .toBe(true);
  // Pan to the left edge, as a reader would.
  const box = (await viewer.locator(".viewport").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(-5000, 0);
  await waitForScrollToStop(viewer);
  const edge = await pageLeft(viewer, 0);
  // Plain Left/Right turn the page keeping the place by default
  // (vscodian.pdf.view.arrowsKeepPlace); ⌥Left/Right, Ctrl+Alt off macOS, pan.
  // VS Code's own ⌥Left/Right keybindings step aside so the viewer gets them.
  // The pages move the other way by the 40 pixels the view pans.
  const alt = process.platform === "darwin" ? "Alt" : "Control+Alt";
  await press(page, viewer, `${alt}+ArrowRight`);
  await expect.poll(() => pageLeft(viewer, 0)).toBe(edge - 40);
  await press(page, viewer, `${alt}+ArrowLeft`);
  await expect.poll(() => pageLeft(viewer, 0)).toBe(edge);

  await command(page, "VSCodian PDF: Single Page");

  // Continuous: a thousand-pixel notch and a multi-page flick carry on across pages.
  await command(page, "VSCodian PDF: Actual Size (100%)");
  await waitForScrollToStop(viewer);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const start = await top();
  await page.mouse.wheel(0, 1000);
  await expect.poll(top).toBeGreaterThan(start + 900);
  const flick = [2, 9, 30, 100, 200, 300, 300, 200, 100, 60, 30, 12];
  const flickStart = await top();
  // Keep one gesture contiguous even when CDP round trips are slow under load.
  await Promise.all(flick.map((delta) => page.mouse.wheel(0, delta)));
  await expect
    .poll(top)
    .toBeGreaterThan(flickStart + flick.reduce((a, b) => a + b) - 5);

  // Page-by-page: a long flick turns exactly one page.
  await command(page, "VSCodian PDF: Fit Page");
  await command(page, "VSCodian PDF: Page-by-page Scrolling");
  await expect(viewer.locator(".viewer")).toHaveAttribute(
    "data-scroll-mode",
    "paged",
  );
  await expect.poll(() => shown(viewer)).toHaveLength(1);
  const first = (await shown(viewer))[0]!;
  // Send the momentum burst inside the real webview so CDP latency and wheel
  // coalescing cannot turn it into separate notches. The notch above still
  // exercises trusted native wheel input.
  await viewer.locator(".viewport").evaluate((viewport) => {
    for (const deltaY of [
      20, 60, 120, 200, 260, 260, 220, 170, 120, 80, 50, 30, 20, 10, 5, 2,
    ]) {
      viewport.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY,
          bubbles: true,
          cancelable: true,
        }),
      );
    }
  });
  await expect.poll(() => shown(viewer)).toEqual([first + 1]);
  await page.waitForTimeout(500);
  expect(await shown(viewer)).toEqual([first + 1]);
  await command(page, "VSCodian PDF: Continuous Scrolling");
});
