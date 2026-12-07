import { mock, test } from "node:test";
import { Text } from "@codemirror/state";
import assert from "node:assert/strict";
import {
  SourceCoordinates,
  nativeEditOffsets,
} from "../../../src/shared/document/coordinates";

test("source selections and annotation positions round trip across mixed newlines and Unicode", () => {
  const source = "first\r\n你好 🧠\rthird\nlast";
  const positions = new SourceCoordinates(source);
  const from = positions.editor.line(2).from;
  const to = positions.editor.line(2).to;
  assert.equal(
    source.slice(positions.toSource(from), positions.toSource(to)),
    "你好 🧠",
  );
  for (let offset = 0; offset <= positions.editor.length; offset++) {
    assert.equal(positions.toEditor(positions.toSource(offset)), offset);
  }
  assert.equal(positions.toSource(6), 7);
});

test("empty files, bounds and positions inside CRLF separators stay in range", () => {
  const empty = new SourceCoordinates("");
  assert.equal(empty.toSource(100), 0);
  assert.equal(empty.toEditor(-1), 0);
  const positions = new SourceCoordinates("one\r\ntwo");
  assert.equal(positions.toEditor(4), 3);
  assert.equal(positions.toEditor(5), 4);
  assert.equal(positions.toSource(100), 8);
});

test("a note without a carriage return maps every offset to itself, clamped, as the line index would", () => {
  for (const source of ["", "one", "one\ntwo\n", "你好 🧠\n\nthird\nlast"]) {
    const positions = new SourceCoordinates(source);
    for (let offset = -3; offset <= source.length + 3; offset++) {
      const inRange = Math.max(0, Math.min(offset, source.length));
      assert.equal(positions.toSource(offset), inRange);
      assert.equal(positions.toEditor(offset), inRange);
    }
    assert.equal(positions.editor.toString(), source);
  }
});

test("mapping offsets of a note without a carriage return builds no line index", () => {
  const build = mock.method(Text, "of");
  try {
    const positions = new SourceCoordinates("one\ntwo\nthree");
    assert.equal(positions.toSource(5), 5);
    assert.equal(positions.toEditor(5), 5);
    assert.equal(build.mock.callCount(), 0);
    // It is built when something asks for it, once.
    assert.equal(positions.editor.lines, 3);
    assert.equal(positions.editor, positions.editor);
    assert.equal(build.mock.callCount(), 1);
  } finally {
    build.mock.restore();
  }
});

test("native LF edits need no buffer read and CRLF edits share one mapping", () => {
  const getText = mock.fn(() => "a\r\nb");
  const lf = nativeEditOffsets({ eol: "\n", getText });
  assert.equal(lf(2), 2);
  assert.equal(getText.mock.callCount(), 0);
  const crlf = nativeEditOffsets({ eol: "\r\n", getText });
  assert.equal(crlf(2), 3);
  assert.equal(crlf(3), 4);
  assert.equal(getText.mock.callCount(), 1);
});
