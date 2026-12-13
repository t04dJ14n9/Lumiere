import assert from "node:assert/strict";
import { test } from "node:test";
import { HostInbox } from "../../src/shared/host-inbox";
import { parseViewSettings } from "../../src/shared/view-settings";
import { receiveHostLoad, type LoadSteps } from "../../src/webview/load";

const SHA = "a".repeat(64);
const settings = parseViewSettings({});

function load(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "load",
    load: 1,
    settings,
    sha256: SHA,
    data: new Uint8Array([37, 80, 68, 70]).buffer,
    ...extra,
  };
}

/** Steps that record their order, with `begin` acting on a real inbox as the viewer's does. */
function recordingSteps(inbox: HostInbox<{ type: string }>) {
  const calls: string[] = [];
  const steps: LoadSteps = {
    begin: () => {
      calls.push("begin");
      inbox.beginLoad();
    },
    numbered: (number) => calls.push(`numbered ${number}`),
    remember: () => calls.push("remember"),
    open: () => calls.push("open"),
    refuse: (message) => calls.push(`refuse: ${message}`),
  };
  return { steps, calls };
}

/** An inbox with a navigation message queued for a viewer that has not listened yet. */
function inboxWithQueuedNavigation() {
  const inbox = new HostInbox<{ type: string }>();
  inbox.receive({ type: "goTo" });
  return inbox;
}

test("a load with unreadable data is refused: no step runs but the one error, and the queued navigation survives", () => {
  const inbox = inboxWithQueuedNavigation();
  const generation = inbox.generation;
  const { steps, calls } = recordingSteps(inbox);

  assert.equal(receiveHostLoad(load({ data: "%PDF" }), steps), false);

  assert.deepEqual(calls, [
    "refuse: The PDF data from the extension is not readable.",
  ]);
  assert.equal(inbox.generation, generation);
  const delivered: unknown[] = [];
  inbox.listen((message) => delivered.push(message), generation);
  assert.deepEqual(delivered, [{ type: "goTo" }]);
});

test("each incomplete load is refused the same way", () => {
  const incomplete = [
    load({ load: 0 }),
    load({ sha256: "abc" }),
    load({ settings: undefined }),
    load({ data: undefined }),
  ];
  for (const message of incomplete) {
    const inbox = inboxWithQueuedNavigation();
    const generation = inbox.generation;
    const { steps, calls } = recordingSteps(inbox);
    assert.equal(receiveHostLoad(message, steps), false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.startsWith("refuse:"), true);
    assert.equal(inbox.generation, generation);
  }
});

test("an accepted load starts a new inbox generation and runs its steps in order", () => {
  const inbox = inboxWithQueuedNavigation();
  const generation = inbox.generation;
  const { steps, calls } = recordingSteps(inbox);

  assert.equal(receiveHostLoad(load({ load: 4 }), steps), true);

  assert.deepEqual(calls, ["begin", "numbered 4", "remember", "open"]);
  assert.equal(inbox.generation, generation + 1);
  // The navigation queued for the previous viewer is retired with its generation.
  const delivered: unknown[] = [];
  inbox.listen((message) => delivered.push(message), generation);
  assert.deepEqual(delivered, []);
});
