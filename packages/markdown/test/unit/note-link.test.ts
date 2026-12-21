import assert from "node:assert/strict";
import test from "node:test";
import {
  noteLink,
  noteLinkText,
  type NoteLinkInput,
} from "../../src/shared/note-link";
import {
  localFragment,
  nativeLinks,
  noteLineFragment,
} from "../../src/shared/native-links";
import { linkLocation } from "../../src/shared/link-location";
import { linkParts } from "../../src/plugins/links/target";

const note = (over: Partial<NoteLinkInput> = {}): NoteLinkInput => ({
  path: "notes/Note.md",
  startLine: 12,
  endLine: 18,
  text: "First selected line\n\nThird selected line",
  ...over,
});

/** The link at the end of a copy, followed the way VSCodian follows it: path, then lines. */
function followed(copied: string) {
  const link = nativeLinks(copied).at(-1);
  assert.ok(link, copied);
  const parts = localFragment(link.href);
  assert.ok(parts, link.href);
  // The editor's own click reads the destination the same way.
  assert.deepEqual(linkParts(link.href), parts);
  return {
    path: parts.path,
    lines: noteLineFragment(parts.fragment),
    location: linkLocation(parts.path),
  };
}

test("lines are the quote, a blank line, the link to the range and a newline", () => {
  assert.equal(
    noteLinkText(note()),
    "> First selected line\n>\n> Third selected line\n\n[Note, lines 12-18](/notes/Note.md#L12-L18)\n",
  );
});

test("one line is `line N` and `#LN`", () => {
  assert.equal(
    noteLinkText(note({ startLine: 12, endLine: 12, text: "Only line" })),
    "> Only line\n\n[Note, line 12](/notes/Note.md#L12)\n",
  );
});

test("the quote is normalised as the agent quote is: line endings, trailing newlines", () => {
  assert.equal(
    noteLinkText(note({ startLine: 1, endLine: 2, text: "one\r\ntwo\r\n" })),
    "> one\n> two\n\n[Note, lines 1-2](/notes/Note.md#L1-L2)\n",
  );
});

test("the label is the file name without .md, with [ ] and \\ escaped", () => {
  assert.equal(
    noteLink(
      note({ path: "notes/Plan [draft] a\\b.md", startLine: 3, endLine: 3 }),
    ),
    "[Plan \\[draft\\] a\\\\b, line 3](/notes/Plan%20%5Bdraft%5D%20a%5Cb.md#L3)",
  );
  assert.equal(
    noteLink(note({ path: "Reading list.markdown" })),
    "[Reading list, lines 12-18](/Reading%20list.markdown#L12-L18)",
  );
  assert.equal(
    noteLink(note({ path: "notes/v1.2.md" })),
    "[v1.2, lines 12-18](/notes/v1.2.md#L12-L18)",
  );
});

test("a path with spaces and parentheses stays one destination", () => {
  assert.equal(
    noteLink(note({ path: "My Notes/Plan (v2).md", startLine: 4, endLine: 4 })),
    "[Plan (v2), line 4](/My%20Notes/Plan%20%28v2%29.md#L4)",
  );
});

test("the copied link reads back as the same path and lines", () => {
  const cases: NoteLinkInput[] = [
    note(),
    note({ startLine: 7, endLine: 7 }),
    note({ path: "My Notes/Plan (v2).md", startLine: 4, endLine: 9 }),
    note({ path: "Plan [draft] (a).md" }),
    note({ path: "100% sure #1 & more.md" }),
    note({ path: "赠礼/计划（一）.md", startLine: 2, endLine: 3 }),
    note({ path: "Note.md", startLine: 1, endLine: 1 }),
  ];
  for (const input of cases) {
    const read = followed(noteLinkText(input));
    assert.equal(read.path, `/${input.path}`, input.path);
    assert.deepEqual(
      read.lines,
      { startLine: input.startLine, endLine: input.endLine },
      input.path,
    );
    // A leading `/` is the vault root, so the file is looked up from there.
    assert.deepEqual(read.location, {
      relative: input.path,
      folders: ["vault"],
    });
  }
});

test("a quote that holds links of its own still ends in the one link to read", () => {
  const read = followed(
    noteLinkText(
      note({ text: "see [other](other.md#L1) and [a](b)\n\n[c](d.md#L9-L10)" }),
    ),
  );
  assert.deepEqual(read.lines, { startLine: 12, endLine: 18 });
});
