import assert from "node:assert/strict";
import { test } from "node:test";
import { HostInbox } from "../../src/shared/host-inbox";
import { parseViewSettings } from "../../src/shared/view-settings";
import {
  createHostReceiver,
  type HostMessageSteps,
} from "../../src/webview/receive-message";

const SHA = "a".repeat(64);

function load(): Record<string, unknown> {
  return {
    type: "load",
    load: 1,
    settings: parseViewSettings({}),
    sha256: SHA,
    data: new ArrayBuffer(4),
  };
}

/** Steps that record what ran, over a real inbox that `begin` retires as the viewer's does. */
function viewer() {
  const calls: string[] = [];
  const inbox = new HostInbox<{ type: string }>();
  const steps: HostMessageSteps = {
    begin: () => {
      calls.push("begin");
      inbox.beginLoad();
    },
    numbered: (number) => calls.push(`numbered ${number}`),
    remember: () => calls.push("remember"),
    open: () => calls.push("open"),
    refuse: (message) => calls.push(`refuse: ${message}`),
    deliver: (message) => {
      calls.push(`deliver ${message.type}`);
      inbox.receive(message);
    },
  };
  return { receive: createHostReceiver(steps), calls, inbox };
}

test("a valid message is delivered, after the checks and not before", () => {
  const { receive, calls } = viewer();
  assert.equal(receive({ type: "goTo", location: { page: 2 } }), true);
  assert.equal(receive({ type: "refocused" }), true);
  assert.equal(
    receive({ type: "pageColors", effective: "dark", setting: "dark" }),
    true,
  );
  assert.deepEqual(calls, [
    "deliver goTo",
    "deliver refocused",
    "deliver pageColors",
  ]);
});

test("an invalid message changes nothing: no step but the report runs, and the queued navigation survives", () => {
  const { receive, calls, inbox } = viewer();
  inbox.receive({ type: "goTo" });
  const generation = inbox.generation;
  assert.equal(receive({ type: "pageColors", effective: "sepia" }), false);
  assert.equal(receive({ type: "refocused", extra: 1 }), true);
  assert.deepEqual(calls, [
    "refuse: The extension sent the viewer a pageColors message that is not readable.",
    "deliver refocused",
  ]);
  assert.equal(inbox.generation, generation);
  const heard: unknown[] = [];
  inbox.listen((message) => heard.push(message), generation);
  assert.deepEqual(
    heard.map((message) => (message as { type: string }).type),
    ["goTo", "refocused"],
  );
});

test("a message type is reported once, however often it arrives invalid", () => {
  const { receive, calls } = viewer();
  for (let attempt = 0; attempt < 5; attempt++) {
    receive({ type: "historyState", back: "yes" });
  }
  receive({ type: "zen", on: "yes" });
  assert.deepEqual(calls, [
    "refuse: The extension sent the viewer a historyState message that is not readable.",
    "refuse: The extension sent the viewer a zen message that is not readable.",
  ]);
});

test("what is not one of the extension's messages is ignored, not reported", () => {
  const { receive, calls } = viewer();
  for (const foreign of [
    undefined,
    null,
    "load",
    7,
    {},
    { type: "unheardOf" },
    { source: "react-devtools-content-script" },
  ]) {
    assert.equal(receive(foreign), false);
  }
  assert.deepEqual(calls, []);
});

test("a load runs its steps in order, and an unreadable one is refused as before", () => {
  const { receive, calls } = viewer();
  assert.equal(receive(load()), true);
  assert.deepEqual(calls, ["begin", "numbered 1", "remember", "open"]);
  calls.length = 0;
  assert.equal(receive({ ...load(), sha256: "short" }), false);
  assert.equal(receive({ ...load(), sha256: "short" }), false);
  assert.deepEqual(calls, [
    "refuse: The PDF data from the extension is not readable.",
    "refuse: The PDF data from the extension is not readable.",
  ]);
});
