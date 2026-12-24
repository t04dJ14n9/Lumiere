import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHostMessage } from "../../src/shared/host-message";
import { parseViewerMessage } from "../../src/shared/messages";

const request = {
  type: "noteText",
  requestId: 1,
  path: "papers/a.pdf",
  format: "quote",
} as const;

test("a noteText request is taken only with every field usable", () => {
  assert.deepEqual(parseHostMessage(request), request);
  assert.deepEqual(parseHostMessage({ ...request, color: "red", page: 3 }), {
    ...request,
    color: "red",
    page: 3,
  });
  for (const bad of [
    { requestId: 0 },
    { path: "" },
    { path: "a\n.pdf" },
    { format: "table" },
    { color: "a&b" },
    { color: 3 },
    { page: 0 },
  ]) {
    assert.equal(parseHostMessage({ ...request, ...bad }), undefined);
  }
});

test("the viewer's answer is bounded text, or none", () => {
  const answer = { type: "noteText", requestId: 2, text: "> a\n" };
  assert.deepEqual(parseViewerMessage(answer), answer);
  assert.deepEqual(parseViewerMessage({ type: "noteText", requestId: 2 }), {
    type: "noteText",
    requestId: 2,
  });
  for (const bad of [
    { requestId: 1.5 },
    { text: 4 },
    { text: "x".repeat(500_001) },
  ]) {
    assert.equal(parseViewerMessage({ ...answer, ...bad }), undefined);
  }
});
