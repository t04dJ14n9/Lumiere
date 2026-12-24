import test from "node:test";
import assert from "node:assert/strict";
import {
  EditorSelection,
  EditorState,
  Text,
  type Transaction,
} from "@codemirror/state";
import { indentUnit } from "@codemirror/language";
import { defaultKeymap } from "@codemirror/commands";
import { smartListsOn } from "../../../src/markdown/smart-lists";
import { indentationKeymap } from "../../../src/plugins/editor/indent-capture";
import { renumberOnEdit } from "../../../src/plugins/smartLists/renumber";

/** `text` with its `|` carets after `key`, numbered as the editor numbers it. */
function press(key: "Tab" | "Shift-Tab" | "Backspace", text: string): string {
  const carets = [...text.matchAll(/\|/gu)].map((match, i) => match.index - i);
  let state = EditorState.create({
    doc: text.replaceAll("|", ""),
    selection: EditorSelection.create(
      carets.map((caret) => EditorSelection.cursor(caret)),
    ),
    extensions: [
      indentUnit.of("\t"),
      EditorState.tabSize.of(4),
      EditorState.allowMultipleSelections.of(true),
      smartListsOn.of(true),
      renumberOnEdit,
    ],
  });
  const target = {
    get state() {
      return state;
    },
    dispatch: (tr: Transaction) => {
      state = tr.state;
    },
  };
  const tab = indentationKeymap.find((binding) => binding.key === "Tab")!;
  if (key === "Tab") {
    tab.run!(target as never);
  } else if (key === "Shift-Tab") {
    tab.shift!(target as never);
  } else {
    defaultKeymap.find((b) => b.key === "Backspace")!.run!(target as never);
  }
  let result = state.doc.toString();
  for (const { head } of [...state.selection.ranges].reverse()) {
    result = result.slice(0, head) + "|" + result.slice(head);
  }
  return result;
}

test("items left behind by one that moves out keep the list's first number", () => {
  for (const [key, before, after] of [
    [
      "Shift-Tab",
      "1. a\n\t1. b|\n\t2. c\n\t3. d\n2. e",
      "1. a\n2. b|\n\t1. c\n\t2. d\n3. e",
    ],
    ["Shift-Tab", "1. a\n\t5. b|\n\t6. c", "1. a\n2. b|\n\t5. c"],
    ["Shift-Tab", "- a\n\t1. b|\n\t2. c", "- a\n1. b|\n\t1. c"],
    [
      "Shift-Tab",
      "1. a\n\t1. b|\n\t2. c|\n\t3. d",
      "1. a\n2. b|\n3. c|\n\t1. d",
    ],
    [
      "Backspace",
      "1. a\n\t|1. b\n\t2. c\n\t3. d",
      "1. a\n|2. b\n\t1. c\n\t2. d",
    ],
  ] as const) {
    assert.equal(press(key, before), after, `${key} ${before}`);
  }
});

test("a list cut by an item that leaves it starts again at its first number", () => {
  for (const [key, before, after] of [
    [
      "Shift-Tab",
      "1. a\n\t1. b\n\t2. |c\n\t3. d",
      "1. a\n\t1. b\n2. |c\n\t1. d",
    ],
    [
      "Shift-Tab",
      "1. a\n\t5. b\n\t6. |c\n\t7. d",
      "1. a\n\t5. b\n2. |c\n\t5. d",
    ],
    // Every item cut off takes it, not only the first.
    [
      "Shift-Tab",
      "1. a\n\t1. b\n\t2. |c\n\t3. d\n\t4. |e\n\t5. f",
      "1. a\n\t1. b\n2. |c\n\t1. d\n3. |e\n\t1. f",
    ],
    [
      "Backspace",
      "1. a\n\t1. b\n\t|2. c\n\t3. d",
      "1. a\n\t1. b\n|2. c\n\t1. d",
    ],
  ] as const) {
    assert.equal(press(key, before), after, `${key} ${before}`);
  }
});

test("moving hundreds of items in or out reads a long list once", (t) => {
  const items = Array.from({ length: 5000 }, (_, i) =>
    i % 10 === 5 ? "1. item|" : "1. item",
  );
  // A plain counter: a mock would record millions of calls when this fails.
  const { line } = Text.prototype;
  let reads = 0;
  Text.prototype.line = function (n) {
    reads++;
    return line.call(this, n);
  };
  t.after(() => {
    Text.prototype.line = line;
  });
  press("Tab", items.join("\n"));
  press("Shift-Tab", `1. a\n\t${items.join("\n\t")}`);
  // Walking the list once per moved item reads millions of lines.
  assert.ok(reads < 200_000, `${reads} line reads`);
});
