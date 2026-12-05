import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createRoot } from "@workshop/core";
import { rpcPair } from "../../../test/support/rpc-pair";
import { announceInspectView } from "../../webview/ui/inspect-view";
import { inspectLayoutWebview } from "./webview";
import { protocol } from "./protocol";

const GLOBALS = ["document", "window", "CustomEvent"] as const;

async function inNote(
  run: (note: {
    announce: () => () => void;
    told: string[];
    meter: () => Promise<unknown>;
  }) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM("<!doctype html><body></body>", {
    pretendToBeVisual: true,
  });
  const globals = globalThis as Record<string, unknown>;
  const previous = GLOBALS.map((name) => globals[name]);
  for (const name of GLOBALS) {
    globals[name] =
      name === "window" ? dom.window : (dom.window as never)[name];
  }
  const pair = rpcPair();
  const told: string[] = [];
  pair.host.on(protocol, "opened", () => {
    told.push("opened");
  });
  pair.host.on(protocol, "closed", () => {
    told.push("closed");
  });
  const root = createRoot();
  root.provide("rpc", pair.client);
  root.plugin(inspectLayoutWebview);
  await root.settled();
  try {
    await run({
      announce: () => announceInspectView({}),
      told,
      meter: () => pair.host.call(protocol, "size", {}),
    });
  } finally {
    await root.dispose();
    await pair.dispose();
    GLOBALS.forEach((name, index) => {
      globals[name] = previous[index];
    });
  }
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

test("the note tells the host when its first Inspect view opens and its last one closes", async () => {
  await inNote(async ({ announce, told }) => {
    const first = announce();
    await flush();
    assert.deepEqual(told, ["opened"]);
    const second = announce();
    await flush();
    assert.deepEqual(told, ["opened"], "a second view says nothing new");
    first();
    await flush();
    assert.deepEqual(told, ["opened"], "one is still open");
    second();
    await flush();
    assert.deepEqual(told, ["opened", "closed"]);
  });
});

test("a finish that is announced twice counts once", async () => {
  await inNote(async ({ announce, told }) => {
    const finish = announce();
    finish();
    finish();
    await flush();
    assert.deepEqual(told, ["opened", "closed"]);
  });
});

test("the note answers the host's question about its size", async () => {
  await inNote(async ({ meter }) => {
    const size = (await meter()) as { width: number; height: number };
    assert.equal(typeof size.width, "number");
    assert.equal(typeof size.height, "number");
  });
});

test("nothing is sent until a view opens", async () => {
  await inNote(async ({ told }) => {
    await flush();
    assert.deepEqual(told, []);
  });
});
