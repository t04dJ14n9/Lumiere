import test from "node:test";
import assert from "node:assert/strict";
import { ChangeSet } from "@codemirror/state";
import { Session } from "../../../src/plugins/document/session";
import { protocol } from "../../../src/plugins/document/protocol";
import type { HostDocument, TextEdit } from "../../../src/shared/host";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";
import { rpcPair } from "../../support/rpc-pair";

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

test("a queued push keeps its base revision, even when both panels have acknowledged past it", async () => {
  let text = "r0";
  let releaseFirst: (() => void) | undefined;
  let applies = 0;
  const host = fakeHost({
    hostDocuments: {
      apply(_document: HostDocument, edits: readonly TextEdit[]) {
        applies++;
        for (const edit of [...edits].reverse()) {
          text = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
        }
        // The workbench reports the change as it lands.
        session.changed();
        if (applies > 1) {
          return Promise.resolve(true);
        }
        // Panel A's apply stays pending, so panel B's push waits behind it.
        return new Promise<boolean>((resolve) => {
          releaseFirst = () => resolve(true);
        });
      },
    },
  });
  const session = new Session(fakeDocument({ getText: () => text }), host);
  // 63 revisions from external rewrites: the log holds almost a batch.
  for (let n = 1; n <= 63; n++) {
    text = `r${n}`;
    session.changed();
  }
  assert.equal(session.version, 63);

  const a = rpcPair();
  const b = rpcPair();
  session.attach("a", a.host);
  session.attach("b", b.host);
  const pushedA = a.client.call(protocol, "push", {
    version: 63,
    changes: [ChangeSet.of({ from: 0, insert: "A" }, 3).toJSON()],
  });
  await settle();
  assert.equal(session.version, 64, "A's change event is revision 64");

  // B pushed before it applied revision 64, so its push reaches the host
  // before its acknowledgement of 64 (one ordered channel), and waits behind A.
  const pushedB = b.client
    .call(protocol, "push", {
      version: 63,
      changes: [ChangeSet.of({ from: 3, insert: "B" }, 3).toJSON()],
    })
    .then(
      (ok) => ok,
      (error: Error) => `rejected: ${error.message}`,
    );
  await settle();
  a.client.notify(protocol, "ack", { version: 64 });
  b.client.notify(protocol, "ack", { version: 64 });
  await settle();

  releaseFirst?.();
  // Both land: neither push is refused.
  await pushedA;
  await pushedB;
  assert.equal(session.text, "Ar63B");
  await a.dispose();
  await b.dispose();
});
