import test from "node:test";
import assert from "node:assert/strict";
import { Authority } from "../../../src/shared/document/authority";

function recordedRevisions(count: number): Authority {
  const authority = new Authority("v0");
  for (let n = 1; n <= count; n++) {
    authority.record(`v${n}`);
  }
  return authority;
}

test("compaction keeps the numbering and serves every revision still held", () => {
  const authority = recordedRevisions(100);
  authority.compact(70);
  assert.equal(authority.version, 100);
  assert.equal(authority.since(70).length, 30);
  assert.deepEqual(authority.mapOffsets(70, [0]), [0]);
  assert.throws(() => authority.since(69), /Unknown document revision/);
  assert.throws(
    () => authority.mapOffsets(69, [0]),
    /Unknown document revision/,
  );
});

test("a short run of revisions is kept, since compaction works in batches", () => {
  const authority = recordedRevisions(100);
  authority.compact(10);
  assert.equal(authority.since(0).length, 100);
});

test("compaction never passes the current revision", () => {
  const authority = recordedRevisions(100);
  authority.compact(500);
  assert.equal(authority.version, 100);
  assert.deepEqual(authority.since(100), []);
});
