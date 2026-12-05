import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { Frame, Page } from "@playwright/test";
import { paths } from "./state";
import {
  closeAllEditors,
  command,
  contextMenu,
  contextMenuLabels,
  expect,
  fitPage,
  openFile,
  pagePoint,
  pdfViewer,
  selectText,
  showPage,
  statusBarEntry,
  test,
} from "./workbench";

/**
 * Host GUI: select text, right-click, Highlight. The highlight is kept in
 * the workspace's annotation file for the PDF's hash, never in the PDF (a
 * vault records that hash); it comes back
 * when the PDF is opened again, and the mark's own context menu deletes it
 * from that file. There is no Annotate button. Synthetic fixtures only.
 *
 * The second test is Save into PDF over a file another program replaced
 * (#980): the viewer must not reload under the confirm or the conflict
 * dialog, and Keep mine must write.
 */
const PDF = "docs/outline.pdf";
const TEXT_MIDLINE = 94;
const SHOT_DIR = path.join(
  paths.repository,
  "test-results",
  "host-gui-annotate-context-menu",
);
const STORE = path.join(paths.workspace, ".lumiere");

test.setTimeout(180_000);

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * An EmbedPDF highlight is a polygon inside the page. On white paper it is
 * multiplied into the page; on dark paper (this window's dark theme follows
 * to it) it has no blend mode, so the blend cannot be what finds it.
 */
function highlightMarks(viewer: Frame): Promise<number> {
  return viewer.evaluate(
    () => document.querySelectorAll(".page polygon").length,
  );
}

async function openFirstPage(page: Page): Promise<Frame> {
  await openFile(page, PDF);
  const viewer = await pdfViewer(page);
  await fitPage(page, viewer);
  await showPage(page, viewer, 1);
  return viewer;
}

type Kept = {
  bundle: { items: { data: { subtype: string; contents?: string } }[] };
};

test("Highlight from the context menu keeps a highlight beside the PDF, and the mark's menu deletes it", async ({
  workbench: page,
}) => {
  mkdirSync(SHOT_DIR, { recursive: true });
  rmSync(STORE, { recursive: true, force: true });
  const pdfPath = path.join(paths.workspace, PDF);
  const pdfHash = sha256(pdfPath);
  const kept = path.join(STORE, "pdf-annotations", `${pdfHash}.json`);
  const evidence: string[] = [`pdf=${PDF}`, `sha256=${pdfHash}`];
  try {
    let viewer = await openFirstPage(page);
    await expect(
      page.locator('.part.statusbar [id$="lumiere.pdf.annotate"]'),
    ).toHaveCount(0);
    const baseline = await highlightMarks(viewer);
    const at = await pagePoint(viewer, 1);
    await selectText(page, viewer, at(74, TEXT_MIDLINE), at(205, TEXT_MIDLINE));
    const offered = await contextMenuLabels(page, at(140, TEXT_MIDLINE));
    // The four text marks side by side, beside Copy Link for Agents; no Add
    // Annotation and no Mark Text submenu.
    expect(offered).toEqual(
      expect.arrayContaining([
        "Copy Link for Agents",
        "Highlight",
        "Underline",
        "Strikeout",
        "Squiggly",
      ]),
    );
    for (const gone of ["Add Annotation…", "Mark Text", "Delete Annotation"]) {
      expect(offered).not.toContain(gone);
    }

    await contextMenu(page, at(140, TEXT_MIDLINE), "Highlight");
    await expect.poll(() => existsSync(kept), { timeout: 20_000 }).toBe(true);
    await expect
      .poll(
        () =>
          (JSON.parse(readFileSync(kept, "utf8")) as Kept).bundle.items.map(
            (item) => item.data.subtype,
          ),
        { timeout: 20_000 },
      )
      .toEqual(["highlight"]);
    expect(sha256(pdfPath)).toBe(pdfHash);
    evidence.push(`kept=${path.relative(paths.workspace, kept)}`);
    await page.screenshot({
      path: path.join(SHOT_DIR, "01-annotation-kept.png"),
      fullPage: true,
    });

    // Opened again, the PDF shows the highlight from the annotation file.
    await closeAllEditors(page);
    viewer = await openFirstPage(page);
    await expect.poll(() => highlightMarks(viewer)).toBeGreaterThan(baseline);

    // The mark's own menu: its note, colour and Delete, not the text actions.
    const again = await pagePoint(viewer, 1);
    const onMark = await contextMenuLabels(page, again(140, TEXT_MIDLINE));
    expect(onMark).toEqual(
      expect.arrayContaining([
        "Edit Note…",
        "Change Color",
        "Delete Annotation",
      ]),
    );
    expect(onMark).not.toContain("Highlight");
    await contextMenu(page, again(140, TEXT_MIDLINE), "Delete Annotation");
    await expect.poll(() => existsSync(kept), { timeout: 20_000 }).toBe(false);
    expect(sha256(pdfPath)).toBe(pdfHash);
    evidence.push("result=PASS");
    await page.screenshot({
      path: path.join(SHOT_DIR, "02-after-delete.png"),
      fullPage: true,
    });
  } finally {
    writeFileSync(
      path.join(SHOT_DIR, "evidence.txt"),
      evidence.join("\n") + "\n",
    );
    await closeAllEditors(page);
    rmSync(STORE, { recursive: true, force: true });
  }
});

