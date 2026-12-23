import test from "node:test";
import assert from "node:assert/strict";
import { markdownParser } from "../../../src/markdown/dialect/parser";
import { OutgoingLinksTree } from "../../../src/plugins/outgoingLinks/tree";
import { memoryVaults, render, uriOf } from "../views/fakes";

test("unlinked mentions parse the active note once, however many notes there are", async (t) => {
  const others = Object.fromEntries(
    Array.from({ length: 20 }, (_, i) => [`Name${i}.md`, ""]),
  );
  const names = Object.keys(others).map((path) => path.slice(0, -3));
  const { vaults } = memoryVaults({
    ...others,
    "Active.md": `Mentions ${names.join(", ")}.`,
  });
  const tree = new OutgoingLinksTree(vaults);
  await tree.setNote(uriOf("Active.md"));
  const parse = t.mock.method(markdownParser, "parse");
  const rows = JSON.stringify(await render(tree));
  assert.ok(rows.includes("Name0") && rows.includes("Name19"));
  assert.ok(parse.mock.callCount() <= 1, `${parse.mock.callCount()} parses`);
});

// The whole-word pattern is tried at every position of the note, which over
// every name of a vault blocks the extension host for seconds.
test("only a name that occurs in the note is matched as a whole word", async (t) => {
  const others = Object.fromEntries(
    Array.from({ length: 20 }, (_, i) => [`Name ${i} (draft).md`, ""]),
  );
  const { vaults } = memoryVaults({
    ...others,
    "Active.md": "Mentions NAME 7 (Draft) only.",
  });
  const tree = new OutgoingLinksTree(vaults);
  await tree.setNote(uriOf("Active.md"));
  const wholeWord = t.mock.method(String.prototype, "matchAll");
  const rows = JSON.stringify(await render(tree));
  assert.ok(rows.includes("Name 7 (draft)"), rows);
  const scans = wholeWord.mock.calls.filter((call) =>
    String(call.arguments[0]).includes("(?<!"),
  );
  assert.equal(scans.length, 1);
});
