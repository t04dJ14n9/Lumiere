import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

interface ContributedView {
  id: string;
  when?: string;
}

const { contributes } = JSON.parse(readFileSync("package.json", "utf8")) as {
  contributes: {
    views: Record<string, ContributedView[]>;
    viewsContainers: { activitybar: { id: string }[] };
  };
};
const lumiereViews = contributes.views["lumiere"] ?? [];

/** The one view that may stay in the Explorer: a probe that exists only for Cursor's edit prompt. */
const CURSOR_PROBE = "lumiere.markdown.cursorBridge.editPromptProbe";

test("Lumiere's views live in its own activity-bar container, and none is in the Explorer except the Cursor edit-prompt probe", () => {
  const inExplorer = (contributes.views["explorer"] ?? []).map(
    (view) => view.id,
  );
  assert.deepEqual(inExplorer, [CURSOR_PROBE]);
  assert.deepEqual(
    contributes.viewsContainers.activitybar.map((container) => container.id),
    ["lumiere"],
  );
  for (const id of [
    "lumiere.markdown.backlinks",
    "lumiere.markdown.outgoingLinks",
    "lumiere.markdown.outline",
    "lumiere.markdown.tags",
    "lumiere.pdf.bookmarks",
  ]) {
    assert.ok(
      lumiereViews.some((view) => view.id === id),
      `${id} is in the Lumiere container`,
    );
  }
  // The Markdown and PDF outlines are one view, which shows whichever is in front.
  assert.equal(
    lumiereViews.some((view) => view.id === "lumiere.pdf.outline"),
    false,
  );
});

test("a Lumiere view does not come and go with the tab in front", () => {
  for (const view of lumiereViews) {
    assert.doesNotMatch(
      view.when ?? "",
      /activeCustomEditorId|activeEditor|resourceExtname|pdfActive/u,
      `${view.id}'s when clause reads the active editor`,
    );
  }
});
