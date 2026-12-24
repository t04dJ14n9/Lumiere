import assert from "node:assert/strict";
import { test } from "node:test";
import {
  queueOn,
  WatchedFile,
} from "../../src/host/viewer/sidecar-persistence";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test("saves under one key run in order, and a failed save does not hold up the next", async () => {
  const queues = new Map<string, Promise<void>>();
  const order: string[] = [];
  const first = queueOn(queues, "a", async () => {
    await tick();
    order.push("first");
    throw new Error("disk full");
  });
  const second = queueOn(queues, "a", async () => {
    order.push("second");
    return 2;
  });
  await assert.rejects(first, /disk full/u);
  assert.equal(await second, 2);
  assert.deepEqual(order, ["first", "second"]);
  await tick();
  assert.equal(queues.size, 0, "a settled queue is forgotten");
});

test("the watched file is held by its key and its watcher is stopped once, when it is let go or replaced", () => {
  const events: string[] = [];
  const watcher = (name: string) => {
    events.push(`start ${name}`);
    return () => events.push(`stop ${name}`);
  };
  const watched = new WatchedFile();
  assert.equal(watched.key, undefined);
  assert.equal(watched.release(), undefined, "nothing held, nothing stopped");
  watched.hold("a", watcher("a"));
  assert.equal(watched.key, "a");
  // A file held over another lets the first go, so no watcher runs on.
  watched.hold("b", watcher("b"));
  assert.deepEqual(events, ["start a", "start b", "stop a"]);
  assert.equal(watched.key, "b");
  // Letting go says which file it was, and is the end of it.
  assert.equal(watched.release(), "b");
  assert.equal(watched.release(), undefined);
  assert.equal(watched.key, undefined);
  assert.deepEqual(events, ["start a", "start b", "stop a", "stop b"]);
});

test("a watcher that stops sees the file already let go", () => {
  const watched = new WatchedFile();
  let seen: string | undefined = "unset";
  watched.hold("a", () => {
    seen = watched.key;
  });
  watched.release();
  assert.equal(seen, undefined, "the stop of a file is not held as it stops");
});
