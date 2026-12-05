import test from "node:test";
import assert from "node:assert/strict";
import { rpcPair } from "../../../test/support/rpc-pair";
import { rpcMeter } from "../../plugins/inspectLayout/meter";
import { protocol } from "../../plugins/inspectLayout/protocol";
import { serveViewSize } from "./view-size";
import type { SizedWindow } from "./view-size";

/** A window whose size and resize events the test drives. */
function fakeWindow(width: number, height: number) {
  const listeners = new Set<() => void>();
  const window = {
    innerWidth: width,
    innerHeight: height,
    addEventListener: (_type: string, listener: () => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      listeners.delete(listener);
    },
  };
  return {
    window: window as unknown as SizedWindow,
    /** The size changes without a resize event, as before the listener was added. */
    set(next: { width: number; height: number }) {
      window.innerWidth = next.width;
      window.innerHeight = next.height;
    },
    resize(next: { width: number; height: number }) {
      this.set(next);
      for (const listener of [...listeners]) {
        listener();
      }
    },
    listening: () => listeners.size,
  };
}

function setup(width = 800, height = 600) {
  const pair = rpcPair();
  const screen = fakeWindow(width, height);
  const stop = serveViewSize(pair.client, screen.window);
  return { pair, screen, stop, meter: rpcMeter(pair.host) };
}

test("the webview answers its size", async () => {
  const { pair, meter } = setup(800, 600);
  assert.deepEqual(await meter.size(), { width: 800, height: 600 });
  await pair.dispose();
});

test("a change answers at once when the size already differs from the one named", async () => {
  const { pair, meter, screen } = setup(800, 600);
  screen.set({ width: 1000, height: 600 });
  assert.deepEqual(await meter.change({ width: 800, height: 600 }), {
    width: 1000,
    height: 600,
  });
  assert.equal(screen.listening(), 0);
  await pair.dispose();
});

test("a change waits for the next resize and answers the size it brought", async () => {
  const { pair, meter, screen } = setup(800, 600);
  const answer = meter.change({ width: 800, height: 600 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(screen.listening(), 1);
  screen.resize({ width: 800, height: 850 });
  assert.deepEqual(await answer, { width: 800, height: 850 });
  assert.equal(screen.listening(), 0);
  await pair.dispose();
});

test("a resize that leaves the size as it was does not end the wait early", async () => {
  const { pair, meter, screen } = setup(800, 600);
  const answer = meter.change({ width: 800, height: 600 });
  await new Promise((resolve) => setImmediate(resolve));
  screen.resize({ width: 800, height: 600 });
  screen.resize({ width: 1100, height: 600 });
  assert.deepEqual(await answer, { width: 1100, height: 600 });
  await pair.dispose();
});

test("with no resize, a change answers the same size once the time limit passes", async () => {
  const { pair, meter, screen } = setup(800, 600);
  const started = Date.now();
  assert.deepEqual(await meter.change({ width: 800, height: 600 }), {
    width: 800,
    height: 600,
  });
  const waited = Date.now() - started;
  assert.ok(waited >= 150 && waited < 1000, `waited ${waited} ms`);
  assert.equal(screen.listening(), 0);
  await pair.dispose();
});

test("a webview that does not serve sizes, or is gone, answers nothing", async () => {
  const pair = rpcPair();
  const meter = rpcMeter(pair.host, { timeoutMs: 50 });
  assert.equal(await meter.size(), undefined);
  assert.equal(await meter.change({ width: 1, height: 1 }), undefined);
  await pair.dispose();
  assert.equal(await meter.size(), undefined);
});

test("stopping the service removes its handlers", async () => {
  const { pair, stop, meter } = setup();
  stop();
  const quick = rpcMeter(pair.host, { timeoutMs: 50 });
  assert.equal(await quick.size(), undefined);
  assert.ok(protocol.requests.size);
  void meter;
  await pair.dispose();
});
