import { expect, test, type Page } from "@playwright/test";
import { openView } from "./view-controls-support";
import {
  lastSelection,
  lastView,
  pagePoint,
  sendAction,
  TEXT_MIDLINE,
} from "./viewer-support";
import {
  maxScrollTop,
  scrollBy,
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

test("a release outside the viewer keeps scrolling until the pointer comes back with no button held", async ({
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
  // Accepted: so that a still hold can run over several pages, the scroll goes
  // on with no release to see.
  await expectScrolling(page);
  // The pointer comes back, and its first move has no button held.
  await page.mouse.move(to[0] + 1, MIDDLE);
  await expectStill(page);
});

test("a still hold at the bottom edge scrolls and selects across at least three pages", async ({
  page,
}) => {
  await openActual(page);
  await scrollTextTo(page, 3, IN_ZONE);
  const to = await textPoint(page, 3, MOVE_X);
  await waitForTextAt(page, to);
  await pressOnText(page, await textPoint(page, 2, PRESS_X));
  const before = await scrollTop(page);
  // One move into the zone, then the pointer stays where it is. A page is
  // 400 pt tall and the view 570 px: three pages is more than two views.
  await page.mouse.move(...to);
  await expect
    .poll(() => scrollTop(page), { timeout: 15_000 })
    .toBeGreaterThan(before + 3 * 400);
  await page.mouse.up();
  await expect
    .poll(async () => {
      const selection = (await lastSelection(page)) as {
        pages?: { page: number }[];
      } | null;
      return selection?.pages?.map(({ page }) => page);
    })
    .toEqual(expect.arrayContaining([2, 3, 4, 5]));
});

test("page by page: a still hold keeps turning pages, one at a time, at the turn interval", async ({
  page,
}) => {
  await openActual(page, { scrollMode: "paged" });
  const from = await textPoint(page, 1, PRESS_X);
  await pressOnText(page, from);
  await page.mouse.move(from[0] + 60, from[1], { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  // Note the page each time it changes, with the time.
  await page.evaluate(() => {
    const stage = (
      window as unknown as { __stage: { getCurrentPageIndex(): number } }
    ).__stage;
    const seen: { page: number; at: number }[] = [];
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    const sample = (): void => {
      const now = stage.getCurrentPageIndex();
      if (seen.at(-1)?.page !== now) {
        seen.push({ page: now, at: performance.now() });
      }
      requestAnimationFrame(sample);
    };
    sample();
  });
  await page.mouse.move(from[0] + 60, IN_ZONE, { steps: 4 });
  // No other move: the pointer is held still while three turns come.
  await expect
    .poll(() => lastView(page), { timeout: 10_000 })
    .toMatchObject({ page: 4 });
  await page.mouse.up();
  const seen = await page.evaluate(
    () =>
      (window as unknown as { __seen: { page: number; at: number }[] }).__seen,
  );
  expect(seen.slice(0, 4).map(({ page }) => page)).toEqual([0, 1, 2, 3]);
  // Turns of 900 ms apart (the repeat interval), none faster.
  expect(seen[2]!.at - seen[1]!.at).toBeGreaterThan(800);
  expect(seen[3]!.at - seen[2]!.at).toBeGreaterThan(800);
});

/** The committed text selection: its text and the pages it covers. */
async function committed(
  page: Page,
): Promise<{ text: string; pages: number[] } | undefined> {
  const selection = (await lastSelection(page)) as {
    text?: string;
    pages?: { page: number }[];
  } | null;
  return selection?.text
    ? {
        text: selection.text,
        pages: (selection.pages ?? []).map(({ page }) => page),
      }
    : undefined;
}

test("page by page: a still hold turns pages and the selection ends at the end of the page it reached", async ({
  page,
}) => {
  // The pages are 400 pt tall and the viewer 570 px: its bottom edge zone is
  // below the paper, so no pointer move lands on a page.
  await openActual(page, { scrollMode: "paged" });
  const from = await textPoint(page, 1, PRESS_X);
  await pressOnText(page, from);
  await page.mouse.move(from[0] + 60, from[1], { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  await page.mouse.move(from[0] + 60, IN_ZONE, { steps: 4 });
  await expect
    .poll(() => lastView(page), { timeout: 10_000 })
    .toMatchObject({ page: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => (await committed(page))?.pages)
    .toEqual([1, 2, 3, 4]);
  const { text } = (await committed(page))!;
  expect(text.startsWith("Synthetic page 1")).toBe(true);
  expect(text.endsWith("Second line 4")).toBe(true);
});

test("page by page: a still hold at the top edge selects back to the start of the page it reached", async ({
  page,
}) => {
  await openActual(page, { scrollMode: "paged" });
  for (let turn = 0; turn < 3; turn += 1) {
    await sendAction(page, { action: "nextPage" });
  }
  await expect.poll(() => lastView(page)).toMatchObject({ page: 4 });
  const from = await textPoint(page, 4, PRESS_X);
  await pressOnText(page, from);
  await page.mouse.move(from[0] + 60, from[1], { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  await page.mouse.move(from[0] + 60, TOP_ZONE, { steps: 4 });
  await expect
    .poll(() => lastView(page), { timeout: 10_000 })
    .toMatchObject({ page: 2 });
  await page.mouse.up();
  await expect
    .poll(async () => (await committed(page))?.pages)
    .toEqual([2, 3, 4]);
  const { text } = (await committed(page))!;
  expect(text.startsWith("Synthetic page 2")).toBe(true);
  expect(text).toContain("Second line 3");
});

test("page by page: held on to the last page, the selection reaches the end of the document", async ({
  page,
}) => {
  await openActual(page, { scrollMode: "paged" });
  await sendAction(page, { action: "goToPage", page: 11 });
  await expect.poll(() => lastView(page)).toMatchObject({ page: 11 });
  const from = await textPoint(page, 11, PRESS_X);
  await pressOnText(page, from);
  await page.mouse.move(from[0] + 60, from[1], { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  await page.mouse.move(from[0] + 60, IN_ZONE, { steps: 4 });
  await expect.poll(() => lastView(page)).toMatchObject({ page: 12 });
  // The last page has nowhere to turn to: the loop stops, after the
  // selection has caught up with the page.
  await page.waitForTimeout(1_200);
  await page.mouse.up();
  await expect
    .poll(async () => (await committed(page))?.pages)
    .toEqual([11, 12]);
  expect((await committed(page))!.text.endsWith("Second line 12")).toBe(true);
});

test("page by page: held on to the first page, the selection reaches the start of the document", async ({
  page,
}) => {
  await openActual(page, { scrollMode: "paged" });
  await sendAction(page, { action: "goToPage", page: 2 });
  await expect.poll(() => lastView(page)).toMatchObject({ page: 2 });
  const from = await textPoint(page, 2, PRESS_X);
  await pressOnText(page, from);
  await page.mouse.move(from[0] + 60, from[1], { steps: 4 });
  await expect.poll(() => hasSelectedText(page)).toBeGreaterThan(0);
  await page.mouse.move(from[0] + 60, TOP_ZONE, { steps: 4 });
  await expect.poll(() => lastView(page)).toMatchObject({ page: 1 });
  await page.waitForTimeout(1_200);
  await page.mouse.up();
  await expect.poll(async () => (await committed(page))?.pages).toEqual([1, 2]);
  expect((await committed(page))!.text.startsWith("Synthetic page 1")).toBe(
    true,
  );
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
