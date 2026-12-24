/** The two messages of the card on a highlight, each way checked. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHostMessage } from "../../src/shared/host-message";
import { parseViewerMessage } from "../../src/shared/messages";

const ASK = {
  type: "previewNote",
  requestId: 1,
  noteUri: "file:///v/n.md",
  linkOffset: 0,
};
const ANSWER = {
  type: "notePreview",
  requestId: 1,
  text: "a [b](c.pdf)",
  offset: 2,
  atStart: true,
};

test("the viewer asks for one link's text", () => {
  assert.deepEqual(parseViewerMessage({ ...ASK, extra: 1 }), ASK);
  for (const bad of [
    { requestId: 0 },
    { requestId: 1.5 },
    { noteUri: "" },
    { noteUri: "x".repeat(9_000) },
    { linkOffset: -1 },
  ]) {
    assert.equal(parseViewerMessage({ ...ASK, ...bad }), undefined);
  }
});

test("the extension answers with a bounded window", () => {
  assert.deepEqual(parseHostMessage({ ...ANSWER, extra: 1 }), ANSWER);
  for (const bad of [
    { requestId: 0 },
    { text: 1 },
    { text: "x".repeat(8_001) },
    { offset: -1 },
    { offset: 13 },
    { atStart: "yes" },
  ]) {
    assert.equal(parseHostMessage({ ...ANSWER, ...bad }), undefined);
  }
});
