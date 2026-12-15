import { test, expect, chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { paths, readState } from "./state";
import {
  QUICK_INPUT,
  closeBrowser,
  openWorkbench,
  workbenchPage,
} from "./workbench";

const NOTE = [
  "# Title",
  "## Early",
  "Early text.",
  "## Middle",
  "Middle text.",
  "## Late",
  "Late text.",
].join("\n\n");

test("Ctrl/Cmd+Shift+O in a note opens Go to Heading, which lists the note's headings", async () => {
  const note = path.join(paths.workspace, "Note.md");
  const original = readFileSync(note, "utf8");
  writeFileSync(note, NOTE);
  const browser = await chromium.connectOverCDP(readState().webSocket);
  try {
    const page = workbenchPage(browser);
    const editor = await openWorkbench(page);
    await editor.click();
    await page.keyboard.press("ControlOrMeta+Shift+o");
    await expect(page.locator(".quick-input-widget")).toBeVisible();
    await expect(
      page
        .locator(".quick-input-list .monaco-list-row")
        .filter({ hasText: "Middle" })
        .first(),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(QUICK_INPUT)).toBeHidden();
  } finally {
    writeFileSync(note, original);
    await closeBrowser(browser);
  }
});
