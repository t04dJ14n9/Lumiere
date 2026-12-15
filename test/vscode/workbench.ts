import { expect, test } from "@playwright/test";
import type { Browser, Page, Frame, Locator } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { paths } from "./state";
export { QUICK_INPUT, command, focusWorkbench, openPalette } from "./palette";
import {
  QUICK_INPUT,
  command,
  focusWorkbench,
  leaveWebview,
  openPalette,
} from "./palette";

/** Finish native closing, including a delayed synthetic-buffer discard prompt. */
export async function closeEditorGroups(page: Page) {
  const dialog = page.locator(".monaco-dialog-box");
  if (await dialog.isVisible()) {
    await dialog.getByRole("button", { name: /Don.t Save/ }).click();
  }
  console.log("Native: closing all editors");
  await command(page, "View: Close All Editor Groups");
  // A spec that typed into the note and then restored the file leaves the
  // editor dirty: discard its buffer when VS Code asks.
  // The discard prompt may arrive after the palette has already closed.
  try {
    await expect(async () => {
      if (await dialog.isVisible()) {
        await dialog.getByRole("button", { name: /Don.t Save/ }).click();
      }
      await expect(page.locator(".tabs-container .tab")).toHaveCount(0, {
        timeout: 500,
      });
    }).toPass({ timeout: 10000 });
  } catch (error) {
    await reportOpenEditors(page);
    throw error;
  }
}

/**
 * Runs only after closeEditorGroups failed: a tab stayed with no prompt, and
 * the traces cannot say which tab or why (CI run 47087100606, twice). Print
 * what the workbench shows, and attach it with a screenshot. A failing report
 * never hides the failure it describes.
 */
async function reportOpenEditors(page: Page) {
  const within = <T>(work: Promise<T>) =>
    Promise.race([
      work,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("timed out after 5s")), 5000),
      ),
    ]);
  try {
    const state = await within(
      page.evaluate(() => {
        const text = (element: Element) =>
          (element as HTMLElement).innerText.trim().slice(0, 300);
        const quickInput = document.querySelector(".quick-input-widget");
        return {
          tabs: [...document.querySelectorAll(".tabs-container .tab")].map(
            (tab) => ({
              label: tab.getAttribute("aria-label"),
              classes: tab.className,
              isDirty: tab.classList.contains("dirty"),
              isPinned: tab.classList.contains("sticky"),
            }),
          ),
          groups: document.querySelectorAll(".editor-group-container").length,
          dialogs: [...document.querySelectorAll(".monaco-dialog-box")].map(
            (dialog) => ({
              text: text(dialog),
              isShown: dialog.getClientRects().length > 0,
            }),
          ),
          notifications: [
            ...document.querySelectorAll(".notification-list-item"),
          ].map(text),
          quickInput: {
            isShown:
              quickInput !== null &&
              getComputedStyle(quickInput).display !== "none",
            value: quickInput?.querySelector("input")?.value ?? null,
          },
        };
      }),
    );
    const json = JSON.stringify(state, null, 2);
    console.log(`Native: editors left open after Close All\n${json}`);
    await test.info().attach("editors-left-open.json", {
      body: json,
      contentType: "application/json",
    });
    await test.info().attach("editors-left-open.png", {
      body: await within(page.screenshot({ timeout: 5000 })),
      contentType: "image/png",
    });
  } catch (error) {
    console.log(`Native: could not describe the open editors: ${error}`);
  }
}
/**
 * Opens a note (Note.md by default) in Lumiere and returns its
 * editable content. `timing` receives the clock at the choice of the editor
 * and when its content is on screen, for load-time measurements.
 */
