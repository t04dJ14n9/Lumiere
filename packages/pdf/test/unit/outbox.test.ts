import { DEFAULT_VIEW_CHOICES } from "../../src/shared/view-settings";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ViewerMessage } from "../../src/shared/messages";
import { createOutbox } from "../../src/webview/outbox";
import { positionFromView } from "../../src/shared/reading-position";

function outbox() {
  const sent: ViewerMessage[] = [];
  const scheduled: (() => void)[] = [];
  const box = createOutbox(
    (message) => sent.push(message),
    (flush) => scheduled.push(flush),
  );
  const frame = (): void => {
    for (const flush of scheduled.splice(0)) {
      flush();
    }
  };
  return { box, sent, scheduled, frame };
}

const view = (page: number) => ({
  ...DEFAULT_VIEW_CHOICES,
  canGoBack: true,
  canGoForward: true,
  top: 0,
  left: 0,
  readingPage: page,
  zoom: 100,
  page,
  pageCount: 9,
  zoomPercent: 100,
  fit: null,
  tool: "text" as const,
});

test("changes in one frame go out as one patch with the latest of each part", () => {
  const { box, sent, scheduled, frame } = outbox();
  box.loaded(1);
  box.report({ view: view(1) });
  box.report({ selection: { selection: null } });
  box.report({ view: view(2) });
  assert.equal(sent.length, 0);
  assert.equal(scheduled.length, 1);
  frame();
  assert.deepEqual(sent, [
    {
      type: "patch",
      version: 1,
      load: 1,
      patch: { view: view(2), selection: { selection: null } },
    },
  ]);
  frame();
  assert.equal(sent.length, 1);
});

test("a pending patch goes out before any other message, so the selection precedes it", () => {
  const { box, sent, frame } = outbox();
  box.loaded(1);
  const selection = {
    kind: "region" as const,
    page: 1,
    rect: [1, 2, 3, 4] as [number, number, number, number],
  };
  box.report({ selection: { selection } });
  box.post({ type: "zen", exit: true });
  assert.deepEqual(
    sent.map((message) => message.type),
    ["patch", "zen"],
  );
  frame();
  assert.equal(sent.length, 2);
});

test("versions count up for the life of the page, and patches carry the load they belong to", () => {
  const { box, sent, frame } = outbox();
  box.loaded(1);
  box.report({ view: view(1) });
  frame();
  box.report({ view: view(3) });
  // The file changed: what was pending is sent first, under the old load.
  box.loaded(2);
  box.report({ outline: [] });
  frame();
  assert.deepEqual(
    sent.map((message) =>
      message.type === "patch" ? [message.version, message.load] : [],
    ),
    [
      [1, 1],
      [2, 1],
      [3, 2],
    ],
  );
});

test("history messages flush view state first and carry the current load generation", () => {
  const position = positionFromView(view(1));
  const { box, sent } = outbox();
  box.loaded(1);
  box.report({ view: view(3) });
  const jump = { type: "historyJump", from: position, to: position } as const;
  box.post({ ...jump, id: 1 });
  box.loaded(2);
  box.post({ ...jump, id: 2 });
  assert.deepEqual(
    sent.map((message) => [
      message.type,
      "load" in message ? message.load : undefined,
    ]),
    [
      ["patch", 1],
      ["historyJump", 1],
      ["historyJump", 2],
    ],
  );
});

test("an oversized sidecar sends a save failure for its load", () => {
  const { box, sent } = outbox();
  box.post({
    type: "annotationStoreSave",
    load: 3,
    sha256: "a".repeat(64),
    save: 1,
    upsert: [],
    remove: [],
    text: "x".repeat(64_000_001),
  });
  assert.equal(sent[0]?.type, "annotationSaveFailed");
  assert.equal(sent[0] && "load" in sent[0] && sent[0].load, 3);
});
