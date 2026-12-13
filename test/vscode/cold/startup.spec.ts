import { chromium, expect, test } from "@playwright/test";
import type { Frame, Page } from "@playwright/test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { paths, readState } from "../state";
import {
  QUICK_INPUT,
  closeBrowser,
  focusWorkbench,
  workbenchPage,
} from "../workbench";

/** The lines of every log file under `dir`, each prefixed by its file name. */
function logLines(dir: string, file: string): string[] {
  const lines: string[] = [];
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder)) {
      const full = path.join(folder, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (entry === file) {
        lines.push(...readFileSync(full, "utf8").split("\n"));
      }
    }
  };
  walk(dir);
  return lines;
}

/** The extension host's activation records, which name each event that started an extension. */
function extensionHostLines(): string[] {
  return logLines(path.join(paths.userData, "logs"), "exthost.log");
}

/** Lumiere's own activation, as the extension host logged it. */
function lumiereActivations(lines: string[]): string[] {
  return lines.filter((line) =>
    line.includes("_doActivateExtension t04dj14n9.lumiere"),
  );
}

/**
 * Waits until the extension host has run its startup-finished activations:
 * a built-in extension that waits for them has been activated. Only then is
 * the absence of an activation meaningful.
 */
async function waitForExtensionHostStartup(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        extensionHostLines().some((line) =>
          line.includes("'onStartupFinished'"),
        ),
      {
        timeout: 60000,
      },
    )
    .toBe(true);
  await expect(page.locator(".monaco-workbench")).toBeVisible();
}

/** The Lumiere frame of the active editor, once it has loaded. */
async function lumiereEditor(page: Page): Promise<Frame> {
  let found: Frame | undefined;
  await expect
    .poll(
      async () => {
        for (const frame of page.frames()) {
          if (
            await frame
              .getByRole("textbox", { name: "Markdown content" })
              .count()
          ) {
            found = frame;
            return true;
          }
        }
        return false;
      },
      { timeout: 30000 },
    )
    .toBe(true);
  return found!;
}

test("a folder with only README.md does not start Lumiere before a note opens", async () => {
  const browser = await chromium.connectOverCDP(readState().webSocket);
  try {
    const page = workbenchPage(browser);
    await waitForExtensionHostStartup(page);
    expect(lumiereActivations(extensionHostLines())).toEqual([]);
  } finally {
    await closeBrowser(browser);
  }
});

test("Find in Files opens a match from a cold window in Lumiere", async () => {
  const browser = await chromium.connectOverCDP(readState().webSocket);
  try {
    const page = workbenchPage(browser);
    await focusWorkbench(page);
    await page.keyboard.press("ControlOrMeta+Shift+f");
    const query = page.locator(".search-view textarea").first();
    await expect(query).toBeVisible();
    await query.fill("Original line");
    await query.press("Enter");
    const row = page
      .locator(".search-view .monaco-list-row")
      .filter({ hasText: "Original line" })
      .first();
    await expect(row).toBeVisible();
    // The click must be the first thing that starts Lumiere, or a pass proves nothing.
    expect(lumiereActivations(extensionHostLines())).toEqual([]);
    await row.click();
    await lumiereEditor(page);
    await expect
      .poll(() => lumiereActivations(extensionHostLines()).length)
      .toBeGreaterThan(0);
  } finally {
    await closeBrowser(browser);
  }
});

test("Ctrl/Cmd+P opens README.md in Lumiere from a cold window", async () => {
  const browser = await chromium.connectOverCDP(readState().webSocket);
  try {
    const page = workbenchPage(browser);
    await focusWorkbench(page);
    await page.keyboard.press("ControlOrMeta+p");
    await page
      .locator(QUICK_INPUT)
      .fill(path.join(paths.workspace, "README.md"));
    await page.keyboard.press("Enter");
    await lumiereEditor(page);
    expect(lumiereActivations(extensionHostLines()).length).toBeGreaterThan(0);
  } finally {
    await closeBrowser(browser);
  }
});
