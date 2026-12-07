import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { Tree } from "@lezer/common";
import { documentTree } from "./document-tree";
import { replaceDocumentTree } from "./api";
import { cachedPersistentNodes, persistentNodesCarry } from "./registry";
import { markdownLanguageSupport, parseMarkdown } from "../../markdown/dialect";

const EMBEDS = new Set(["WikiEmbed", "Image"]);
const doc = Array.from(
  { length: 2000 },
  (_, i) => `Paragraph ${i}.\n\nSee ![[note-${i}]] and ![alt](img-${i}.png).`,
).join("\n\n");

function opened(): EditorState {
  const state = EditorState.create({
    doc,
    extensions: [markdownLanguageSupport(), documentTree, persistentNodesCarry],
  });
  ensureSyntaxTree(state, state.doc.length, 1e9);
  const whole = state.update({
    effects: replaceDocumentTree.of(parseMarkdown(state.doc)),
  }).state;
  cachedPersistentNodes(whole.field(documentTree), EMBEDS);
  return whole;
}

/** Syntax nodes entered by `Tree.iterate` while `run` goes. */
function nodesEntered(run: () => void): number {
  const iterate = Tree.prototype.iterate;
  let entered = 0;
  Tree.prototype.iterate = function (this: Tree, spec) {
    return iterate.call(this, {
      ...spec,
      enter: (node) => {
        entered++;
        return spec.enter(node);
      },
    });
  };
  try {
    run();
  } finally {
    Tree.prototype.iterate = iterate;
  }
  return entered;
}

const described = (state: EditorState) =>
  cachedPersistentNodes(state.field(documentTree), EMBEDS).map(
    ({ name, from, to }) => `${name}@${from}-${to}`,
  );

test("an Enter, a list mark or an edit beside an embed reads again only the blocks it changed", () => {
  const middle = doc.indexOf("note-1000");
  const edits = [
    { from: doc.indexOf("Paragraph 1000.") + 9, insert: "\n" },
    { from: doc.indexOf("See ![[note-1000"), insert: "- " },
    { from: doc.indexOf("and ![alt](img-1000") + 4, insert: "x" },
    { from: middle - 4, to: middle, insert: "" },
  ];
  for (const change of edits) {
    const state = opened();
    let found: string[] = [];
    const entered = nodesEntered(() => {
      found = described(state.update({ changes: change }).state);
    });
    // A walk of the whole tree enters several nodes for each of 6,000 blocks.
    assert.ok(
      entered < 500,
      `${entered} nodes entered for ${JSON.stringify(change)}`,
    );
    assert.deepEqual(
      found,
      cachedPersistentNodes(
        parseMarkdown(state.update({ changes: change }).newDoc),
        EMBEDS,
      ).map(({ name, from, to }) => `${name}@${from}-${to}`),
    );
  }
});

test("replacing the parse with a prefix during an edit drops embeds past that prefix", () => {
  const state = opened();
  const prefix = parseMarkdown(Text.of(["Paragraph 0.x"]));
  const next = state.update({
    changes: { from: "Paragraph 0.".length, insert: "x" },
    effects: replaceDocumentTree.of(prefix),
  }).state;
  assert.deepEqual(described(next), []);
});
