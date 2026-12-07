import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
  utimes,
} from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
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

test("a BOM-prefixed local sidecar can be replaced using its decoded text", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "annotation-bom-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "marks.json");
  await writeFile(path, "\uFEFFold");
  assert.equal(
    await replaceLocalAnnotations(path, { disk: "old", written: "new" }),
    true,
  );
  assert.equal(await readFile(path, "utf8"), "new");
});

test("an abandoned empty lock from an earlier host cannot permanently prevent saving", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "annotation-orphan-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "marks.json");
  await writeFile(path + ".lock", "");
  await utimes(path + ".lock", new Date(0), new Date(0));
  for (let i = 0; i < 2; i++) {
    if (
      await replaceLocalAnnotations(path, {
        disk: undefined,
        written: "recovered",
      })
    ) {
      break;
    }
  }
  assert.equal(await readFile(path, "utf8"), "recovered");
});

for (const [scenario, pid, host, age, recover] of [
  ["dead process on this host", 2147483647, hostname(), 0, true],
  ["expired lease on another host", process.pid, "other-host", 120_000, true],
  ["live process on this host", process.pid, hostname(), 0, false],
  ["unexpired lease on another host", 2147483647, "other-host", 0, false],
] as const) {
  test(`local writer checks the lock owner: ${scenario}`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "annotation-owner-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const path = join(dir, "marks.json");
    const lock = path + ".lock";
    const owner = [
      Date.now() - age,
      pid,
      Buffer.from(host).toString("hex"),
      randomUUID(),
    ].join("-");
    await mkdir(join(lock, owner), { recursive: true });
    await writeFile(join(lock, ".DS_Store"), "");
    const change = { disk: undefined, written: "mine" };
    assert.equal(await replaceLocalAnnotations(path, change), false);
    assert.equal(await replaceLocalAnnotations(path, change), recover);
    if (recover) {
      assert.equal(await readFile(path, "utf8"), "mine");
    } else {
      assert.ok((await readdir(lock)).includes(owner));
    }
  });
}
