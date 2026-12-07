import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { replaceLocalAnnotations } from "../../src/host/conditional-annotation-write";

test("simultaneous writers cannot both replace the same observed local file", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "annotation-write-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "marks.json");
  const written = await Promise.all(
    ["a", "b"].map((value) =>
      replaceLocalAnnotations(path, { disk: undefined, written: value }),
    ),
  );
  assert.equal(written.filter(Boolean).length, 1);
  const winner = await readFile(path, "utf8");
  assert.equal(winner, written[0] ? "a" : "b");
  assert.equal(
    await replaceLocalAnnotations(path, { disk: "stale", written: undefined }),
    false,
  );
  assert.deepEqual(await readdir(dir), ["marks.json"]);
  assert.equal(
    await replaceLocalAnnotations(path, { disk: winner, written: undefined }),
    true,
  );
  assert.deepEqual(await readdir(dir), []);
});
