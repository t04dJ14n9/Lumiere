/**
 * Opening speed in the webview: how soon a note paints after the page
 * starts, and how soon every feature has loaded after that.
 */
import { expect, test } from "@playwright/test";
import { webviewSnapshot } from "../../src/plugins/editor/snapshot";
import { servePage } from "../browser/page-server";
import { mermaidNote } from "../support/mermaid-note";
import { note as blocksNote } from "../support/perf-note";
import { budgets, record } from "./budgets";
import { browserFactor, openNote } from "./page";
import { medians, sample } from "./samples";

const notes = {
  small: () => blocksNote(24),
  large: () => blocksNote(16_000),
  diagrams: () => mermaidNote(10),
} as const;

for (const [name, source] of Object.entries(notes) as [
  keyof typeof notes,
  () => string,
][]) {
  test(`a ${name} note paints soon after it opens`, async ({ page }) => {
    const text = source();
    const runs = await sample(async () => {
      const opened = await openNote(page, text);
      return {
        firstPaint: opened.firstPaint,
        featuresAfterPaint: opened.features - opened.firstPaint,
        redraws: opened.redraws,
      };
    });
    const { firstPaint, featuresAfterPaint, redraws } = medians(runs);
    const factor = await browserFactor(page);
    record("open", {
      note: name,
      firstPaint,
      featuresAfterPaint,
      redraws,
      runs,
      factor,
    });
    expect(redraws).toBe(budgets.redrawsOnOpen);
    expect(firstPaint).toBeLessThanOrEqual(budgets.firstPaintMs[name] * factor);
    expect(featuresAfterPaint).toBeLessThanOrEqual(
      budgets.featuresAfterPaintMs * factor,
    );
  });
}

/**
 * The page's first HTML already holds the note's first screen
 * (plugins/editor/snapshot.ts). Its text must be painted before the editor,
 * loaded after the page as in the webview (`defer`), has started.
 */
test("a note's first screen is on screen before the editor starts", async ({
  page,
}) => {
  const html = webviewSnapshot(
    blocksNote(24),
    { preset: "obsidian", mode: "livePreview" },
    "mac",
  );
  expect(html).not.toBe("");
  await servePage(
    page,
    `<!doctype html><html><head><meta charset="UTF-8"><link rel="stylesheet" href="/dist/webview/editor.css"></head><body><main id="app">${html}</main><script defer src="/artifacts/fake-host.js"></script></body></html>`,
  );
  const firstVisibleText = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        new PerformanceObserver((list) => {
          const paint = list
            .getEntries()
            .find((entry) => entry.name === "first-contentful-paint");
          if (paint) {
            resolve(paint.startTime);
          }
        }).observe({ type: "paint", buffered: true });
      }),
  );
  const editorFirstPaint = await page.evaluate(async (source) => {
    window.harness = new window.BrowserHost(source);
    window.harness.trusted = false;
    window.harness.features = {};
    window.harness.notes = {};
    await window.harness.open("obsidian");
    while (performance.getEntriesByName("mw:first-paint").length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return performance.getEntriesByName("mw:first-paint")[0]!.startTime;
  }, blocksNote(24));
  const factor = await browserFactor(page);
  record("open", {
    note: "firstVisibleText",
    firstVisibleText,
    editorFirstPaint,
    factor,
  });
  expect(firstVisibleText).toBeLessThan(editorFirstPaint);
});

/** Frontmatter of `count` properties: text, lists, nested maps, dates, links. */
function frontmatterNote(count: number): string {
  const lines = ["---"];
  for (let i = 0; i < count; i++) {
    switch (i % 5) {
      case 0:
        lines.push(`title_${i}: "A long string value for property ${i}"`);
        break;
      case 1:
        lines.push(
          `tags_${i}:`,
          ...Array.from({ length: 6 }, (_, j) => `  - tag-${i}-${j}`),
        );
        break;
      case 2:
        lines.push(`nested_${i}:`, `  alpha: ${i}`, `  beta: true`);
        break;
      case 3:
        lines.push(`date_${i}: 2026-0${1 + (i % 9)}-${10 + (i % 18)}`);
        break;
      default:
        lines.push(`links_${i}: "[[Other]]"`);
    }
  }
  lines.push("---", "", "# Body", "", "Short body.", "");
  return lines.join("\n");
}

