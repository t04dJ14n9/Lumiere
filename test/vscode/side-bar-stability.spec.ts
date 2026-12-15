import { test, expect, chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { paths, readState } from "./state";
import {
  QUICK_INPUT,
  closeEditorGroups,
  command,
  focusWorkbench,
  leaveClean,
  openWorkbench,
  workbenchPage,
} from "./workbench";

/**
 * The side bar belongs to the reader: switching between a note, a PDF and a
 * code file, or opening a note from Search, never changes which container is
 * shown, and the Explorer's sections never come and go with the tab in front.
 * Lumiere's views live in the Lumiere container, which is always there.
 */

const PDF = "outline.pdf";
const CODE = "code.ts";
/** A note only Search finds, so its first match is the note it opens. */
const FOUND = "Found by Search.md";
const SEARCH_TEXT = "needle in the haystack";
/** Lumiere's views as the side bar titles them. */
const LUMIERE_VIEWS = [
  "Outline",
  "Backlinks",
  "Forward Links",
  "Tags",
  "PDF Bookmarks",
];
/** How long a state is watched: the longest delay Lumiere once put before a side bar change is 120 ms. */
const WATCH_MS = 1000;

interface SideBar {
  /** The title of the container the primary side bar shows. */
  container: string | null;
  /** The titles of its sections, top to bottom. */
  sections: string[];
}

/** What the primary side bar shows right now. */
function readSideBar(page: Page): Promise<SideBar> {
  return page.evaluate(() => {
    const shown = (element: Element) =>
      (element as HTMLElement).checkVisibility();
    const title = document.querySelector(".part.sidebar .title-label h2");
    return {
      container: title?.textContent?.trim() ?? null,
      sections: [...document.querySelectorAll(".part.sidebar .pane-header")]
        .filter(shown)
        .map(
          (header) =>
            header.querySelector(".title")?.textContent?.trim() ??
            header.textContent?.trim() ??
            "",
        ),
    };
  });
}

/**
 * Every distinct state the side bar passes through while a tab change settles.
 * A change that waits on a timer (the PDF side's restore did) shows up in it.
 */
async function watchSideBar(page: Page): Promise<SideBar[]> {
  const seen: SideBar[] = [];
  const end = Date.now() + WATCH_MS;
  do {
    const state = await readSideBar(page);
    if (JSON.stringify(seen.at(-1)) !== JSON.stringify(state)) {
      seen.push(state);
    }
    await page.waitForTimeout(50);
  } while (Date.now() < end);
  return seen;
}

/** Opens a file of the workspace the way a reader does: Quick Open, its path, Enter. */
async function quickOpen(page: Page, file: string): Promise<void> {
  const row = page
    .locator(".quick-input-list .monaco-list-row")
    .filter({ hasText: path.basename(file) })
    .first();
  await expect(async () => {
    if (!(await page.locator(QUICK_INPUT).isVisible())) {
      await page.keyboard.press("ControlOrMeta+p");
    }
    await page
      .locator(QUICK_INPUT)
      .fill(path.join(paths.workspace, file), { timeout: 3000 });
    await expect(row).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15000 });
  await page.keyboard.press("Enter");
  await showTab(page, file);
}

/** Brings an open tab to the front by clicking it, as a reader does. */
async function showTab(page: Page, file: string): Promise<void> {
  const tab = page
    .locator(".tabs-container .tab")
    .filter({ hasText: path.basename(file) });
  await expect(tab).toBeVisible();
  await tab.click();
  await expect(tab).toHaveClass(/\bactive\b/);
}

/** Searches the workspace for `text` and opens its first match, as a reader does. */
async function openMatchFromSearch(page: Page, text: string): Promise<void> {
  await command(page, "View: Show Search");
  const box = page.locator(".part.sidebar .search-widget textarea").first();
  await box.fill(text);
  await box.press("Enter");
  const match = page.locator(".part.sidebar .search-view .monaco-list-row", {
    hasText: text,
  });
  await expect(match.first()).toBeVisible();
  await match.first().click();
}

/** Writes the fixtures a spec opens: a PDF with an outline, and a code file. */
async function writeFixtures(): Promise<void> {
  const fixtures = pathToFileURL(
    path.join(
      paths.repository,
      "packages",
      "pdf",
      "test",
      "fixtures",
      "make-fixtures.mjs",
    ),
  ).href;
  // Playwright cannot load the fixture module statically (an ES module that
  // reads import.meta), as the PDF browser specs note.
  const { outlinePdf } = (await import(fixtures)) as {
    outlinePdf: () => Buffer;
  };
  writeFileSync(path.join(paths.workspace, PDF), outlinePdf());
  writeFileSync(path.join(paths.workspace, CODE), "export const one = 1;\n");
  writeFileSync(
    path.join(paths.workspace, FOUND),
    `# Found\n\nA ${SEARCH_TEXT}.\n`,
  );
}

function removeFixtures(): void {
  for (const file of [PDF, CODE, FOUND]) {
    rmSync(path.join(paths.workspace, file), { force: true });
  }
}

/** The note, then a PDF, a code file and the note again: the tabs a reader flips between. */
async function flipTabs(
  page: Page,
  observe: (tab: string) => Promise<void>,
): Promise<void> {
  await observe("note");
  await quickOpen(page, PDF);
  await observe("PDF");
  await quickOpen(page, CODE);
  await observe("code file");
  await showTab(page, "Note.md");
  await observe("note again");
}

/** The containers the side bar showed while a change settled, in order, without repeats. */
async function watchContainers(page: Page): Promise<(string | null)[]> {
  const containers: (string | null)[] = [];
  for (const state of await watchSideBar(page)) {
    if (containers.at(-1) !== state.container) {
      containers.push(state.container);
    }
  }
  return containers;
}

/**
 * Opens the named sections of the side bar that are collapsed, as a reader who
 * uses them does: VS Code starts an extension's view collapsed in the Explorer,
 * remembers a section the reader collapsed (another spec may have), and a
 * collapsed one is neither on screen nor reacting. A section the side bar does
 * not list is skipped.
 */
async function expandSections(page: Page, views: string[]): Promise<void> {
  for (const view of views) {
    const header = page
      .locator(".part.sidebar .pane-header")
      .filter({ has: page.locator(".title", { hasText: view }) });
    if (
      (await header.count()) > 0 &&
      (await header.first().getAttribute("aria-expanded")) === "false"
    ) {
      await header.first().click();
    }
  }
}

/** What a Lumiere section of the side bar says: its rows, or what it waits for. */
async function expectSectionShows(
  page: Page,
  title: string,
  text: string,
): Promise<void> {
  const section = page.locator(".part.sidebar .pane").filter({
    has: page.locator(".pane-header").getByText(title, { exact: true }),
  });
  await expect(section).toContainText(text);
}

/** Every Lumiere section is either filled or says what it waits for; none is blank. */
async function expectSectionsNotBlank(page: Page, tab: string): Promise<void> {
  const noPdf = tab !== "PDF";
  await expectSectionShows(
    page,
    "PDF Bookmarks",
    noPdf ? "Open a PDF to see its bookmarks." : "No bookmarks yet.",
  );
  // One Outline section: a note's headings, a PDF's bookmarks, or what it waits for.
  const isNote = tab === "note" || tab === "note again";
  const outlineText = isNote
    ? "Native Markdown"
    : noPdf
      ? "Open a note or PDF in Lumiere to see its outline."
      : "Part One";
  await expectSectionShows(page, "Outline", outlineText);
}

test.describe("the side bar stays where the reader put it", () => {
  test.beforeAll(writeFixtures);
  test.afterAll(removeFixtures);

  test("the Explorer lists the same sections for a note, a PDF and a code file", async () => {
    const browser = await chromium.connectOverCDP(readState().webSocket);
    try {
      const page = workbenchPage(browser);
      await openWorkbench(page);
      await command(page, "View: Show Explorer");
      const seen: Record<string, SideBar[]> = {};
      await flipTabs(page, async (tab) => {
        seen[tab] = await watchSideBar(page);
      });
      const first = seen.note?.[0];
      // One state in every tab, throughout: the Explorer, with the same sections.
      expect(seen).toEqual({
        note: [first],
        PDF: [first],
        "code file": [first],
        "note again": [first],
      });
      expect(first?.container).toBe("Explorer");
      // Lumiere adds none, and VS Code's own Outline is never taken away. The
      // Lumiere Outline shares its title with that native view, so it is not
      // checked here: the native Outline is the one the Explorer lists.
      for (const view of LUMIERE_VIEWS.filter((name) => name !== "Outline")) {
        expect(first?.sections).not.toContain(view);
      }
      expect(first?.sections).toContain("Outline");
    } finally {
      await leaveClean(browser);
    }
  });

  test("another container stays shown as tabs change, and a note opened from Search leaves Search shown", async () => {
    const browser = await chromium.connectOverCDP(readState().webSocket);
    try {
      const page = workbenchPage(browser);
      await focusWorkbench(page);
      await closeEditorGroups(page);
      await openMatchFromSearch(page, SEARCH_TEXT);
      await expect(
        page.locator(".tabs-container .tab").filter({ hasText: FOUND }),
      ).toBeVisible();
      expect(await watchContainers(page)).toEqual(["Search"]);

      // The PDF is opened with the Explorer showing, then the reader chooses
      // Search: leaving the PDF must not bring the Explorer back over it.
      await command(page, "View: Show Explorer");
      await quickOpen(page, PDF);
      await expandSections(page, LUMIERE_VIEWS);
      await command(page, "View: Show Search");
      await quickOpen(page, CODE);
      expect(await watchContainers(page)).toEqual(["Search"]);
      await showTab(page, FOUND);
      expect(await watchContainers(page)).toEqual(["Search"]);
    } finally {
      await leaveClean(browser);
    }
  });

  test("the Lumiere container holds Lumiere's views whichever tab is in front", async () => {
    const browser = await chromium.connectOverCDP(readState().webSocket);
    try {
      const page = workbenchPage(browser);
      await openWorkbench(page);
      await command(page, "View: Show Lumiere");
      const sections = ["Outline", "PDF Bookmarks"];
      // Wait for the headers before checking which sections a previous spec collapsed.
      for (const title of sections) {
        await expect(
          page
            .locator(".part.sidebar .pane-header")
            .getByText(title, { exact: true }),
        ).toBeVisible();
      }
      await expandSections(page, sections);
      const seen: Record<string, SideBar[]> = {};
      await flipTabs(page, async (tab) => {
        seen[tab] = await watchSideBar(page);
        await expectSectionsNotBlank(page, tab);
      });
      const first = seen.note?.[0];
      expect(seen).toEqual({
        note: [first],
        PDF: [first],
        "code file": [first],
        "note again": [first],
      });
      expect(first?.container).toBe("Lumiere");
      for (const view of sections) {
        expect(first?.sections).toContain(view);
      }
    } finally {
      await leaveClean(browser);
    }
  });
});
