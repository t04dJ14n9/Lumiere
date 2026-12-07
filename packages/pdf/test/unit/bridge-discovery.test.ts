import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import {
  chooseBridge,
  parseBridgeRecord,
  readBridgeRecords,
  type BridgeRecord,
} from "../../src/bridge-stdio/discovery";

const token = "a".repeat(48);
function record(
  pid: number,
  workspaceFolders: string[],
  startedAt = "2026-10-09T10:00:00.000Z",
): BridgeRecord {
  return {
    url: `http://127.0.0.1:${4000 + pid}/mcp`,
    token,
    pid,
    workspaceFolders,
    startedAt,
  };
}
const allAlive = { alive: () => true };

test("no window whose workspace contains the folder is an error, not the newest window", () => {
  const choice = chooseBridge(
    [record(1, ["/work/other"]), record(2, [], "2030-01-01T00:00:00.000Z")],
    { cwd: "/work/project", ...allAlive },
  );
  assert.ok("error" in choice);
  assert.match(
    choice.error,
    /No Lumiere window .*\/work\/project.*trusted workspace/u,
  );
});

test("the window whose workspace contains the folder is chosen", () => {
  const choice = chooseBridge(
    [record(1, ["/work/other"]), record(2, ["/work/project"])],
    { cwd: "/work/project/src", ...allAlive },
  );
  assert.deepEqual(choice, { bridge: record(2, ["/work/project"]) });
});

test("a folder that only shares a prefix is not inside the workspace", () => {
  const choice = chooseBridge([record(1, ["/work/pro"])], {
    cwd: "/work/project",
    ...allAlive,
  });
  assert.ok("error" in choice);
});

test("a folder whose name starts with .. is inside the workspace, not above it", () => {
  const choice = chooseBridge([record(1, ["/work/project"])], {
    cwd: "/work/project/..x",
    ...allAlive,
  });
  assert.deepEqual(choice, { bridge: record(1, ["/work/project"]) });
  // The folder above the workspace is still outside it.
  const parent = chooseBridge([record(1, ["/work/project"])], {
    cwd: "/work",
    ...allAlive,
  });
  assert.ok("error" in parent);
});

test("nested workspaces: the most specific one wins", () => {
  const choice = chooseBridge(
    [record(1, ["/work"]), record(2, ["/work/project"])],
    { cwd: "/work/project/src", ...allAlive },
  );
  assert.deepEqual(choice, { bridge: record(2, ["/work/project"]) });
});

test("focus recency breaks ties for the same folder even if the other window started later", () => {
  const first = parseBridgeRecord({
    ...record(1, ["/work/project"]),
    lastFocusedAt: 500,
  })!;
  const second = parseBridgeRecord({
    ...record(2, ["/work/project"], "2030-01-01T00:00:00.000Z"),
    lastFocusedAt: 100,
  })!;
  assert.deepEqual(
    chooseBridge([second, first], { cwd: "/work/project", ...allAlive }),
    { bridge: first },
  );
});

test("AGENT_PDF_BRIDGE_PID picks a window explicitly, and must name a live one", () => {
  const records = [record(1, ["/work/project"]), record(2, ["/work/project"])];
  assert.deepEqual(
    chooseBridge(records, { cwd: "/elsewhere", pid: "2", ...allAlive }),
    { bridge: records[1] },
  );
  assert.ok(
    "error" in
      chooseBridge(records, { cwd: "/work/project", pid: "3", ...allAlive }),
  );
  assert.ok(
    "error" in
      chooseBridge(records, {
        cwd: "/work/project",
        pid: "2",
        alive: (pid) => pid !== 2,
      }),
  );
});

test("stale records (their process is gone) are ignored", () => {
  const records = [record(1, ["/work/project"]), record(2, ["/work/project"])];
  assert.deepEqual(
    chooseBridge(records, { cwd: "/work/project", alive: (pid) => pid === 1 }),
    { bridge: records[0] },
  );
  assert.ok(
    "error" in
      chooseBridge(records, { cwd: "/work/project", alive: () => false }),
  );
});

test("malformed records and non-loopback endpoints are rejected", () => {
  const good = record(1, ["/work/project"]);
  assert.deepEqual(parseBridgeRecord(good), good);
  for (const bad of [
    null,
    "text",
    { ...good, token: "short" },
    { ...good, pid: -1 },
    { ...good, pid: 1.5 },
    { ...good, workspaceFolders: "x" },
    { ...good, workspaceFolders: ["relative/path"] },
    { ...good, startedAt: 5 },
    { ...good, url: "http://example.com:4001/mcp" },
    { ...good, url: "http://localhost:4001/mcp" },
    { ...good, url: "https://127.0.0.1:4001/mcp" },
    { ...good, url: "http://127.0.0.1/mcp" },
    { ...good, url: "http://127.0.0.1:4001/other" },
    { ...good, url: "http://user:pw@127.0.0.1:4001/mcp" },
    { ...good, url: "http://127.0.0.1:4001/mcp?x=1" },
    { ...good, url: "not a url" },
  ]) {
    assert.equal(parseBridgeRecord(bad), undefined, JSON.stringify(bad));
  }
});

test("a window opened through a link to the folder is the agent's, whichever path each side names", async (t) => {
  const root = realpathSync(
    await mkdtemp(path.join(tmpdir(), "lumiere-link-")),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, "project");
  await mkdir(path.join(project, "src"), { recursive: true });
  const link = path.join(root, "code-project");
  await symlink(project, link);
  // VS Code keeps the path the folder was opened by; process.cwd() is real.
  const opened = chooseBridge([record(1, [link])], {
    cwd: path.join(project, "src"),
    ...allAlive,
  });
  assert.deepEqual(opened, { bridge: record(1, [link]) });
  const started = chooseBridge([record(1, [project])], {
    cwd: path.join(link, "src"),
    ...allAlive,
  });
  assert.deepEqual(started, { bridge: record(1, [project]) });
});

test("the shim reads every well-formed .json in the folder, whatever its name, and nothing else", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lumiere-bridges-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, "a.json"), JSON.stringify(record(1, ["/a"])));
  await writeFile(path.join(dir, "b.json"), JSON.stringify(record(2, ["/b"])));
  await writeFile(path.join(dir, "c.json"), "not json");
  await writeFile(path.join(dir, "d.json"), JSON.stringify({ pid: 3 }));
  await writeFile(path.join(dir, "e.txt"), JSON.stringify(record(4, ["/e"])));
  await writeFile(
    path.join(dir, "f.json.0123456789ab.tmp"),
    JSON.stringify(record(5, ["/f"])),
  );
  assert.deepEqual(
    readBridgeRecords(dir)
      .map((found) => found.pid)
      .sort(),
    [1, 2],
  );
  assert.deepEqual(readBridgeRecords(path.join(dir, "missing")), []);
});

test("the shim finds a bridge's file under the name an earlier version gave it (<port>.json) and the current one", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "lumiere-bridges-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // A window not yet reloaded after an upgrade still writes `<port>.json`.
  await writeFile(
    path.join(dir, "4001.json"),
    JSON.stringify(record(1, ["/work/old"])),
  );
  await writeFile(
    path.join(dir, "4002-2-0123456789ab.json"),
    JSON.stringify(record(2, ["/work/new"])),
  );
  const records = readBridgeRecords(dir);
  for (const [pid, cwd] of [
    [1, "/work/old"],
    [2, "/work/new"],
  ] as const) {
    assert.deepEqual(chooseBridge(records, { cwd, ...allAlive }), {
      bridge: record(pid, [cwd]),
    });
  }
});