const SAVE_SHOT_DIR = path.join(
  paths.repository,
  "test-results",
  "host-gui-save-into-pdf-keep-mine",
);
/** Another PDF of the fixtures, with five pages where outline.pdf has twelve. */
const REPLACEMENT = "five.pdf";
/**
 * How long a reload the viewer must not start would have had to start: the
 * file watcher settles for 150 ms (RELOAD_DELAY_MS), and VS Code delivers the
 * change to the extension first. A reload that does not happen is no state to
 * wait for, so this is the one wait of the spec.
 */
const WATCHER_WINDOW_MS = 1_500;

/** The modal VS Code draws for `showWarningMessage` ("window.dialogStyle": "custom"). */
function modal(page: Page, text: string) {
  return page.locator(".monaco-dialog-box").filter({ hasText: text });
}

test("Keep mine writes the annotated PDF after a disk change during the Save into PDF confirm, and the viewer never reloads under either dialog", async ({
  workbench: page,
}) => {
  mkdirSync(SAVE_SHOT_DIR, { recursive: true });
  rmSync(STORE, { recursive: true, force: true });
  const pdfPath = path.join(paths.workspace, PDF);
  const originalHash = sha256(pdfPath);
  const replacementPath = path.join(paths.fixtures, REPLACEMENT);
  const replacementHash = sha256(replacementPath);
  const kept = path.join(STORE, "pdf-annotations", `${originalHash}.json`);
  const evidence: string[] = [
    `pdf=${PDF}`,
    `original sha256=${originalHash}`,
    `replacement=${REPLACEMENT} sha256=${replacementHash}`,
  ];
  const shot = (name: string) =>
    page.screenshot({ path: path.join(SAVE_SHOT_DIR, name), fullPage: true });
  try {
    const viewer = await openFirstPage(page);
    const baseline = await highlightMarks(viewer);
    const at = await pagePoint(viewer, 1);
    await selectText(page, viewer, at(74, TEXT_MIDLINE), at(205, TEXT_MIDLINE));
    await contextMenu(page, at(140, TEXT_MIDLINE), "Highlight");
    await expect.poll(() => existsSync(kept), { timeout: 20_000 }).toBe(true);
    await expect.poll(() => highlightMarks(viewer)).toBeGreaterThan(baseline);
    const marked = await highlightMarks(viewer);
    await expect(statusBarEntry(page, /^Page 1 \/ 12$/u)).toBeVisible();

    // The confirm opens, and another program replaces the file under it.
    await command(page, "PDF: Save Annotations into This PDF");
    const confirm = modal(page, "Save the annotations into docs/outline.pdf?");
    await expect(confirm).toBeVisible();
    copyFileSync(replacementPath, pdfPath);
    await page.waitForTimeout(WATCHER_WINDOW_MS);
    // Held: the viewer still shows its own PDF and highlight.
    await expect(statusBarEntry(page, /^Page 1 \/ 12$/u)).toBeVisible();
    expect(await highlightMarks(viewer)).toBe(marked);
    await shot("01-confirm-after-disk-change.png");

    // Confirmed, the file is not the one the viewer loaded: the conflict.
    await confirm.getByRole("button", { name: "Save into PDF" }).click();
    const conflict = modal(
      page,
      "This PDF changed on disk while you were saving annotations into it.",
    );
    await expect(conflict).toBeVisible();
    expect(sha256(pdfPath)).toBe(replacementHash);
    await page.waitForTimeout(WATCHER_WINDOW_MS);
    await expect(conflict).toBeVisible();
    await expect(statusBarEntry(page, /^Page 1 \/ 12$/u)).toBeVisible();
    expect(await highlightMarks(viewer)).toBe(marked);
    await shot("02-conflict-keep-mine.png");
    evidence.push("conflict dialog shown with the viewer still on its own PDF");

    // Keep mine: the file becomes the annotated PDF, not the replacement.
    await conflict.getByRole("button", { name: "Keep mine" }).click();
    await expect(conflict).toBeHidden();
    await expect
      .poll(() => sha256(pdfPath), { timeout: 20_000 })
      .not.toBe(replacementHash);
    const writtenHash = sha256(pdfPath);
    expect(writtenHash).not.toBe(originalHash);
    expect(readFileSync(pdfPath).includes("/Highlight")).toBe(true);
    evidence.push(`written sha256=${writtenHash}`);
    await expect(statusBarEntry(page, /^Page 1 \/ 12$/u)).toBeVisible();
    await expect(
      page.locator(".notification-toast.notification-error"),
    ).toHaveCount(0);
    await page.waitForTimeout(WATCHER_WINDOW_MS);
    // Nothing reloaded the viewer over the kept bytes, and the file is still theirs.
    expect(await highlightMarks(viewer)).toBe(marked);
    expect(sha256(pdfPath)).toBe(writtenHash);
    await shot("03-after-keep-mine.png");

    // Opened again with no annotation file, the written PDF is a whole
    // document: its marks are part of it now, drawn into the page.
    await closeAllEditors(page);
    rmSync(STORE, { recursive: true, force: true });
    await openFirstPage(page);
    await expect(statusBarEntry(page, /^Page 1 \/ 12$/u)).toBeVisible();
    await shot("04-reopened-from-the-written-pdf.png");
    evidence.push("result=PASS");
  } finally {
    writeFileSync(
      path.join(SAVE_SHOT_DIR, "evidence.txt"),
      evidence.join("\n") + "\n",
    );
    // A dialog left open by a failure would block closing the editors and
    // hide the failure behind its own timeout.
    const left = page.locator(".monaco-dialog-box");
    if (await left.isVisible()) {
      await page.keyboard.press("Escape");
      await expect(left).toBeHidden();
    }
    await closeAllEditors(page);
    rmSync(STORE, { recursive: true, force: true });
  }
});