export async function openWorkbench(
  page: Page,
  file = "Note.md",
  timing: { start?: number; end?: number } = {},
) {
  await focusWorkbench(page);
  await expect(page.locator(".monaco-workbench")).toBeVisible();
  await closeEditorGroups(page);
  console.log("Native: opening fixture");
  // A focused webview can swallow the shortcut, so press it until it opens.
  await expect(async () => {
    if (!(await page.locator(QUICK_INPUT).isVisible())) {
      // Take the focus out of a webview left from the previous note.
      await leaveWebview(page);
      await page.keyboard.press("ControlOrMeta+p");
    }
    await expect(page.locator(QUICK_INPUT)).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15000 });
  await page.locator(QUICK_INPUT).fill(path.join(paths.workspace, file));
  // Enter before the result row exists does nothing on a busy machine.
  await expect(
    page
      .locator(".quick-input-list .monaco-list-row")
      .filter({ hasText: path.basename(file) })
      .first(),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(
    page
      .locator(".tabs-container .tab")
      .filter({ hasText: path.basename(file) }),
  ).toBeVisible();
  const reopen = page
    .locator(".quick-input-list .monaco-list-row")
    .filter({ hasText: "View: Reopen Editor With..." })
    .first();
  // The shortcut can be swallowed while the new tab takes the focus: ask again.
  await expect(async () => {
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await page
      .locator(QUICK_INPUT)
      .fill(">View: Reopen Editor With", { timeout: 3000 });
    try {
      await expect(reopen).toBeVisible({ timeout: 3000 });
    } catch (error) {
      await page.keyboard.press("Escape");
      throw error;
    }
  }).toPass({ timeout: 30000 });
  await reopen.click();

  await page
    .locator(".quick-input-widget")
    .locator(".monaco-list-row")
    .filter({ hasText: "Lumiere" })
    .first()
    .click();
  timing.start = Date.now();
  console.log("Native: waiting for Lumiere webview");
  let frame: Frame | undefined;
  await expect
    .poll(() => {
      frame = page
        .frames()
        .find(
          (f) =>
            f.url().includes("vscode-webview") &&
            f.url().includes("index.html"),
        );
      return Boolean(frame);
    })
    .toBe(true);
  // The custom editor can be nested inside VS Code's outer webview frame.
  // Cursor can take over five seconds to initialize it after settings changes;
  // wait for the actual editor, within the host reveal readiness budget.
  await expect
    .poll(
      async () => {
        for (const f of page.frames()) {
          if (
            await f.getByRole("textbox", { name: "Markdown content" }).count()
          ) {
            frame = f;
            return true;
          }
        }
        return false;
      },
      { timeout: 15000 },
    )
    .toBe(true);
  timing.end = Date.now();
  const editor = frame!.getByRole("textbox", { name: "Markdown content" });
  // VS Code gives the new editor's webview the focus once its page has
  // loaded, which can be after this. Wait for that: a palette opened before
  // it would lose its focus to the note, and its text would be typed there.
  await expect(editor)
    .toBeFocused({ timeout: 5000 })
    .catch(() => undefined);
  return editor;
}
export function workbenchPage(browser: Browser): Page {
  const page = browser
    .contexts()
    .flatMap((context) => context.pages())
    .find(
      (candidate) =>
        !candidate.isClosed() && !candidate.url().startsWith("devtools:"),
    );
  if (!page) {
    throw new Error(
      `No live VS Code workbench page. Check ${path.join(paths.root, "startup.log")} for a renderer crash or process termination.`,
    );
  }
  return page;
}
/**
 * The Markdown Outline section of the Lumiere activity-bar container. Backlinks
 * and Forward Links sit beside it in the same container, so a row is looked
 * for in this section only.
 */
export function markdownOutlinePane(page: Page): Locator {
  const header = page.getByRole("button", { name: "Markdown Outline Section" });
  return page.locator(".pane").filter({ has: header });
}
/**
 * Shows the Lumiere container with the sections beside the Markdown Outline
 * collapsed: the list renders only the rows in view, and beside them the
 * Outline is too short for a note's later headings. A section that is not in
 * the container (Backlinks and Forward Links are off by default) is skipped.
 */
export async function showMarkdownOutline(page: Page): Promise<void> {
  await command(page, "View: Show Lumiere");
  for (const name of [
    "Backlinks",
    "Forward Links",
    "Tags",
    "PDF Outline",
    "PDF Bookmarks",
  ]) {
    const header = page.getByRole("button", { name: `${name} Section` });
    if (
      (await header.count()) > 0 &&
      (await header.getAttribute("aria-expanded")) === "true"
    ) {
      await header.click();
    }
  }
}
/** SCM and Chat also use Monaco; measure the note editor containing the fixture. */
export function nativeTextEditor(page: Page, lineText: string): Locator {
  return page.locator(".monaco-editor:visible").filter({
    has: page.locator(".view-line").filter({ hasText: lineText }),
  });
}
export function readNote(): string {
  return readFileSync(path.join(paths.workspace, "Note.md"), "utf8");
}

/**
 * Waits until VS Code has finished saving the open note: its tab no longer
 * shows the unsaved dot. The saved text is on disk a few milliseconds before
 * VS Code records the file's new version (modified time and size) as the one
 * it holds. A program that writes the file in that gap has its write taken for
 * the save's own, and VS Code never reloads it, in its text editor as much as
 * in Lumiere. Wait for this before a spec edits the file from outside.
 */
export async function expectSavedInVsCode(page: Page): Promise<void> {
  await expect(page.locator(".tabs-container .tab.dirty")).toHaveCount(0);
}
/**
 * Dismiss a quick input and close editors before disconnecting. A focused
 * Settings search can swallow the next spec's palette shortcut.
 */
export async function leaveClean(browser: Browser): Promise<void> {
  try {
    const page = workbenchPage(browser);
    await page.keyboard.press("Escape");
    await closeEditorGroups(page);
  } catch {
    // Preserve the original failure. The next spec checks the workbench again.
  }
  await closeBrowser(browser);
}

export async function closeBrowser(browser: Browser) {
  await Promise.race([
    browser.close(),
    new Promise((resolve) => setTimeout(resolve, 1000)),
  ]);
}

/** Reopens the active editor with another editor type, e.g. "Text Editor". */
export async function reopenWith(page: Page, editor: string) {
  const row = page
    .locator(".quick-input-list .monaco-list-row")
    .filter({ hasText: "View: Reopen Editor With..." })
    .first();
  // Right after an editor opens, the palette can lack the command for a
  // moment (its context keys are not set yet): close it and ask again.
  await expect(async () => {
    await openPalette(page);
    await page.locator(QUICK_INPUT).fill(">View: Reopen Editor With");
    try {
      await expect(row).toBeVisible({ timeout: 3000 });
    } catch (error) {
      await page.keyboard.press("Escape");
      throw error;
    }
  }).toPass({ timeout: 30000 });
  await row.click();
  await page
    .locator(".quick-input-widget .monaco-list-row")
    .filter({ hasText: editor })
    .first()
    .click();
}

/** What global setup writes to Note.md; other specs may leave it changed. */
export const ORIGINAL_NOTE = "# Native Markdown\n\nOriginal line";
/** Puts Note.md back, so a spec does not depend on the ones that ran before. */
export function resetNote() {
  writeFileSync(path.join(paths.workspace, "Note.md"), ORIGINAL_NOTE);
}

/**
 * Where a screenshot the docs cite goes: the test output by default, and
 * `docs/screenshots` only when UPDATE_DOC_SCREENSHOTS=1, so a test run does
 * not rewrite tracked files.
 */
export function docScreenshot(name: string): string {
  return process.env.UPDATE_DOC_SCREENSHOTS === "1"
    ? path.resolve("docs/screenshots", name)
    : path.resolve("test-results/screenshots", name);
}
