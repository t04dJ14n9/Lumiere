import { expect, test, type Page } from "@playwright/test";
import { scrollBy } from "./stage-support";
import { lastView, open, pageOffset, sendAction } from "./viewer-support";

async function zoomPercent(page: Page): Promise<number> {
  return ((await lastView(page)) as { zoomPercent: number }).zoomPercent;
}

test("reloads keep the one engine, and closing the page stops it and its workers", async ({
  page,
}) => {
  await open(page);
  // The PDFium worker and its image encoders, which the first renders start.
  const workers = await settledWorkerCount(page);
  expect(workers).toBeGreaterThan(0);
  for (let reload = 1; reload <= 3; reload++) {
    await page.evaluate(async (reload) => {
      document
        .querySelector(".viewer")!
        .classList.add(`before-reload-${reload}`);
      const data = await (await fetch("/fixtures/outline.pdf")).arrayBuffer();
      (window as unknown as { hostSend: (message: unknown) => void }).hostSend({
        type: "load",
        sha256: "0".repeat(64),
        settings: {},
        data,
      });
    }, reload);
    await expect(
      page.locator(
        `.viewer:not(.before-reload-${reload}) .page[data-page-index="0"] img`,
      ),
    ).toBeVisible();
  }
  // The engine of the page (engine-host.ts) opened each new document: no
  // worker was added, and none was left behind.
  expect(await settledWorkerCount(page)).toBe(workers);
  // The page going away stops the engine, ending its workers.
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => page.workers().length).toBe(0);
});

/** The number of workers once it has stopped changing. */
async function settledWorkerCount(page: Page): Promise<number> {
  let last = -1;
  let steady = 0;
  await expect
    .poll(
      () => {
        const count = page.workers().length;
        steady = count === last ? steady + 1 : 0;
        last = count;
        return steady;
      },
      { intervals: [100] },
    )
    .toBeGreaterThanOrEqual(5);
  return last;
}

test("a reloaded file reopens at the same place and zoom", async ({ page }) => {
  await open(page);
  await sendAction(page, { action: "setZoom", percent: 300 });
  await expect.poll(() => zoomPercent(page)).toBe(300);
  await sendAction(page, { action: "goToPage", page: 7 });
  await expect
    .poll(async () => Math.abs((await pageOffset(page, 7))!))
    .toBeLessThan(16);
  // Partway down page 7.
  await scrollBy(page, { top: 200 });
  await expect.poll(() => lastView(page)).toMatchObject({ page: 7 });
  // The viewer remembers the place from its scroll events; let them arrive
  // before the reload.
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  const before = (await pageOffset(page, 7))!;

  await page.evaluate(async () => {
    document.querySelector(".viewer")!.classList.add("before-reload");
    // Only what the reloaded viewer reports is looked at from here on.
    (window as unknown as { __messages: unknown[] }).__messages.length = 0;
    const data = await (await fetch("/fixtures/outline.pdf")).arrayBuffer();
    (window as unknown as { hostSend: (message: unknown) => void }).hostSend({
      type: "load",
      sha256: "0".repeat(64),
      settings: {},
      data,
    });
  });
  await expect(
    page.locator('.viewer:not(.before-reload) .page[data-page-index="6"] img'),
  ).toBeVisible();
  await expect
    .poll(() => lastView(page))
    .toMatchObject({ page: 7, zoomPercent: 300 });
  await expect
    .poll(async () => Math.abs((await pageOffset(page, 7))! - before))
    .toBeLessThan(2);
});

test("zoom actions change the zoom, and the pages with it", async ({
  page,
}) => {
  await open(page);
  await expect.poll(() => lastView(page)).toMatchObject({ fit: "width" });
  const initial = await zoomPercent(page);
  await sendAction(page, { action: "zoomIn" });
  await expect.poll(() => zoomPercent(page)).toBeGreaterThan(initial);
  await sendAction(page, { action: "setZoom", percent: 50 });
  await expect.poll(() => zoomPercent(page)).toBe(50);
  await expect
    .poll(async () =>
      Math.round(
        (await page.locator('.page[data-page-index="0"]').boundingBox())!.width,
      ),
    )
    .toBe(150);
});

test("each Ctrl+wheel notch zooms one step, and small trackpad movements zoom in proportion", async ({
  page,
}) => {
  await open(page);
  await sendAction(page, { action: "setZoom", percent: 100 });
  await expect.poll(() => zoomPercent(page)).toBe(100);
  const box = (await page.locator(".viewport").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // The viewer leaves Ctrl+wheel to EmbedPDF's zoom, which steps a mouse notch
  // by a factor of 1.2 around the pointer (not by the zoom buttons' ladder).
  let level = 100;
  const notch = async (deltaY: number): Promise<void> => {
    level *= deltaY < 0 ? 1.2 : 1 / 1.2;
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, deltaY);
    await page.keyboard.up("Control");
    await expect.poll(() => zoomPercent(page)).toBe(Math.round(level));
  };
  await notch(-100);
  await notch(-100);
  await notch(100);
  await notch(100);
  await notch(100);

  // Small deltas are a pinch: the zoom follows exp(total / 100), here e^0.4 x the level.
  await page.keyboard.down("Control");
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, -10);
  }
  await page.keyboard.up("Control");
  const pinched = level * Math.exp(0.4);
  await expect
    .poll(() => zoomPercent(page), { timeout: 10_000 })
    .toBeGreaterThan(pinched - 2);
  expect(await zoomPercent(page)).toBeLessThan(pinched + 2);
});
