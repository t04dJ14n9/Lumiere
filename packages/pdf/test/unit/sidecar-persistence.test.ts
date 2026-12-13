import assert from "node:assert/strict";
import { test } from "node:test";
import type { PdfAnnotationFiles } from "../../src/shared/host";
import {
  queueOn,
  replaceIfUnchanged,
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

/** A file that is `text`, and records what was written to it. */
function sidecar(text: string | undefined) {
  const written: Array<string | undefined> = [];
  let current = text;
  const files: PdfAnnotationFiles = {
    read: async () => current,
    write: async (_uri, _sha, next) => {
      written.push(next);
      current = next;
    },
  };
  return { files, written };
}

const CHANGE = { disk: "old", written: "new" };

test("without conditional replacement, a change publishes only if the file still holds what it read", async () => {
  const same = sidecar("old");
  assert.equal(await replaceIfUnchanged(same.files, "u", "s", CHANGE), true);
  assert.deepEqual(same.written, ["new"]);

  const moved = sidecar("someone else's");
  assert.equal(await replaceIfUnchanged(moved.files, "u", "s", CHANGE), false);
  assert.deepEqual(moved.written, []);
});

test("with conditional replacement, the host's answer is the answer", async () => {
  const replaced: Array<{
    disk: string | undefined;
    written: string | undefined;
  }> = [];
  const files: PdfAnnotationFiles = {
    read: async () => {
      throw new Error("not read when replace is there");
    },
    write: async () => {
      throw new Error("not written when replace is there");
    },
    replace: async (_uri, _sha, change) => {
      replaced.push(change);
      return replaced.length === 1;
    },
  };
  assert.equal(await replaceIfUnchanged(files, "u", "s", CHANGE), true);
  assert.equal(await replaceIfUnchanged(files, "u", "s", CHANGE), false);
  assert.deepEqual(replaced, [CHANGE, CHANGE]);
});
