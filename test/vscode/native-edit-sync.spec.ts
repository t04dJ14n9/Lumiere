import { test, expect, chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { paths, readState } from "./state";
import {
  QUICK_INPUT,
  closeBrowser,
  closeEditorGroups,
  reopenWith,
  workbenchPage,
} from "./workbench";

const NOTE = "CrlfEdits.md";
const ORIGINAL = [
  "# Native edits",
  "",
  "Paragraph one stays put.",
  "",
  "## Second heading",
  "",
  "Paragraph two follows the heading.",
  "",
  "Paragraph three is the last one.",
  "",
].join("\r\n");
const REPLACED = ORIGINAL.replaceAll("Paragraph", "Passage");

/**
 * Four identical lines in a row. Which copy an edit removes is not visible in
 * the text, only in where the caret sits: Delete Line on the first copy moves
 * a caret on the third copy up one line, as the edit's own range says. A diff
 * that removes the last copy would leave the caret where it was.
 */
const RUNS_NOTE = "CrlfRuns.md";
const RUNS = [
  "# Copies of one line",
  "",
  "Intro stays.",
  "",
  "Repeat",
  "Repeat",
  "Repeat",
  "Repeat",
  "",
  "Outro stays.",
  "",
];
const RUNS_ORIGINAL = RUNS.join("\r\n");
const RUNS_DELETED = RUNS.filter((_, index) => index !== 4).join("\r\n");

/** The VSCodian panel's frame: the webview frame whose editor holds the text. */
async function panelWith(page: Page, text: string) {
  for (const frame of page.frames()) {
    if (
      (await frame.locator(".cm-content").filter({ hasText: text }).count()) > 0
    ) {
      return frame;
    }
  }
  return undefined;
}

/** Whether the panel's caret sits on the line that holds `text`. */
async function caretOnLine(page: Page, text: string): Promise<boolean> {
  const frame = await panelWith(page, text);
  if (!frame) {
    return false;
  }
  const info = await frame.evaluate((line) => {
    const caret = document.querySelector(
      ".cm-cursor-primary",
    ) as HTMLElement | null;
    const row = [...document.querySelectorAll(".cm-content .cm-line")].find(
      (element) => element.textContent?.includes(line),
    );
    if (!caret || !row || !caret.parentElement) {
      return { found: false, onLine: false };
    }
    // CodeMirror places a caret by its style within the cursor layer: its
    // bounding box is empty, so the layer's top is the reference.
    const caretTop =
      caret.parentElement.getBoundingClientRect().top +
      parseFloat(caret.style.top);
    const box = row.getBoundingClientRect();
    return {
      found: true,
      style: caret.getAttribute("style"),
      caretTop,
      rowTop: box.top,
      rowBottom: box.bottom,
      onLine: caretTop >= box.top - 1 && caretTop < box.bottom,
    };
  }, text);
  return info.found && info.onLine;
}

/**
 * The caret's line counted from the first line that reads `text`: 0 on that
 * line, 2 on the third line after it. Identical lines cannot tell a caret
 * apart by their text, so the count is the only evidence of its line.
 */
async function caretFrom(
  page: Page,
  text: string,
): Promise<number | undefined> {
  const frame = await panelWith(page, text);
  if (!frame) {
    return undefined;
  }
  return frame.evaluate((line) => {
    const caret = document.querySelector(
      ".cm-cursor-primary",
    ) as HTMLElement | null;
    if (!caret || !caret.parentElement) {
      return undefined;
    }
    const caretTop =
      caret.parentElement.getBoundingClientRect().top +
      parseFloat(caret.style.top);
    const rows = [...document.querySelectorAll(".cm-content .cm-line")];
    const at = rows.findIndex((row) => {
      const box = row.getBoundingClientRect();
      return caretTop >= box.top - 1 && caretTop < box.bottom;
    });
    const first = rows.findIndex((row) => row.textContent?.includes(line));
    return at < 0 || first < 0 ? undefined : at - first;
  }, text);
}

/** How many lines of the VSCodian panel read `text`. */
async function linesReading(page: Page, text: string): Promise<number> {
  const frame = await panelWith(page, text);
  return frame
    ? frame.locator(".cm-content .cm-line").filter({ hasText: text }).count()
    : -1;
}

/** Text of the VSCodian panel, as the user reads it. */
async function panelText(
  page: Page,
  text: string,
): Promise<string | undefined> {
  const frame = await panelWith(page, text);
  return frame?.locator(".cm-content").innerText();
}

/** Opens the note in VSCodian's panel and waits until `text` shows in it. */
async function openNote(page: Page, note: string, text: string): Promise<void> {
  await closeEditorGroups(page);
  const row = page
    .locator(".quick-input-list .monaco-list-row")
    .filter({ hasText: note })
    .first();
  await expect(async () => {
    const input = page.locator(QUICK_INPUT);
    if (!(await input.isVisible())) {
      await page.keyboard.press("ControlOrMeta+p");
    }
    // The absolute path finds the file directly, where a bare name waits on a
    // fuzzy search that a fresh window can take seconds to finish.
    await input.fill(path.join(paths.workspace, note));
    await expect(row).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await row.click();
  await expect.poll(() => panelText(page, text)).toContain(text);
}

/** VS Code's own text editor for the note, beside the VSCodian panel. */
async function openTextEditorBeside(page: Page) {
  await page.keyboard.press("ControlOrMeta+Backslash");
  await reopenWith(page, "Text Editor");
  // VS Code's text editor for the note: the only Monaco editor in the window.
  return page.locator(".monaco-editor:visible").first();
}

test("a CRLF note edited in VS Code's text editor, then undone there, keeps VSCodian's text and caret in step", async () => {
  const file = path.join(paths.workspace, NOTE);
  writeFileSync(file, ORIGINAL + "\r\n");
  const browser = await chromium.connectOverCDP(readState().webSocket);
  try {
    const page = workbenchPage(browser);
    await openNote(page, NOTE, "Paragraph two");
    const panel = await panelWith(page, "Second heading");
    await panel!
      .locator(".cm-content .cm-line")
      .filter({ hasText: "Second heading" })
      .first()
      .click();
    await expect.poll(() => caretOnLine(page, "Second heading")).toBe(true);

    // The same note again, on the right, in VS Code's own text editor.
    const source = await openTextEditorBeside(page);
    await source
      .locator(".view-line")
      .filter({ hasText: "Paragraph one" })
      .click();
    await page.keyboard.press("ControlOrMeta+h");
    // Replace opens with the find widget's replace row; Ctrl+H can also
    // leave the row closed when the widget was already open.
    const replaceInput = page.locator(
      '.find-widget textarea[aria-label="Replace"]',
    );
    await expect(async () => {
      if (!(await replaceInput.isVisible())) {
        await page.keyboard.press("ControlOrMeta+h");
      }
      await expect(replaceInput).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await replaceInput.click();
    await page.keyboard.insertText("Passage");
    await page.locator('.find-widget textarea[aria-label="Find"]').click();
    await page.keyboard.insertText("Paragraph");
    // Replace All: a bulk edit of several ranges, with CRLF line breaks.
    await page.keyboard.press("ControlOrMeta+Alt+Enter");

    await expect
      .poll(() => panelText(page, "Passage one"))
      .toContain("Passage three");
    await expect.poll(() => caretOnLine(page, "Second heading")).toBe(true);
    await expect
      .poll(() => readFileSync(file, "utf8"))
      .not.toContain("Passage");
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => readFileSync(file, "utf8")).toBe(REPLACED + "\r\n");

    // VS Code's native undo, in its own editor, restores the note and the caret.
    // Escape closes the find widget and returns the focus to the editor, so
    // Undo applies to the note rather than to the find text.
    await page.keyboard.press("Escape");
    await source.locator(".view-lines").click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect
      .poll(() => panelText(page, "Paragraph one"))
      .toContain("Paragraph three");
    await expect.poll(() => caretOnLine(page, "Second heading")).toBe(true);
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => readFileSync(file, "utf8")).toBe(ORIGINAL + "\r\n");
  } finally {
    await closeBrowser(browser);
  }
});

test("Delete Line on the first of four identical CRLF lines moves VSCodian's caret with the text, and Undo brings it back", async () => {
  const file = path.join(paths.workspace, RUNS_NOTE);
  writeFileSync(file, RUNS_ORIGINAL + "\r\n");
  const browser = await chromium.connectOverCDP(readState().webSocket);
  try {
    const page = workbenchPage(browser);
    await openNote(page, RUNS_NOTE, "Outro stays.");
    const panel = await panelWith(page, "Repeat");
    // The third of the four copies.
    await panel!
      .locator(".cm-content .cm-line")
      .filter({ hasText: "Repeat" })
      .nth(2)
      .click();
    await expect.poll(() => caretFrom(page, "Repeat")).toBe(2);

    const source = await openTextEditorBeside(page);
    await source
      .locator(".view-line")
      .filter({ hasText: "Repeat" })
      .first()
      .click();
    await page.keyboard.press("ControlOrMeta+Shift+K");
    await expect.poll(() => linesReading(page, "Repeat")).toBe(3);
    await expect.poll(() => caretFrom(page, "Repeat")).toBe(1);
    await page.keyboard.press("ControlOrMeta+s");
    await expect
      .poll(() => readFileSync(file, "utf8"))
      .toBe(RUNS_DELETED + "\r\n");

    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => linesReading(page, "Repeat")).toBe(4);
    await expect.poll(() => caretFrom(page, "Repeat")).toBe(2);
    await page.keyboard.press("ControlOrMeta+s");
    await expect
      .poll(() => readFileSync(file, "utf8"))
      .toBe(RUNS_ORIGINAL + "\r\n");
  } finally {
    await closeBrowser(browser);
  }
});
