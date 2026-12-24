import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import { documentTree } from "../../../src/plugins/livePreview/document-tree";
import { inlineDecorations } from "../../../src/plugins/livePreview/inline";
import { inlineRenderers } from "../../../src/plugins/livePreview/registry";
import { wikiLinkRenderer } from "../../../src/plugins/links/webview";

/** The text the line shows with the caret at its end. */
function shown(link: string): string {
  const doc = `${link} end`;
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [documentTree, inlineRenderers.of(wikiLinkRenderer)],
  });
  let text = "";
  let at = 0;
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, to, value) => {
      if (value.point && to > from) {
        text += doc.slice(at, from) + (value.spec.widget ? "<widget>" : "");
        at = to;
      }
    },
  );
  return (text + doc.slice(at)).slice(0, -" end".length);
}

test("Live Preview shows an unaliased link's path as written, as Obsidian does", () => {
  assert.equal(shown("[[Note#Heading]]"), "Note#Heading");
  assert.equal(shown("[[笔记#标题#^abc]]"), "笔记#标题#^abc");
  assert.equal(shown("[[#Local]]"), "Local");
  assert.equal(shown("[[#A#B]]"), "A#B");
  assert.equal(shown("[[Note#Heading|Alias]]"), "Alias");
});
