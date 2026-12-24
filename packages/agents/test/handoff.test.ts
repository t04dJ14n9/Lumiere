import test from "node:test";
import assert from "node:assert/strict";
import {
  blockquote,
  fileUriOfPath,
  mention,
  noteLocation,
  notePayload,
  copiedNotePayload,
  MAX_QUOTED_LENGTH,
  noteReference,
} from "../src/handoff";

test("a local note outside the workspace is named by its plain absolute path", () => {
  assert.equal(
    noteLocation("file:///notes/%E8%B5%A0%E7%A4%BC/a%EF%BC%881%EF%BC%89.md"),
    "/notes/赠礼/a（1）.md",
  );
  assert.equal(noteLocation("file:///vault/A.md"), "/vault/A.md");
});

test("spaces stay as they are, not percent-encoded, so agents read the path as written", () => {
  const uri =
    "file:///vault/projects/AI%20%E6%B4%BB%E5%8A%A8/BCS%2041350%20%E4%BF%AE%E5%A4%8D.md";
  assert.equal(noteLocation(uri), "/vault/projects/AI 活动/BCS 41350 修复.md");
  assert.equal(fileUriOfPath(noteLocation(uri)), uri);
  assert.equal(noteLocation("file:///My%20Notes/a.md"), "/My Notes/a.md");
});

test("a location a plain path would not name unambiguously keeps its URI", () => {
  for (const uri of [
    "file:///a%09b.md",
    "file:///a%23b.md",
    "file:///100%25.md",
    "file:///a%0Ab.md",
    "file:///C:/notes/a.md",
    "file://server/share/a.md",
    "vscode-remote://ssh-remote+dev/notes/a.md",
    "untitled:Untitled-1",
  ]) {
    assert.equal(noteLocation(uri), uri);
  }
});

test("a plain path reads back as the same file URI", () => {
  const uri = "file:///notes/%E8%B5%A0%E7%A4%BC/a%EF%BC%881%EF%BC%89.md";
  assert.equal(fileUriOfPath(noteLocation(uri)), uri);
});

test("a location with a space is quoted as Claude Code reads an @-mention; others stay bare", () => {
  assert.equal(mention("notes/a.md"), "notes/a.md");
  assert.equal(mention("/notes/赠礼.md"), "/notes/赠礼.md");
  assert.equal(mention("/My Notes/a.md"), '"/My Notes/a.md"');
  // No quoting would read back.
  assert.equal(mention('/My "Notes"/a.md'), '/My "Notes"/a.md');
  assert.equal(
    noteReference("file:///My%20Notes/a.md", 20, 24, false),
    '@"/My Notes/a.md"#20-24',
  );
  assert.equal(
    noteReference("file:///My%20Notes/a.md", 3, 3, true),
    '"/My Notes/a.md" (unsaved, lines 3)',
  );
});

test("a quote has every line prefixed, an empty one a bare >, and no trailing newline", () => {
  assert.equal(blockquote("first\r\n\r\nthird\r\n\r\n"), "> first\n>\n> third");
  assert.equal(
    notePayload("@notes/a.md#1-3", "first\n\nthird\n"),
    "@notes/a.md#1-3\n\n> first\n>\n> third\n",
  );
});

test("the copied text quotes a selection up to the limit, and a longer one not at all", () => {
  const reference = "@notes/a.md#12-48";
  assert.equal(MAX_QUOTED_LENGTH, 1000);
  // Counted as quoted: CRLF is one, and trailing line breaks are not counted.
  const atLimit = `${"a".repeat(499)}\r\n${"字".repeat(500)}\r\n\r\n`;
  assert.equal(
    copiedNotePayload(reference, atLimit),
    notePayload(reference, atLimit),
  );
  assert.equal(copiedNotePayload(reference, `a${atLimit}`), `${reference}\n`);
  // UTF-16 units, so an emoji outside the basic plane counts two.
  assert.equal(
    copiedNotePayload(reference, "😀".repeat(501)),
    `${reference}\n`,
  );
  // An agent that asks for the selection still gets every word.
  assert.match(notePayload(reference, "a".repeat(1001)), /\n> a{1001}\n$/u);
});
