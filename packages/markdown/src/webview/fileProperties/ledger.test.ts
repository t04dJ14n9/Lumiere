import test from "node:test";
import assert from "node:assert/strict";
import { propertyEditedText } from "../../markdown/properties/edited-text";
import { EditLedger, type Draft, type SentEdit } from "./ledger";

const A = "---\ntitle: a\ncount: 1\n---\n";

/** A ledger whose host answers when the test says, applying as the real one does. */
function ledgerWithHost(texts: Record<number, string>) {
  const sent: SentEdit[] = [];
  const answers: (() => void)[] = [];
  const refused: { token: number; drafts: readonly Draft[] }[] = [];
  let changes = 0;
  const ledger = new EditLedger({
    send: (edit) => {
      sent.push(edit);
      return new Promise((resolve) => {
        answers.push(() => {
          const next = propertyEditedText({
            source: texts[edit.token]!,
            expected: edit.expected,
            operation: edit.operation,
            displayed: edit.displayed,
          });
          if (next !== undefined) {
            texts[edit.token] = next;
          }
          resolve({ applied: next !== undefined, header: texts[edit.token]! });
        });
      });
    },
    changed: () => changes++,
    refused: (token, drafts) => refused.push({ token, drafts }),
  });
  return {
    ledger,
    sent,
    refused,
    changes: () => changes,
    /** The host answers the edit in flight. */
    async answer() {
      answers.shift()!();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

const set = (key: string, value: string) =>
  ({ type: "set", key, value }) as const;
const draft = (key: string, text: string): Draft => ({
  key,
  role: "data-property-input",
  text,
});

test("rapid consecutive edits show at once and go one at a time, each against the frontmatter the host confirmed", async () => {
  const texts: Record<number, string> = { 1: A };
  const host = ledgerWithHost(texts);
  host.ledger.show(1, A);
  assert.equal(host.ledger.edit(A, set("title", "b"), { displayed: [] }), true);
  const shown = host.ledger.source();
  assert.equal(
    host.ledger.edit(shown, set("count", "2"), { displayed: [] }),
    true,
  );
  assert.equal(host.ledger.source(), '---\ntitle: b\ncount: "2"\n---\n');
  assert.equal(host.sent.length, 1);
  assert.equal(host.sent[0]!.expected, A);
  await host.answer();
  assert.equal(host.sent.length, 2);
  assert.equal(host.sent[1]!.expected, texts[1]);
  assert.match(texts[1]!, /title: b/);
  await host.answer();
  assert.equal(host.ledger.source(), texts[1]);
  assert.deepEqual(host.refused, []);
});

test("a refused edit gives back its draft and the drafts queued on top of it, and the view shows the host's text", async () => {
  const texts: Record<number, string> = { 1: A };
  const host = ledgerWithHost(texts);
  host.ledger.show(1, A);
  host.ledger.edit(A, set("title", "mine"), {
    displayed: [],
    draft: draft("title", "mine"),
  });
  host.ledger.edit(host.ledger.source(), set("count", "3"), {
    displayed: [],
    draft: draft("count", "3"),
  });
  // Someone else changed the note first.
  texts[1] = "---\ntitle: theirs\ncount: 1\n---\n";
  host.ledger.external(1, texts[1]);
  assert.match(host.ledger.source(), /title: mine/);
  await host.answer();
  assert.deepEqual(host.refused, [
    { token: 1, drafts: [draft("title", "mine"), draft("count", "3")] },
  ]);
  assert.equal(host.ledger.source(), texts[1]);
  assert.equal(host.sent.length, 1);
});

test("an edit against frontmatter the view no longer shows is refused at once, as the inline sheet's is", () => {
  const host = ledgerWithHost({ 1: A });
  host.ledger.show(1, A);
  host.ledger.edit(A, set("title", "b"), { displayed: [] });
  assert.equal(
    host.ledger.edit(A, set("title", "c"), { displayed: [] }),
    false,
  );
});

test("edits made before a tab switch still go to their note, after which the new note's go", async () => {
  const B = "---\nname: b\n---\n";
  const texts: Record<number, string> = { 1: A, 2: B };
  const host = ledgerWithHost(texts);
  host.ledger.show(1, A);
  host.ledger.edit(A, set("title", "x"), { displayed: [] });
  host.ledger.edit(host.ledger.source(), set("count", "9"), { displayed: [] });
  host.ledger.show(2, B);
  assert.equal(host.ledger.source(), B);
  host.ledger.edit(B, set("name", "c"), { displayed: [] });
  await host.answer();
  await host.answer();
  await host.answer();
  assert.deepEqual(
    host.sent.map((edit) => edit.token),
    [1, 1, 2],
  );
  assert.equal(texts[1], '---\ntitle: x\ncount: "9"\n---\n');
  assert.equal(texts[2], "---\nname: c\n---\n");
});

test("idle waits for every accepted edit's answer", async () => {
  const host = ledgerWithHost({ 1: A });
  host.ledger.show(1, A);
  host.ledger.edit(A, set("title", "b"), { displayed: [] });
  let isIdle = false;
  void host.ledger.idle().then(() => (isIdle = true));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(isIdle, false);
  await host.answer();
  assert.equal(isIdle, true);
});

test("with no note in front, the sheet's edits are refused", () => {
  const host = ledgerWithHost({});
  host.ledger.show(undefined, "");
  assert.equal(host.ledger.edit("", set("a", "b"), { displayed: [] }), false);
  assert.equal(host.sent.length, 0);
});

test("an edit queued behind the one in flight is handed back, not sent, when the note changes elsewhere meanwhile", async () => {
  const texts: Record<number, string> = { 1: A };
  const host = ledgerWithHost(texts);
  host.ledger.show(1, A);
  host.ledger.edit(A, set("count", "2"), { displayed: [] });
  host.ledger.edit(host.ledger.source(), set("title", "mine"), {
    displayed: [],
    draft: draft("title", "mine"),
  });
  // Another editor sets the title while the first edit is in flight.
  texts[1] = "---\ntitle: theirs\ncount: 1\n---\n";
  host.ledger.external(1, texts[1]);
  await host.answer();
  assert.equal(host.sent.length, 1);
  assert.match(texts[1]!, /title: theirs/);
  assert.deepEqual(host.refused, [
    { token: 1, drafts: [draft("title", "mine")] },
  ]);
  assert.equal(host.ledger.source(), texts[1]);
});

test("a note that comes back before its edits are answered shows their answer", async () => {
  const B = "---\nname: b\n---\n";
  const texts: Record<number, string> = { 1: A, 2: B };
  const host = ledgerWithHost(texts);
  host.ledger.show(1, A);
  host.ledger.edit(A, set("title", "new"), { displayed: [] });
  host.ledger.show(2, B);
  host.ledger.show(1, A);
  assert.match(host.ledger.source(), /title: new/);
  await host.answer();
  assert.equal(host.ledger.source(), texts[1]);
  assert.match(texts[1]!, /title: new/);
});