test("a note with 100 properties loads its features and flushes quickly", async ({
  page,
}) => {
  const text = frontmatterNote(100);
  const runs = await sample(async () => {
    const opened = await openNote(page, text);
    // Saving and every caret capture flush the document, which commits each
    // property input first.
    const flushes = await page.evaluate(async () => {
      const times: number[] = [];
      for (let flush = 0; flush < 3; flush++) {
        const started = performance.now();
        await window.harness.capture();
        times.push(performance.now() - started);
      }
      return times;
    });
    return {
      featuresAfterPaint: opened.features - opened.firstPaint,
      redraws: opened.redraws,
      worstFlush: Math.max(...flushes),
    };
  });
  const { featuresAfterPaint, redraws, worstFlush } = medians(runs);
  const factor = await browserFactor(page);
  record("open", {
    note: "frontmatter100",
    featuresAfterPaint,
    redraws,
    worstFlush,
    runs,
    factor,
  });
  expect(redraws).toBe(budgets.redrawsOnOpen);
  expect(featuresAfterPaint).toBeLessThanOrEqual(
    budgets.featuresAfterPaintMs * factor,
  );
  expect(worstFlush).toBeLessThanOrEqual(budgets.frontmatterFlushMs * factor);
});

/**
 * A vault with Obsidian's property types (`.obsidian/types.json`) answers
 * every note with them, so the answer is never what the editor starts with.
 * A note without a properties block has nothing to show them in.
 */
test("a vault's property types redraw no block of a note without properties", async ({
  page,
}) => {
  const opened = await openNote(page, blocksNote(24), {
    propertyTypes: { status: "text", due: "date", tags: "tags" },
  });
  record("open", { note: "typedVault", redraws: opened.redraws });
  expect(opened.redraws).toBe(budgets.redrawsOnOpen);
});

/**
 * The same vault, and a note stored collapsed, for a note that has a
 * properties block, which does show both. The answers differ from what the
 * editor starts with, and still no block is drawn again: the sheet takes
 * them, and shows them.
 */
test("a vault's property types and a collapsed sheet redraw no block of a note with properties", async ({
  page,
}) => {
  const text = `---\nrating: 3\nstatus: open\ndue: 2026-12-03\ntags:\n  - a\n  - b\n---\n\n${blocksNote(24)}`;
  const runs = await sample(async () => {
    const opened = await openNote(page, text, {
      propertyTypes: { rating: "text", due: "date", tags: "tags" },
      propertiesCollapsed: true,
    });
    return {
      featuresAfterPaint: opened.features - opened.firstPaint,
      redraws: opened.redraws,
    };
  });
  const { featuresAfterPaint, redraws } = medians(runs);
  const factor = await browserFactor(page);
  record("open", {
    note: "typedCollapsedSheet",
    featuresAfterPaint,
    redraws,
    runs,
    factor,
  });
  // Nothing drawn again, and the sheet is not left as the editor started:
  // `rating: 3` is a number until the vault says it is text.
  // (the value keeps the number's control, so the type button tells).
  await expect(
    page.locator('[data-property-row="rating"] button[data-property-type]'),
  ).toHaveAttribute("title", "Text");
  await expect(page.locator(".hybrid-properties .properties")).toHaveClass(
    /is-collapsed/,
  );
  expect(redraws).toBe(budgets.redrawsOnOpen);
  expect(featuresAfterPaint).toBeLessThanOrEqual(
    budgets.featuresAfterPaintMs * factor,
  );
});
