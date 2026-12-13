import test from "node:test";
import assert from "node:assert/strict";
import { ChangeSet } from "@codemirror/state";
import { Session } from "../../../src/plugins/document/session";
import { protocol } from "../../../src/plugins/document/protocol";
import type { HostDocument, TextEdit } from "../../../src/shared/host";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";
import { rpcPair } from "../../support/rpc-pair";

/**
 * A session whose host applies a panel's edit only when the test says so: the
 * edit is pending in the session's queue until `accept` is called.
 */
function gatedSession() {
  let text = "note";
  let accept: (() => void) | undefined;
  let applied = false;
  const host = fakeHost({
    hostDocuments: {
      apply(_document: HostDocument, edits: readonly TextEdit[]) {
        return new Promise<boolean>((resolve) => {
          accept = () => {
            if (applied) {
              return;
            }
            applied = true;
            for (const edit of [...edits].reverse()) {
              text =
                text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
            }
            resolve(true);
          };
        });
      },
    },
  });
  const session = new Session(fakeDocument({ getText: () => text }), host);
  const pair = rpcPair();
  session.attach("panel", pair.host);
  pair.client.handle(protocol, "flush", async () => true);
  // A panel's push that the host applies only after `accept`.
  const pushed = pair.client
    .call(protocol, "push", {
      version: 0,
      changes: [ChangeSet.of({ from: 4, insert: "!" }, 4).toJSON()],
    })
    .catch(() => false);
  return {
    session,
    text: () => text,
    accept: () => accept?.(),
    /** Let the host apply the edit, let the panel's push finish, and close. */
    finish: async () => {
      accept?.();
      await pushed;
      await pair.dispose();
    },
    waitForApply: async () => {
      for (let turn = 0; turn < 50 && !accept; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      assert.ok(accept, "the host should have started applying the edit");
    },
  };
}

/** Whether `work` settles within `ms`, without leaving the test waiting. */
async function settlesWithin(work: Promise<unknown>, ms: number) {
  const started = Date.now();
  const outcome = await Promise.race([
    work.then(
      () => "resolved" as const,
      (error: Error) => `rejected: ${error.message}` as const,
    ),
    new Promise<"hung">((resolve) => setTimeout(() => resolve("hung"), ms)),
  ]);
  return { outcome, elapsed: Date.now() - started };
}

test("a native save stops waiting for a host edit at its deadline and does not claim it saved", async () => {
  const gate = gatedSession();
  await gate.waitForApply();

  const { outcome, elapsed } = await settlesWithin(
    gate.session.flush(undefined, Date.now() + 25),
    1000,
  );

  assert.equal(outcome, "resolved");
  assert.ok(elapsed < 200, `flush took ${elapsed} ms for a 25 ms budget`);
  assert.equal(gate.text(), "note", "the pending edit is not on disk yet");
  await gate.finish();
});

test("an explicit save fails at its deadline when the host has not applied the panel's edit", async () => {
  const gate = gatedSession();
  await gate.waitForApply();

  const { outcome, elapsed } = await settlesWithin(
    gate.session.flush("panel", Date.now() + 25),
    1000,
  );

  assert.match(outcome, /^rejected: .*within/);
  assert.ok(elapsed < 200, `flush took ${elapsed} ms for a 25 ms budget`);
  await gate.finish();
});

test("a save after the deadline waits for the host edit once the host accepts it", async () => {
  const gate = gatedSession();
  await gate.waitForApply();
  await gate.session.flush(undefined, Date.now() + 25);

  const second = settlesWithin(
    gate.session.flush(undefined, Date.now() + 1000),
    1000,
  );
  gate.accept();
  const { outcome } = await second;

  assert.equal(outcome, "resolved");
  assert.equal(gate.text(), "note!");
  await gate.finish();
});
