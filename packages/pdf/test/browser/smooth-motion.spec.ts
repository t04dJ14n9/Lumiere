import { expect, test, type Page } from "@playwright/test";
import { scrollTop, scrollTopPerFrame } from "./stage-support";
import { act, lastView, openView, send } from "./view-controls-support";

/** Synthetic deltas expose interception directly; native trackpad scrolling is checked separately. */
function wheel(
  page: Page,
  deltaY: number,
): Promise<{ prevented: boolean; position: number }> {
  return page.locator(".viewport").evaluate((viewport, deltaY) => {
    const event = new WheelEvent("wheel", {
      deltaY,
      bubbles: true,
      cancelable: true,
    });
    viewport.dispatchEvent(event);
    // In the same task: where the view is as the event leaves it.
    const stage = (
      window as unknown as {
        __stage: { getScrollMetrics(): { scrollTop: number } };
      }
    ).__stage;
    return {
      prevented: event.defaultPrevented,
      position: stage.getScrollMetrics().scrollTop,
    };
  }, deltaY);
}

test("large wheel notches animate, reverse promptly, and native pixel deltas interrupt them", async ({
  page,
}) => {
  await openView(page, { defaultZoom: "actual", smoothScrolling: true });
  await expect(page.locator(".viewer")).toHaveAttribute(
    "data-smooth-scrolling",
    "true",
  );
  const start = await scrollTop(page);
  const first = await wheel(page, 100);
  expect(first).toEqual({ prevented: true, position: start });
  await expect
    .poll(() => scrollTop(page), { intervals: [10] })
    .toBeGreaterThan(start);
  await expect.poll(() => scrollTop(page)).toBe(start + 100);
  await wheel(page, 120);
  const pixel = await wheel(page, 2.5);
  // The Stage takes pixel deltas itself and moves the view by them at once, which ends the animation.
  expect(pixel.prevented).toBe(true);
  await page.waitForTimeout(180);
  expect(await scrollTop(page)).toBe(pixel.position);
  // Real trackpad-style pixels scroll as they come.
  await page.locator(".viewport").hover();
  await page.mouse.wheel(0, 24);
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(pixel.position);
});

test("smooth page/outline jumps animate (a zoom step lands at once); explicit false and reduced motion disable the animation", async ({
  page,
}) => {
  await openView(page, { defaultZoom: "actual", smoothScrolling: true });
  await send(page, { type: "goTo", location: { page: 8 } });
  const positions = await scrollTopPerFrame(page, 12);
  expect(new Set(positions).size).toBeGreaterThan(2);
  await expect.poll(() => lastView(page)).toMatchObject({ page: 8 });
  // The zoom buttons and commands zoom at once (EmbedPDF's Stage does not animate them).
  await act(page, { action: "setZoom", percent: 150 });
  await expect.poll(() => lastView(page)).toMatchObject({ zoomPercent: 150 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".viewer")).toHaveAttribute(
    "data-smooth-scrolling",
    "false",
  );
  // The Stage takes every wheel event; without smooth motion a notch moves the view at once.
  const instant = await scrollTop(page);
  const scrolled = await wheel(page, 100);
  expect(scrolled.prevented).toBe(true);
  // Within a thousandth: the browser may round the last digit of a position.
  expect(scrolled.position).toBeCloseTo(instant + 100, 3);
  await act(page, { action: "actualSize" });
  await expect.poll(() => lastView(page)).toMatchObject({ zoomPercent: 100 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await send(page, {
    type: "viewSettings",
    settings: {
      defaultZoom: "actual",
      pageLayout: "single",
      scrollMode: "continuous",
      scrollDirection: "vertical",
      smoothScrolling: false,
      regionsEnabled: false,
      arrowsKeepPlace: false,
      keyboardShortcuts: true,
      predominantAxis: true,
      outlineFollowCursor: true,
      linkColors: {},
    },
  });
  await expect(page.locator(".viewer")).toHaveAttribute(
    "data-smooth-scrolling",
    "false",
  );
  const resting = await scrollTop(page);
  const settled = await wheel(page, 100);
  expect(settled.prevented).toBe(true);
  expect(settled.position).toBeCloseTo(resting + 100, 3);
});

/** Distinct scroll positions seen over the frames while `run` triggers a page jump. */
async function positionsDuring(
  page: Page,
  run: () => Promise<unknown>,
): Promise<number[]> {
  const sampling = scrollTopPerFrame(page, 25);
  await run();
  return [...new Set(await sampling)];
}

for (const [name, setup] of [
  [
    "prefers-reduced-motion",
    async (page: Page) => page.emulateMedia({ reducedMotion: "reduce" }),
  ],
  [
    "smoothScrolling false",
    async (page: Page) =>
      send(page, {
        type: "viewSettings",
        settings: {
          defaultZoom: "actual",
          pageLayout: "single",
          scrollMode: "continuous",
          scrollDirection: "vertical",
          smoothScrolling: false,
          regionsEnabled: false,
          arrowsKeepPlace: false,
          keyboardShortcuts: true,
          predominantAxis: true,
          outlineFollowCursor: true,
          linkColors: {},
        },
      }),
  ],
] as const) {
  test(`keyboard and command page jumps do not animate with ${name}`, async ({
    page,
  }) => {
    await openView(page, { defaultZoom: "actual", smoothScrolling: true });
    await setup(page);
    await expect(page.locator(".viewer")).toHaveAttribute(
      "data-smooth-scrolling",
      "false",
    );
    for (const action of [
      { action: "nextPage" },
      { action: "goToPage", page: 8 },
      { action: "previousPage" },
    ] as const) {
      const positions = await positionsDuring(page, () => act(page, action));
      // A jump lands at once: the position before and the position after, no frames between.
      expect(positions.length, JSON.stringify(action)).toBeLessThanOrEqual(2);
    }
  });
}
