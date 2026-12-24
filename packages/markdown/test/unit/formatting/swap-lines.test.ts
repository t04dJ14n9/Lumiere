import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import {
  movesAcrossProperties,
  propertiesKeymap,
} from "../../../src/markdown/move-lines";
import { smartListsOn } from "../../../src/markdown/smart-lists";
import { swapLine } from "../../../src/plugins/formatting/swap-lines";
import { fixture } from "../features/fixture";

// Every expected note is read from Obsidian 1.15.0's swapLineUp and
// swapLineDown (not measured): with Smart lists on, a list item moves with
// the lines under it. "|" is the caret.

function swap(doc: string, step: 1 | -1, smartLists = true): string {
  const caret = doc.indexOf("|");
  let state = EditorState.create({
    doc: doc.replace("|", ""),
    selection: { anchor: caret },
    extensions: [markdownLanguageSupport(), smartListsOn.of(smartLists)],
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;
  assert.equal(swapLine(step)(view), true);
  const head = state.selection.main.head;
  const text = state.doc.toString();
  return `${text.slice(0, head)}|${text.slice(head)}`;
}

test("a list item swaps with its sibling, children and all", () => {
  assert.equal(
    swap("- a|\n\t- a1\n- b\n\t- b1", 1),
    "- b\n\t- b1\n- a|\n\t- a1",
  );
  assert.equal(swap("- a\n- b|\n    - b1", -1), "- b|\n    - b1\n- a");
});

test("numbers stay where they are", () => {
  assert.equal(swap("1. a|\n2. b", 1), "1. b\n2. a|");
  assert.equal(swap("9. a\n10. b|", -1), "9. b|\n10. a");
});

test("an item swaps with one paragraph line, and stops at the note's edge", () => {
  assert.equal(swap("text\n- a|", -1), "- a|\ntext");
  assert.equal(swap("- a|\n- b", -1), "- a|\n- b");
});

test("up past its parent, an item ends the parent's previous sibling", () => {
  assert.equal(swap("- p\n- q\n\t- c|", -1), "- p\n\t- c|\n- q");
  assert.equal(
    swap("1. p\n2. q\n\t1. c|\n\t2. d", -1),
    "1. p\n\t1. c|\n2. q\n\t1. d",
  );
  // No sibling above the parent: nothing moves.
  assert.equal(swap("- q\n\t- c|", -1), "- q\n\t- c|");
});

test("down past its parent's end, an item becomes the next item's first child", () => {
  assert.equal(swap("- p\n\t- c|\n- q\n\t- d", 1), "- p\n- q\n\t- c|\n\t- d");
  assert.equal(swap("- p\n\t- c|\n- q", 1), "- p\n- q\n\t- c|");
  assert.equal(swap("- p\n\t1. c|\n- q", 1), "- p\n- q\n\t1. c|");
  assert.equal(
    swap("- p\n\t3. c|\n- q\n\t1. d", 1),
    "- p\n- q\n\t1. c|\n\t1. d",
  );
});

test("off a list item, or with Smart lists off, single lines move", () => {
  assert.equal(swap("a|\nb", 1), "b\na|");
  assert.equal(swap("- a|\n\t- a1\n- b", 1, false), "\t- a1\n- a|\n- b");
  // A list marker in a code block is no list item.
  assert.equal(swap("```\n- a|\n- b\n```", 1), "```\n- b\n- a|\n```");
});

test("the Smart lists plugin switches list moves on for Swap Line", async () => {
  for (const enabled of [true, false]) {
    const f = fixture();
    await f.configure({
      formatting: { enabled: true, config: {} },
      smartLists: { enabled, config: {} },
    });
    f.view.dispatch({
      changes: {
        from: 0,
        to: f.view.state.doc.length,
        insert: "- a\n\t- a1\n- b",
      },
      selection: { anchor: 1 },
    });
    assert.equal(await f.handlers.get("editor:swap-line-down")!(), true);
    assert.equal(
      f.view.state.doc.toString(),
      enabled ? "- b\n- a\n\t- a1" : "\t- a1\n- a\n- b",
    );
    await f.root.dispose();
  }
});

test("no line moves into or out of the properties, as in Obsidian 1.16.2", () => {
  for (const [doc, step] of [
    ["---\na: 1\n---\n- a|\n- b", -1],
    ["---\na: 1\n---\nte|xt", -1],
    ["---\na: 1\n---\n- a|\n  - child", -1],
    ["---\nlist:\n  - a|\n---\nbody", 1],
    ["---\na: 1|\nb: 2\n---", -1],
    ["---\na: 1\n-|--\nbody", 1],
    ["---\na: 1\n-|--\nbody", -1],
  ] as const) {
    for (const smartLists of [true, false]) {
      assert.equal(swap(doc, step, smartLists), doc, doc);
    }
  }
  // Lines move freely on either side of them.
  assert.equal(swap("---\na: 1\nb|: 2\n---", -1), "---\nb|: 2\na: 1\n---");
  assert.equal(swap("---\n---\n- a|\n- b", 1), "---\n---\n- b\n- a|");
  assert.equal(swap("---\n---\n\n- a|", -1), "---\n---\n- a|\n");
});

test("Alt+Up and Down leave a line that would cross the properties alone", () => {
  const taken = (doc: string, anchor: number, key: string) => {
    const state = EditorState.create({
      doc,
      selection: { anchor },
      extensions: [markdownLanguageSupport()],
    });
    const binding = propertiesKeymap.find((entry) => entry.key === key)!;
    return binding.run!({ state } as EditorView);
  };
  const doc = "---\na: 1\n---\nbody\nmore";
  assert.equal(taken(doc, 13, "Alt-ArrowUp"), true);
  assert.equal(taken(doc, 13, "Alt-ArrowDown"), false);
  assert.equal(taken(doc, 18, "Alt-ArrowUp"), false);
});

test("a selection ending at a line's start leaves that line out", () => {
  const doc = "---\na: 1\nb: 2\n---\ntext";
  const refused = (anchor: number, head: number, step: 1 | -1) =>
    movesAcrossProperties(
      EditorState.create({
        doc,
        selection: { anchor, head },
        extensions: [markdownLanguageSupport()],
      }),
      step,
    );
  const a = doc.indexOf("a:");
  const b = doc.indexOf("b:");
  assert.equal(refused(a, b, 1), false);
  assert.equal(refused(a, b + 1, 1), true);
  assert.equal(refused(a, b, -1), true);
});
