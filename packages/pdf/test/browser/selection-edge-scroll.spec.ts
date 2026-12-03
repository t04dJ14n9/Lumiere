import { expect, test, type Page } from "@playwright/test";
import { openView } from "./view-controls-support";
import {
  lastView,
  pagePoint,
  sendAction,
  TEXT_MIDLINE,
} from "./viewer-support";
import {
  maxScrollTop,
  scrollBy,
  scrollMetrics,
  scrollTop,
  scrollTopPerFrame,
} from "./stage-support";

// A selection drag held at the viewer's top or bottom edge scrolls the view
// (selection-edge-scroll.ts). The window is 800 x 600 and the pages are shown
// at actual size, so the viewer is 570 px tall and its bottom edge zone is the
// last 32 px. Page N's text line is "Synthetic page N", from x 72 pt on.
const WINDOW = { width: 800, height: 600 };
/** Where, in a text line's x, the drags press and where they move along it. */
const PRESS_X = 74;
const MOVE_X = 134;
/** A screen y inside the bottom zone, and one in the middle of the view. */
const IN_ZONE = 586;
const MIDDLE = 300;
/** A screen y inside the top zone: the viewer starts at 30. */
const TOP_ZONE = 45;

async function openActual(page: Page, view: object = {}): Promise<void> {
  await page.setViewportSize(WINDOW);
  await openView(page, {
    defaultZoom: "actual",
    scrollMode: "continuous",
    ...view,
  });
}

/** Where page `number`'s text line is on screen, at `x` points along it. */
async function textPoint(
  page: Page,
  number: number,
  x: number,
): Promise<[number, number]> {
  return (await pagePoint(page, number))(x, TEXT_MIDLINE);
}

/** Scroll until page `number`'s text line is at screen height `y`. */
async function scrollTextTo(
  page: Page,
  number: number,
  y: number,
): Promise<void> {
  const [, now] = await textPoint(page, number, PRESS_X);
  await scrollBy(page, { top: now - y });
  await expect
    .poll(async () => (await textPoint(page, number, PRESS_X))[1])
    .toBeCloseTo(y, 0);
}

/**
 * Hover until the pointer is a text cursor there: the viewer reads a page's
 * text layout after the page appears, and a press before then misses it.
 */
async function waitForTextAt(
  page: Page,
  [x, y]: [number, number],
): Promise<void> {
  let nudge = 0;
  await expect
    .poll(async () => {
      nudge = 1 - nudge;
      await page.mouse.move(x + nudge, y);
      return page.evaluate(
        ([x, y]) =>
          getComputedStyle(document.elementFromPoint(x!, y!) as Element).cursor,
        [x, y],
      );
    })
    .toBe("text");
}

async function pressOnText(page: Page, at: [number, number]): Promise<void> {
  await waitForTextAt(page, at);
  await page.mouse.move(...at);
  await page.mouse.down();
}

/** Whether the drag has selected text: EmbedPDF paints a polygon for it. */
const hasSelectedText = (page: Page) =>
  page.locator(".text-selection polygon").count();

/** The view does not move over the next `frames` animation frames. */
async function expectStill(page: Page, frames = 30): Promise<void> {
  const top = await scrollTop(page);
  expect(await scrollTopPerFrame(page, frames)).toEqual(
    Array<number>(frames).fill(top),
  );
}

/** Wait until the view has stopped: it did not move for 20 frames. */
async function waitUntilStill(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const tops = await scrollTopPerFrame(page, 20);
      return tops.every((top) => top === tops[0]);
    })
    .toBe(true);
}

/** Wait until the held drag has scrolled the view at least `px` further. */
async function expectScrolling(page: Page, px = 100): Promise<void> {
  const from = await scrollTop(page);
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(from + px);
}

