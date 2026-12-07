import test from "node:test";
import assert from "node:assert/strict";
import { metadata, type NoteMetadata } from "../../../src/markdown/metadata";
import { withoutCarriageReturns } from "../../../src/markdown/metadata/source-offsets";

const crlf = (text: string) => text.replaceAll("\n", "\r\n");

/**
 * An offset in `lf` moved to the same place in its CRLF copy: one more for
 * every line break before it, so the end of a line stays before its `\r`.
 */
function toCrlf(lf: string, offset: number): number {
  let breaks = 0;
  for (let at = lf.indexOf("\n"); at >= 0 && at < offset;) {
    breaks++;
    at = lf.indexOf("\n", at + 1);
  }
  return offset + breaks;
}

const OFFSET_KEYS = new Set(["from", "to", "end", "marker"]);

/** `note`, parsed from `lf`, with every file offset moved into its CRLF copy. */
function inCrlf(lf: string, note: NoteMetadata): unknown {
  const move = (offset: number) => toCrlf(lf, offset);
  return JSON.parse(
    JSON.stringify(note, function (this: object, key, value: unknown) {
      if (value instanceof Map) {
        return [...value].map(([at, footnote]) => [move(at), footnote]);
      }
      // A definition segment's `offset` is in its body, not in the file.
      const isFileOffset =
        OFFSET_KEYS.has(key) || (key === "offset" && "line" in this);
      if (isFileOffset && typeof value === "number") {
        return move(value);
      }
      if (key === "references" && Array.isArray(value)) {
        return value.map((at: number) => move(at));
      }
      if (key === "scope" && typeof value === "string") {
        return value
          .split(":")
          .map((at) => move(Number(at)))
          .join(":");
      }
      return value;
    }),
  );
}

function plain(note: NoteMetadata): unknown {
  return JSON.parse(
    JSON.stringify(note, (_key, value: unknown) =>
      value instanceof Map ? [...value] : value,
    ),
  );
}

const FOOTNOTES = [
  "Read [^a], [^b] and ^[inline [[In]] #in].",
  "",
  "[^a]: body [[FA]] #fa",
  "",
  "[^b]: first",
  "    second [[FB]]",
  "",
  "    third #fb",
  "",
].join("\n");

test("a CRLF note has the footnotes of its LF copy, at the file's offsets", () => {
  const source = crlf(FOOTNOTES);
  const note = metadata(source);
  const [a, b] = note.footnotes.definitions;
  assert.equal(note.footnotes.definitions.length, 2);
  assert.deepEqual(
    { label: a!.label, text: a!.text, number: a!.number },
    { label: "a", text: "body [[FA]] #fa", number: 1 },
  );
  assert.equal(a!.from, source.indexOf("[^a]:"));
  assert.equal(a!.to, source.indexOf("\r", a!.from));
  assert.deepEqual(a!.references, [source.indexOf("[^a]")]);
  assert.equal(b!.text, "first\nsecond [[FB]]\n\nthird #fb");
  assert.equal(b!.to, source.lastIndexOf("\r"));
  assert.deepEqual(b!.references, [source.indexOf("[^b]")]);
  const inline = note.footnotes.references.get(source.indexOf("^[inline"));
  assert.equal(inline?.text, "inline [[In]] #in");
  assert.deepEqual(
    [...note.footnotes.references.keys()],
    [source.indexOf("[^a]"), source.indexOf("[^b]"), source.indexOf("^[")],
  );
  for (const link of note.links) {
    const { start, end } = link.position;
    assert.equal(source.slice(start.offset, end.offset), `[[${link.link}]]`);
  }
  assert.deepEqual(
    note.links.map((link) => link.link),
    ["In", "FA", "FB"],
  );
  assert.deepEqual(plain(note), inCrlf(FOOTNOTES, metadata(FOOTNOTES)));
});

const NOTE = [
  "---",
  "tags: [x]",
  "aliases: [A]",
  "links: '[[Prop]]'",
  "---",
  "# Head one",
  "",
  "Setext",
  "===",
  "",
  "Text #tag1 [[Link]] ![[Embed]] [md](Other.md) ^blk1",
  "",
  "- item #t2 ^blk2",
  "  - [ ] child",
  "",
  "> quote",
  "> ^blk3",
  "",
  "| a | b |",
  "|---|---|",
  "| 1 | 2 |",
  "",
  "^tbl",
  "",
  "```js",
  "#code [[NotALink]]",
  "```",
  "",
  "$$",
  "x",
  "$$",
  "",
  "## Last ^end",
  "",
].join("\n");

test("a CRLF note has the headings, sections, blocks, tags and links of its LF copy, at the file's offsets", () => {
  const source = crlf(NOTE);
  const note = metadata(source);
  assert.deepEqual(
    note.sections.map((section) => section.type),
    metadata(NOTE).sections.map((section) => section.type),
  );
  assert.equal(
    note.blocks.blk1!.text,
    "Text #tag1 [[Link]] ![[Embed]] [md](Other.md)",
  );
  assert.equal(note.blocks.tbl!.text, "| a | b |\n|---|---|\n| 1 | 2 |");
  const [first] = note.headings;
  assert.equal(first!.position.end.offset, source.indexOf("\r", first!.from));
  assert.deepEqual(plain(note), inCrlf(NOTE, metadata(NOTE)));
});

test("a note mixing CRLF and LF line breaks maps each offset to the file's own text", () => {
  const source = "[^a]: one\r\n    two\n\nRead[^a] [[Link]]\r\n";
  const note = metadata(source);
  const [a] = note.footnotes.definitions;
  assert.equal(a?.text, "one\ntwo");
  assert.equal(a?.to, source.indexOf("\n", source.indexOf("two")));
  assert.deepEqual(a?.references, [source.indexOf("[^a]", 1)]);
  assert.equal(
    note.links[0]?.position.start.offset,
    source.indexOf("[[Link]]"),
  );
});

test("only CRLF line breaks are shortened, and a line's end maps to before its \\r", () => {
  const source = "a\r\nb\rc\n\r\nd";
  const { text, toSource } = withoutCarriageReturns(source);
  assert.equal(text, "a\nb\rc\n\nd");
  assert.deepEqual(
    [...text].map((_char, offset) => toSource(offset)),
    [0, 1, 3, 4, 5, 6, 7, 9],
  );
  assert.equal(toSource(text.length), source.length);
});

test("a carriage return before a CRLF stays text, and a link across lines keeps the file's line break", () => {
  const source = "# A\r\r\n# B\r\n\r\n[first\r\nsecond](Note.md)\r\n";
  const note = metadata(source);
  assert.deepEqual(
    note.headings.map((heading) => [heading.from, heading.to]),
    [
      [0, 4],
      [6, 9],
    ],
  );
  assert.deepEqual(
    note.links.map((link) => link.original),
    ["[first\r\nsecond](Note.md)"],
  );
  const [link] = note.links;
  assert.equal(
    source.slice(link!.position.start.offset, link!.position.end.offset),
    link!.original,
  );
});
