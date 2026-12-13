import test from "node:test";
import assert from "node:assert/strict";
import { Text } from "@codemirror/state";
import { Session } from "../../../src/plugins/document/session";
import type { RecordPath } from "../../../src/shared/document/authority";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";

type Internals = {
  authority: { record: (...args: unknown[]) => RecordPath };
};

/** Session records VS Code's ranges, and reports which way each one went. */
function recordingSession(text: () => string, eol: "\n" | "\r\n") {
  const doc = fakeDocument({ getText: text, eol, isDirty: false });
  const session = new Session(doc, fakeHost());
  const paths: RecordPath[] = [];
  const authority = (session as unknown as Internals).authority;
  const record = authority.record.bind(authority);
  authority.record = (...args: unknown[]) => {
    const path = record(...args);
    paths.push(path);
    return path;
  };
  return { session, paths };
}

test("CRLF note: two ranges from one external edit are recorded as they came", () => {
  let text = "a\r\nb\r\nc";
  const { session, paths } = recordingSession(() => text, "\r\n");
  assert.equal(session.text, "a\nb\nc");
  // "a\r\nb\r\nc" -> "a\r\nB\r\nc\r\nd": "b" to "B", and "\r\nd" appended.
  text = "a\r\nB\r\nc\r\nd";
  session.changed([
    { from: 3, to: 4, insert: "B" },
    { from: 7, to: 7, insert: "\r\nd" },
  ]);
  assert.deepEqual(paths, ["native"]);
  assert.equal(session.text, "a\nB\nc\nd");
  assert.equal(session.version, 1);
});

test("a rewrite whose ranges do not match the host text is diffed", () => {
  let text = "one\ntwo";
  const { session, paths } = recordingSession(() => text, "\n");
  text = "one\nthree";
  session.changed([{ from: 0, to: 0, insert: "x" }]);
  assert.deepEqual(paths, ["diff"]);
  assert.equal(session.text, "one\nthree");
});

test("a reload without ranges is diffed", () => {
  let text = "one\ntwo";
  const { session, paths } = recordingSession(() => text, "\n");
  text = "reloaded";
  session.changed();
  assert.deepEqual(paths, ["diff"]);
  assert.equal(session.text, Text.of(["reloaded"]).toString());
});
