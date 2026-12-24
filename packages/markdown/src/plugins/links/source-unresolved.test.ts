import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { withSheetWindow } from "../../../test/support/sheet-window";
import { markdownLanguageSupport } from "../../markdown/dialect";
import { unresolvedLinks } from "./api";
import { sourceUnresolved } from "./source-unresolved";

/** The source spans the extension marks, as their text. */
function marks(doc: string, unresolved: string[]): string[] {
  let texts: string[] = [];
  withSheetWindow((window) => {
    const view = new EditorView({
      parent: window.document.body,
      state: EditorState.create({
        doc,
        extensions: [
          markdownLanguageSupport(),
          unresolvedLinks.init(
            () => new Set(unresolved.map((s) => s.toLowerCase())),
          ),
          sourceUnresolved(),
        ],
      }),
    });
    const spans = view.dom.querySelectorAll(".is-unresolved");
    texts = [...spans].map((span) => span.textContent ?? "");
    view.destroy();
  });
  return texts;
}

test("source marks unresolved wiki, embed, and Markdown links", () => {
  const doc =
    "See [[Missing]] and ![[Gone]] plus [label](Absent.md) and [ok](https://x.test).\n";
  assert.deepEqual(marks(doc, ["missing", "gone", "absent"]), [
    "[[Missing]]",
    "![[Gone]]",
    "[label](Absent.md)",
  ]);
});

test("resolved and external links are not marked", () => {
  const doc = "[[Here]] [site](https://example.com) [local](Here.md)\n";
  assert.deepEqual(marks(doc, ["missing"]), []);
});

test("source marks a colon or literal-percent wikilink from its vault name", () => {
  const doc =
    "[[Meeting: notes]] [[A%2B]] [[Note%20one]] [app](<Meeting: notes>)\n";
  assert.deepEqual(marks(doc, ["meeting: notes", "a%2b", "note%20one"]), [
    "[[Meeting: notes]]",
    "[[A%2B]]",
    "[[Note%20one]]",
  ]);
});