test("a drag that starts on text inside the bottom edge zone does not scroll", async ({
  page,
}) => {
  await openActual(page);
  await scrollTextTo(page, 3, IN_ZONE);
  const from = await textPoint(page, 3, PRESS_X);
  await pressOnText(page, from);
  await page.mouse.move(...(await textPoint(page, 3, MOVE_X)), { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  await expectStill(page);
  await page.mouse.up();
  await expectStill(page, 5);
});

test("a drag pressed mid-view that reaches the zone in a single move scrolls, and stops at the release", async ({
  page,
}) => {
  await openActual(page);
  // Page 2's text is in the middle of the view and page 3's in the zone.
  await scrollTextTo(page, 3, IN_ZONE);
  const from = await textPoint(page, 2, PRESS_X);
  const to = await textPoint(page, 3, MOVE_X);
  await waitForTextAt(page, to);
  await pressOnText(page, from);
  await page.mouse.move(...to);
  await expectScrolling(page);
  await page.mouse.up();
  await expectStill(page);
});

test("a drag that starts in the zone scrolls once it has left the zone and come back", async ({
  page,
}) => {
  await openActual(page);
  await scrollTextTo(page, 3, IN_ZONE);
  const from = await textPoint(page, 3, PRESS_X);
  const along = await textPoint(page, 3, MOVE_X);
  await pressOnText(page, from);
  await page.mouse.move(...along, { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  await expectStill(page, 10);

  await page.mouse.move(along[0], MIDDLE, { steps: 4 });
  await expectStill(page, 10);
  await page.mouse.move(...along, { steps: 4 });
  await expectScrolling(page);
  await page.mouse.up();
});

test("a drag that starts in the zone scrolls once it is past the viewer's edge", async ({
  page,
}) => {
  await openActual(page);
  await scrollTextTo(page, 3, IN_ZONE);
  const from = await textPoint(page, 3, PRESS_X);
  const along = await textPoint(page, 3, MOVE_X);
  await pressOnText(page, from);
  await page.mouse.move(...along, { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  await expectStill(page, 10);

  await page.mouse.move(along[0], WINDOW.height + 20, { steps: 4 });
  await expectScrolling(page);
  await page.mouse.up();
});

test("a drag held at the top edge scrolls back up", async ({ page }) => {
  await openActual(page);
  await scrollTextTo(page, 4, MIDDLE);
  const from = await textPoint(page, 4, PRESS_X);
  await pressOnText(page, from);
  await page.mouse.move(from[0] + 60, from[1], { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  const top = await scrollTop(page);
  await page.mouse.move(from[0] + 60, TOP_ZONE);
  await expect.poll(() => scrollTop(page)).toBeLessThan(top - 100);
  await page.mouse.up();
  await expectStill(page);
});

test("a tool change in the middle of a drag ends the autoscroll", async ({
  page,
}) => {
  await openActual(page, { regionsEnabled: true });
  await scrollTextTo(page, 3, IN_ZONE);
  const to = await textPoint(page, 3, MOVE_X);
  await waitForTextAt(page, to);
  await pressOnText(page, await textPoint(page, 2, PRESS_X));
  await page.mouse.move(...to);
  await expectScrolling(page);

  // The interaction hub drops the gesture and reports neither end nor
  // cancel, with the button still held.
  await sendAction(page, { action: "setTool", tool: "region" });
  await expect.poll(() => lastView(page)).toMatchObject({ tool: "region" });
  await expectStill(page);
  // Nor does the release, or a pointer left over the zone, start it again.
  await page.mouse.up();
  await page.mouse.move(to[0] + 1, to[1]);
  await expectStill(page);
});

test("the drag ends when the window loses focus", async ({ page }) => {
  await openActual(page);
  await scrollTextTo(page, 3, IN_ZONE);
  const to = await textPoint(page, 3, MOVE_X);
  await waitForTextAt(page, to);
  await pressOnText(page, await textPoint(page, 2, PRESS_X));
  await page.mouse.move(...to);
  await expectScrolling(page);

  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expectStill(page);
});

test("a release the viewer sees only at the document ends the autoscroll, even if the hub is not told", async ({
  page,
}) => {
  await openActual(page);
  await scrollTextTo(page, 3, IN_ZONE);
  const to = await textPoint(page, 3, MOVE_X);
  await waitForTextAt(page, to);
  await pressOnText(page, await textPoint(page, 2, PRESS_X));
  await page.mouse.move(...to);
  await expectScrolling(page);

  // Stop the release before the Stage's listener on the window, as when its
  // gesture bookkeeping no longer matches.
  await page.evaluate(() => {
    document.addEventListener(
      "pointerup",
      (event) => event.stopImmediatePropagation(),
      { capture: true, once: true },
    );
  });
  await page.mouse.up();
  await expectStill(page);
});

test("a release outside the viewer ends the autoscroll when the pointer comes back", async ({
  page,
}) => {
  await openActual(page);
  await scrollTextTo(page, 3, IN_ZONE);
  const to = await textPoint(page, 3, MOVE_X);
  await waitForTextAt(page, to);
  await pressOnText(page, await textPoint(page, 2, PRESS_X));
  await page.mouse.move(...to);
  await expectScrolling(page);

  // In VS Code the viewer is an iframe: a release over the rest of the window
  // never reaches it, and once the pointer is out nothing else does either,
  // so nothing tells the viewer until the pointer is back.
  await page.evaluate(() => {
    const swallow = (event: Event): void => event.stopImmediatePropagation();
    for (const type of ["pointerup", "mouseup"]) {
      window.addEventListener(type, swallow, { capture: true, once: true });
    }
  });
  await page.mouse.up();
  await page.mouse.move(to[0] + 1, MIDDLE);
  await expectStill(page);
});

test("a release outside the viewer that the page never sees scrolls on by at most one view-length", async ({
  page,
}) => {
  await openActual(page);
  await scrollTextTo(page, 3, IN_ZONE);
  const to = await textPoint(page, 3, MOVE_X);
  await waitForTextAt(page, to);
  await pressOnText(page, await textPoint(page, 2, PRESS_X));
  const { clientHeight, scrollTop: before } = await scrollMetrics(page);
  expect((await maxScrollTop(page)) - before).toBeGreaterThan(2 * clientHeight);
  await page.mouse.move(...to);
  await expectScrolling(page);

  // In VS Code the viewer is an iframe, and once the pointer is out of it
  // nothing reaches the page: no release and no move. Hide the release, and
  // send no move.
  await page.evaluate(() => {
    const swallow = (event: Event): void => event.stopImmediatePropagation();
    for (const type of ["pointerup", "mouseup"]) {
      window.addEventListener(type, swallow, { capture: true, once: true });
    }
  });
  await page.mouse.up();
  // The pointer is still, with no event to say it is held: the loop spends
  // the one view-length that last move allowed and then sleeps.
  await waitUntilStill(page);
  const scrolled = (await scrollTop(page)) - before;
  expect(scrolled).toBeGreaterThan(clientHeight - 30);
  expect(scrolled).toBeLessThanOrEqual(clientHeight + 1);
  await expectStill(page, 60);
});

test("a held pointer that moves again is given another view-length", async ({
  page,
}) => {
  await openActual(page);
  await scrollTextTo(page, 3, IN_ZONE);
  const to = await textPoint(page, 3, MOVE_X);
  await waitForTextAt(page, to);
  await pressOnText(page, await textPoint(page, 2, PRESS_X));
  await page.mouse.move(...to);
  await expectScrolling(page);
  // Let the one view-length that move allowed run out, then move a pixel: the
  // button is held, so the loop is given another.
  await waitUntilStill(page);
  const spent = await scrollTop(page);
  await page.mouse.move(to[0] + 1, to[1]);
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(spent + 100);
  await page.mouse.up();
});

test("page by page: a still hold turns the page once, and a further movement turns it again", async ({
  page,
}) => {
  await openActual(page, { scrollMode: "paged" });
  const from = await textPoint(page, 1, PRESS_X);
  await pressOnText(page, from);
  await page.mouse.move(from[0] + 60, from[1], { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  await page.mouse.move(from[0] + 60, IN_ZONE, { steps: 4 });
  await expect.poll(() => lastView(page)).toMatchObject({ page: 2 });
  // A turn comes every 900 ms while held; with no movement to show it is
  // held, there is no second: wait longer than one.
  await page.waitForTimeout(1_200);
  expect(await lastView(page)).toMatchObject({ page: 2 });
  await page.mouse.move(from[0] + 61, IN_ZONE);
  await expect.poll(() => lastView(page)).toMatchObject({ page: 3 });
  await page.mouse.up();
  await page.waitForTimeout(1_200);
  expect(await lastView(page)).toMatchObject({ page: 3 });
});

test("page by page: held at the top edge, the drag turns back to the end of the previous page", async ({
  page,
}) => {
  // A viewer 320 px tall, shorter than a 400 px page: the end of a page and
  // its start are different places.
  await page.setViewportSize({ width: 800, height: 350 });
  await openView(page, { defaultZoom: "actual", scrollMode: "paged" });
  await sendAction(page, { action: "nextPage" });
  await expect.poll(() => lastView(page)).toMatchObject({ page: 2 });
  const from = await textPoint(page, 2, PRESS_X);
  await pressOnText(page, from);
  await page.mouse.move(from[0] + 60, from[1], { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  // Watch every frame: the loop moves up the page again as soon as it lands.
  await page.evaluate(() => {
    const stage = (
      window as unknown as {
        __stage: { getScrollMetrics(): { scrollTop: number } };
      }
    ).__stage;
    const tops: number[] = [];
    (window as unknown as { __tops: number[] }).__tops = tops;
    const sample = (): void => {
      tops.push(stage.getScrollMetrics().scrollTop);
      requestAnimationFrame(sample);
    };
    sample();
  });
  await page.mouse.move(from[0] + 60, TOP_ZONE, { steps: 4 });
  await expect.poll(() => lastView(page)).toMatchObject({ page: 1 });
  await page.mouse.up();
  const tops = await page.evaluate(
    () => (window as unknown as { __tops: number[] }).__tops,
  );
  const end = await maxScrollTop(page);
  expect(end).toBeGreaterThan(0);
  expect(Math.max(...tops)).toBeGreaterThan(end - 30);
});
