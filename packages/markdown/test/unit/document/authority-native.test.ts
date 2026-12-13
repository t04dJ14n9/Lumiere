import test from "node:test";
import assert from "node:assert/strict";
import { ChangeSet } from "@codemirror/state";
import { Authority } from "../../../src/shared/document/authority";

test("native ranges that reproduce the host text are recorded as they are", () => {
  const authority = new Authority("one\ntwo");
  const path = authority.record("one\nTWO", undefined, {
    edits: [{ from: 4, to: 7, insert: "TWO" }],
    eol: "\n",
  });
  assert.equal(path, "native");
  assert.equal(authority.doc.toString(), "one\nTWO");
  assert.deepEqual(authority.since(0).length, 1);
});

test("native ranges that do not reproduce the host text fall back to a diff", () => {
  const authority = new Authority("one\ntwo");
  const path = authority.record("one\nthree", undefined, {
    edits: [{ from: 0, to: 0, insert: "x" }],
    eol: "\n",
  });
  assert.equal(path, "diff");
  assert.equal(authority.doc.toString(), "one\nthree");
});

test("a panel's expected edit wins over native ranges", () => {
  const authority = new Authority("abc");
  const prepared = authority.prepare(
    0,
    [ChangeSet.of({ from: 3, insert: "d" }, 3).toJSON()],
    "panel",
  );
  assert.ok(prepared);
  const path = authority.record(prepared.text, prepared, {
    edits: [{ from: 0, to: 0, insert: "zz" }],
    eol: "\n",
  });
  assert.equal(path, "expected");
  assert.equal(authority.doc.toString(), "abcd");
});

test("a bulk native rewrite keeps every heading where it was for carets", () => {
  const count = 4000;
  const pad = (n: number) => String(n).padStart(5, "0");
  const before = Array.from(
    { length: count },
    (_, n) => `## Heading ${pad(n)}\n- [ ] item ${pad(n)}`,
  ).join("\n");
  const after = before.replaceAll("- [ ]", "- [x]");
  const edits: { from: number; to: number; insert: string }[] = [];
  for (
    let at = before.indexOf("- [ ]");
    at >= 0;
    at = before.indexOf("- [ ]", at + 1)
  ) {
    edits.push({ from: at + 3, to: at + 4, insert: "x" });
  }
  const authority = new Authority(before);
  const path = authority.record(after, undefined, { edits, eol: "\n" });
  assert.equal(path, "native");
  assert.equal(authority.doc.toString(), after);
  const headings = Array.from({ length: count }, (_, n) =>
    before.indexOf(`## Heading ${pad(n)}`),
  );
  const mapped = authority.mapOffsets(0, headings);
  assert.deepEqual([...mapped], headings);
});
