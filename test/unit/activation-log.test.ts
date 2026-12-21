import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { activationMs } from "../vscode/activation-log";

function scratchLogs(t: TestContext): string {
  const logs = mkdtempSync(path.join(tmpdir(), "activation-"));
  t.after(() => rmSync(logs, { recursive: true, force: true }));
  return logs;
}

test("the activation time comes from the VSCodian output channel's log", (t) => {
  const logs = scratchLogs(t);
  // The layout VS Code writes for the extension host's log channel.
  const channel = path.join(
    logs,
    "20261213T164059",
    "window1",
    "exthost",
    "t04dj14n9.vscodian-editor",
  );
  mkdirSync(channel, { recursive: true });
  writeFileSync(
    path.join(channel, "VSCodian.log"),
    "2026-12-13 16:41:05.587 [info] Activated in 27 ms\n",
  );
  assert.equal(activationMs(logs), 27);
});

test("a profile without the activation line gives no time", (t) => {
  assert.equal(activationMs(scratchLogs(t)), undefined);
});
