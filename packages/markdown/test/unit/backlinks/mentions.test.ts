import test from "node:test";
import assert from "node:assert/strict";
import { linkedLines, unlinkedLines } from "../../../src/markdown/mentions";

test("linked lines give one trimmed context line per link to the target", () => {
  const text = [
    "---",
    'up: "[[Target]]"',
    "---",
    "  First [[Target]] and [[Other]].",
    "Second ![[Target#Part|alias]] and [t](Target.md)",
  ].join("\n");
  const lines = linkedLines(text, (linkpath) =>
    /^target(\.md)?$/i.test(linkpath),
  );
  assert.deepEqual(
    lines.map(({ line, text }) => [line, text]),
    [
      [1, 'up: "[[Target]]"'],
      [3, "First [[Target]] and [[Other]]."],
      [4, "Second ![[Target#Part|alias]] and [t](Target.md)"],
      [4, "Second ![[Target#Part|alias]] and [t](Target.md)"],
    ],
  );
  assert.equal(
    text.slice(lines[0]!.offset, lines[0]!.offset + 10),
    "[[Target]]",
  );
});

test("linked lines tell the target check which syntax wrote each link", () => {
  const seen: [string, string][] = [];
  linkedLines("[[Note]] [m](chapter%231.md)", (linkpath, syntax) => {
    seen.push([linkpath, syntax]);
    return false;
  });
  assert.deepEqual(seen, [
    ["Note", "wikilink"],
    ["chapter#1.md", "markdown"],
  ]);
});

test("linked lines tell the target check which links are embeds", () => {
  const seen: [string, boolean][] = [];
  linkedLines(
    "[[a]] ![[b]] [c](c.md) ![d](d.png) <https://e.org> ---\n",
    (linkpath, _syntax, embed) => {
      seen.push([linkpath, embed]);
      return false;
    },
  );
  assert.deepEqual(seen, [
    ["a", false],
    ["c.md", false],
    ["b", true],
    ["d.png", true],
  ]);
});

test("a linked line carries the destination after the first #, as written, per link", () => {
  const text = [
    "---",
    'paper: "[[a.pdf#page=9]]"',
    "---",
    "See [p. 3](papers/a.pdf#page=3#:~:text=x%2C%20y) and ![[a.pdf#page=2&height=400|wide]], [[a.pdf]].",
  ].join("\n");
  const lines = linkedLines(text, (linkpath) => /a\.pdf$/.test(linkpath));
  assert.deepEqual(
    lines.map(({ offset, fragment }) => [
      text.slice(offset, offset + 4),
      fragment,
    ]),
    [
      ["[[a.", "page=9"],
      ["[p. ", "page=3#:~:text=x%2C%20y"],
      ["![[a", "page=2&height=400"],
      ["[[a.", undefined],
    ],
  );
  assert.ok(!("fragment" in lines[3]!), "a link with no # has no fragment");
});

test("unlinked mentions match whole words, any case, outside links and properties", () => {
  const text = [
    "---",
    "title: Project Atlas",
    "---",
    "Atlas is mentioned. atlases is not.",
    "Linked [[Atlas]] is skipped, [atlas](Atlas.md) too.",
    "The alias Big Map counts; so does ATLAS.",
  ].join("\n");
  const lines = unlinkedLines(text, ["Atlas", "Big Map"]);
  assert.deepEqual(
    lines.map(({ line, col }) => [line, col]),
    [
      [3, 0],
      [5, 10],
      [5, 34],
    ],
  );
  assert.deepEqual(unlinkedLines(text, ["", " "]), []);
});

test("long context lines are cut around the mention", () => {
  const text = `${"x ".repeat(200)}Target${" y".repeat(200)}`;
  const [line] = unlinkedLines(text, ["Target"]);
  assert.ok(line!.text.length <= 202);
  assert.ok(line!.text.includes("Target"));
  assert.ok(line!.text.startsWith("…") && line!.text.endsWith("…"));
});

test("extraContext surrounds the match with adjacent lines", () => {
  const text = ["alpha", "see [[Target]] here", "omega"].join("\n");
  const [only] = linkedLines(text, (linkpath) => /^target$/i.test(linkpath), {
    extraContext: true,
  });
  assert.equal(only?.text, "see [[Target]] here");
  assert.equal(only?.before, "alpha");
  assert.equal(only?.after, "omega");
  const [plain] = linkedLines(text, (linkpath) => /^target$/i.test(linkpath));
  assert.equal(plain?.before, undefined);
  assert.equal(plain?.after, undefined);
});
