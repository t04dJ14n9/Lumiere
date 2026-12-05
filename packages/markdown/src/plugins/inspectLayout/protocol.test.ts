import test from "node:test";
import assert from "node:assert/strict";
import { ANSWER_TIMEOUT_MS, RESIZE_WAIT_MS, protocol } from "./protocol";

const size = { width: 900, height: 600 };

test("the host asks a size and a change; the webview reports its views opening and closing", () => {
  assert.deepEqual(Object.keys(protocol.requests).sort(), ["change", "size"]);
  assert.deepEqual(Object.keys(protocol.notifications).sort(), [
    "closed",
    "opened",
  ]);
});

test("a size is two finite, non-negative numbers and nothing else", () => {
  const result = protocol.requests.size.result;
  assert.deepEqual(result.parse(size), size);
  for (const bad of [
    undefined,
    {},
    { width: 900 },
    { width: -1, height: 600 },
    { width: Number.NaN, height: 600 },
    { width: "900", height: 600 },
    { width: 900, height: 600, extra: 1 },
    { width: 1e9, height: 600 },
  ]) {
    assert.throws(() => result.parse(bad), Error, JSON.stringify(bad));
  }
});

test("a change names the size to leave and a wait the host chose, within bounds", () => {
  const params = protocol.requests.change.params;
  assert.deepEqual(params.parse({ from: size, waitMs: RESIZE_WAIT_MS }), {
    from: size,
    waitMs: RESIZE_WAIT_MS,
  });
  for (const bad of [
    {},
    { from: size },
    { waitMs: 200 },
    { from: size, waitMs: -1 },
    { from: size, waitMs: 5000 },
    { from: { width: 1 }, waitMs: 200 },
  ]) {
    assert.throws(() => params.parse(bad), Error, JSON.stringify(bad));
  }
});

test("the notifications carry nothing, so a view cannot name a panel or a part", () => {
  assert.deepEqual(protocol.notifications.opened.parse({}), {});
  assert.throws(() => protocol.notifications.opened.parse({ panel: "other" }));
  assert.throws(() => protocol.notifications.closed.parse("closed"));
});

test("the resize wait is short, and the host gives the webview more time to answer", () => {
  assert.equal(RESIZE_WAIT_MS, 200);
  assert.ok(ANSWER_TIMEOUT_MS > RESIZE_WAIT_MS);
});
