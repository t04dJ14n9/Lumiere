import { test, expect, chromium } from "@playwright/test";
import type { Frame, Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { paths, readState } from "./state";
import {
  closeBrowser,
  command,
  markdownOutlinePane,
  openWorkbench,
  showMarkdownOutline,
  workbenchPage,
} from "./workbench";

/**
 * Follow Cursor is on by default: the Markdown Outline selects the heading the
 * caret is in, as the reader moves it, while the Outline is shown in the
 * VSCodian container. Hidden, the view has nothing to follow; shown again, it
 * catches up with the caret.
 */
const NOTE = [
  "# Title",
  "## Early",
  "Early text.",
  "## Middle",
  "Middle text.",
  "## Late",
  "Late text.",
].join("\n\n");

async function editorFrame(page: Page): Promise<Frame> {
  for (const frame of page.frames()) {
    if (await frame.locator(".cm-line").count()) {
      return frame;
    }
  }
  throw new Error("No VSCodian frame");
}

/** The Markdown Outline row of the heading `title`. */
function outlineRow(page: Page, title: string) {
  return markdownOutlinePane(page)
    .locator(".pane-body .monaco-list-row")
    .filter({ has: page.getByText(title, { exact: true }) })
    .first();
}

test("the Markdown Outline follows the caret with the default settings, in the VSCodian container", async () => {
  const note = path.join(paths.workspace, "Note.md");
  const original = readFileSync(note, "utf8");
  writeFileSync(note, NOTE);
  const browser = await chromium.connectOverCDP(readState().webSocket);
  try {
    const page = workbenchPage(browser);
    await openWorkbench(page);
    await showMarkdownOutline(page);
    const frame = await editorFrame(page);

    await frame.locator(".cm-line", { hasText: "Late text." }).click();
    await expect(outlineRow(page, "Late")).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // Hidden, the view is not visible and cannot follow; shown again, it
    // catches up with the caret it missed.
    await command(page, "View: Show Explorer");
    await frame.locator(".cm-line", { hasText: "Early text." }).click();
    await command(page, "View: Show VSCodian");
    await expect(outlineRow(page, "Early")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  } finally {
    writeFileSync(note, original);
    await closeBrowser(browser);
  }
});
