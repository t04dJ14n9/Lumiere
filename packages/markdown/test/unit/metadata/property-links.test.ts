import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";

/** The property links of a note with these lines as its properties. */
function read(...lines: string[]) {
  const source = `---\n${lines.join("\n")}\n---\n`;
  const links = metadata(source).frontmatterLinks;
  for (const { position, original } of links) {
    const { start, end } = position;
    assert.equal(source.slice(start.offset, end.offset), original);
  }
  return links.map(({ key, link, original, displayText }) => [
    key,
    link,
    original,
    displayText,
  ]);
}

test("a value that is wholly one wikilink or internal Markdown link is a link, at any depth, in the order written", () => {
  assert.deepEqual(
    read(
      'up: "[[A#h|shown]]"',
      "md: '[B](sub/B%20c.md#x)'",
      "list:",
      "  - '  [[Bob''s]]  '",
      '  - "[say \\"hi\\"](<a b.md> \\"title\\")"',
      'deep: { a: { b: ["[c](c.md)"] } }',
      "2024: '[[Year]]'",
      "literal: |  # [not this]",
      "  [[Literal]]",
      "folded: >-",
      "  [f](F.md)",
      'here: "[h](#Heading)"',
    ),
    [
      ["up", "A#h", "[[A#h|shown]]", "shown"],
      ["md", "sub/B%20c.md#x", "[B](sub/B%20c.md#x)", "B"],
      ["list.0", "Bob's", "[[Bob''s]]", undefined],
      [
        "list.1",
        "a%20b.md",
        '[say \\"hi\\"](<a b.md> \\"title\\")',
        'say "hi"',
      ],
      ["deep.a.b.0", "c.md", "[c](c.md)", "c"],
      ["2024", "Year", "[[Year]]", undefined],
      ["literal", "Literal", "[[Literal]]", undefined],
      ["folded", "F.md", "[f](F.md)", "f"],
      ["here", "#Heading", "[h](#Heading)", "h"],
    ],
  );
});

test("an embed, an external address and a link inside other text are not property links", () => {
  assert.deepEqual(
    read(
      'embed: "![[A.png]]"',
      'image: "![a](a.png)"',
      'text: "see [[A]]"',
      'two: "[[A]] and [[B]]"',
      'pair: "[a](A.md) [b](B.md)"',
      'web: "[x](https://example.com)"',
      'mail: "[x](mailto:a@b.c)"',
      'bare: "[x](a b.md)"',
      'none: "[x]()"',
      "plain: see [[A]]",
      // Unquoted, YAML reads a list in a list, not a text.
      "unquoted: [[A]]",
      "block: |",
      "  [[A]]",
      "  and more",
      '"[[Key]]": value',
      "# [[Comment]]",
    ),
    [],
  );
});

test("a CRLF note's property links are at the file's own offsets", () => {
  const source = "---\r\nup: >-\r\n  [two\r\n  lines](A.md)\r\n---\r\n";
  const [link] = metadata(source).frontmatterLinks;
  const { start, end } = link!.position;
  assert.equal(link!.original, "[two\r\n  lines](A.md)");
  assert.equal(source.slice(start.offset, end.offset), link!.original);
});
