import test from "node:test";
import assert from "node:assert/strict";
import { Text } from "@codemirror/state";
import { editorChanges } from "../../../src/shared/document/native-edits";

const editorText = (text: string) => Text.of(text.split("\n"));

test("LF native ranges apply as editor offsets, each edit diffed on its own", () => {
  const pre = editorText("one\ntwo\nthree");
  const changes = editorChanges(
    pre,
    [
      { from: 0, to: 3, insert: "ONE" },
      { from: 8, to: 8, insert: "!" },
    ],
    "\n",
  );
  assert.ok(changes);
  assert.equal(changes.apply(pre).toString(), "ONE\ntwo\n!three");
  const hunks: [number, number, string][] = [];
  changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    hunks.push([from, to, inserted.toString()]);
  });
  assert.deepEqual(hunks, [
    [0, 3, "ONE"],
    [8, 8, "!"],
  ]);
});

test("CRLF native ranges count the CR of each line break in source offsets", () => {
  const pre = editorText("a\nb\nc");
  // Source "a\r\nb\r\nc": offset 3 starts "b".
  const insert = editorChanges(
    pre,
    [{ from: 3, to: 3, insert: "X\r\n" }],
    "\r\n",
  );
  assert.equal(insert?.apply(pre).toString(), "a\nX\nb\nc");
  // Source offsets 1..4 are "\r\nb": the editor's "\nb".
  const remove = editorChanges(pre, [{ from: 1, to: 4, insert: "" }], "\r\n");
  assert.equal(remove?.apply(pre).toString(), "a\nc");
});

test("native ranges given in reverse document order are accepted", () => {
  // "abc\ndef": the edits replace "a" and "e".
  const pre = editorText("abc\ndef");
  const changes = editorChanges(
    pre,
    [
      { from: 5, to: 6, insert: "F" },
      { from: 0, to: 1, insert: "A" },
    ],
    "\n",
  );
  assert.equal(changes?.apply(pre).toString(), "Abc\ndFf");
});

test("overlapping or inverted native ranges are refused", () => {
  const pre = editorText("abcdef");
  assert.equal(
    editorChanges(
      pre,
      [
        { from: 0, to: 3, insert: "" },
        { from: 2, to: 4, insert: "" },
      ],
      "\n",
    ),
    undefined,
  );
});
