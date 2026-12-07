import test from "node:test";
import assert from "node:assert/strict";
import { ChangeSet, Text } from "@codemirror/state";
import {
  hostTextDocument,
  textDocument,
} from "../../../src/shared/document/wire";

const doc = textDocument("one\ntwo\nthree");

test("the host's text is the edit just applied when it reads the same, with no copy built", () => {
  const edited = ChangeSet.of({ from: 3, insert: "!" }, doc.length).apply(doc);
  assert.equal(hostTextDocument("one!\ntwo\nthree", "\n", edited), edited);
});

test("other text, or none expected, is built from the string", () => {
  const edited = ChangeSet.of({ from: 3, insert: "!" }, doc.length).apply(doc);
  const other = hostTextDocument("one?\ntwo\nthree", "\n", edited);
  assert.notEqual(other, edited);
  assert.equal(other.toString(), "one?\ntwo\nthree");
  const same = hostTextDocument("one!\ntwo\nthree", "\n");
  assert.notEqual(same, edited);
  assert.ok(same.eq(edited));
  // The same length, one character different.
  assert.equal(hostTextDocument("one!\ntwo\nthrew", "\n", edited).lines, 3);
  assert.equal(
    hostTextDocument("one!\ntwo\nthrew", "\n", edited).toString(),
    "one!\ntwo\nthrew",
  );
});

test("a note that does not end its lines with a lone line feed is always built from the string", () => {
  const crlf = Text.of(["one", "two"]);
  const built = hostTextDocument("one\r\ntwo", "\r\n", crlf);
  assert.notEqual(built, crlf);
  assert.ok(built.eq(crlf));
  // A carriage return inside a line of the expected text: a string that
  // reads the same splits into more lines.
  const odd = Text.of(["a\rb"]);
  const split = hostTextDocument("a\rb", "\n", odd);
  assert.notEqual(split, odd);
  assert.equal(split.lines, 2);
});
