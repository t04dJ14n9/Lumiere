import test from "node:test";
import assert from "node:assert/strict";
import { renameTagsInNote } from "../../../src/markdown/tags/rewrite";

function renamed(source: string, from = "a", to = "z"): string {
  const change = renameTagsInNote(source, from, to);
  assert.ok(change && change !== "blocked", `${change}: ${source}`);
  return [...change.edits]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, edit) =>
        text.slice(0, edit.from) + edit.insert + text.slice(edit.to),
      source,
    );
}

test("body tags change wherever they are text, and everything else stays", () => {
  const source = [
    "# Title #a",
    "- [ ] task #A/x and #ab",
    "> [!note] #a",
    "> quoted **#a** ==#a== ~~#a~~ [see #a](x.md)",
    "| #a | b |",
    "| -- | - |",
    "| c | #a |",
    "%% #a",
    "#a %%",
    "<span>#a</span> x<br>#a ^[in #a]",
    "note[^1] #a#b #a/",
    "",
    "[^1]: #a",
    "    more #a",
  ].join("\n");
  assert.equal(renamed(source), source.replace(/#a(?![b])/gi, "#z"));
});

test("code, math, links, attributes and query blocks keep their text", () => {
  const source = [
    "```",
    "#a",
    "```",
    "~~~query",
    "#a",
    "~~~",
    "    #a",
    "",
    '`#a` $#a$ <!-- #a --> <span title="#a">x</span>',
    "[[note#a|#a]] ![[x #a]] [y](u#a) ![alt #a](i.png) http://x.y/#a",
    "",
    "[ref]: #a",
    "",
    "<div>",
    "#a",
    "</div>",
    "",
    'word#a 中#a ，#a 😀#a (#a) "#a" \\#a',
    "",
    "$$",
    "#a",
    "$$",
    "```",
    "#a",
  ].join("\n");
  assert.equal(renameTagsInNote(source, "a", "z"), undefined);
});

test("only the tag items of the tags property change, each in its own style", () => {
  const source = [
    "---",
    "# keep me",
    'title: "#a"',
    "Tags:",
    "  - a   # first",
    "  - '#a/x'",
    '  - "#A"',
    "  - 1.50",
    "  - b c",
    "other: [a]",
    "---",
    "body",
  ].join("\n");
  assert.equal(
    renamed(source),
    source
      .replace("  - a   # first", "  - z   # first")
      .replace("'#a/x'", "'#z/x'")
      // Equal to the first item once renamed: one goes.
      .replace('\n  - "#A"', ""),
  );
  assert.equal(
    renamed("---\ntags: [a, b, 'a/y'] # c\nn: 007\n---\n", "a", "新"),
    "---\ntags: [新, b, '新/y'] # c\nn: 007\n---\n",
  );
  assert.equal(renamed("---\ntags: a\n---\n"), "---\ntags: z\n---\n");
  assert.equal(renamed("---\ntags: '#a'\n---\n"), "---\ntags: '#z'\n---\n");
  // A name YAML would read as something else is quoted.
  assert.equal(
    renamed("---\ntags:\n  - a\n---\n", "a", "true"),
    '---\ntags:\n  - "true"\n---\n',
  );
  // One text value is one tag: never split at commas or spaces.
  assert.equal(renameTagsInNote("---\ntags: a, b\n---\n", "a", "z"), undefined);
  assert.equal(renameTagsInNote("---\ntag: a\n---\n", "a", "z"), undefined);
});

test("a tags list drops a renamed item that equals another", () => {
  const cases: [string, string][] = [
    ["[b, a]", "[b]"],
    ["[a, b]", "[b]"],
    ["[a, b, a]", "[b]"],
    ['[a, "#B"]', '["#B"]'],
    ["[a, a]", "[b]"],
    ["[z, z, a]", "[z, z, b]"],
    ["[a, x, b, y]", "[x, b, y]"],
  ];
  for (const [before, after] of cases) {
    assert.equal(
      renamed(`---\ntags: ${before}\n---\n`, "a", "b"),
      `---\ntags: ${after}\n---\n`,
      before,
    );
  }
  assert.equal(
    renamed("---\ntags: [A, a]\n---\n", "a", "A"),
    "---\ntags: [A]\n---\n",
  );
  // A comment on a dropped line stays.
  assert.equal(
    renamed("---\ntags:\n  - b\n  - a # why\nx: 1\n---\n", "a", "b"),
    "---\ntags:\n  - b\n  # why\nx: 1\n---\n",
  );
});

test("CRLF notes and a byte order mark keep their bytes", () => {
  assert.equal(
    renamed("\uFEFF---\r\ntags:\r\n  - a\r\n---\r\n#a one\r\n#a\r\n"),
    "\uFEFF---\r\ntags:\r\n  - z\r\n---\r\n#z one\r\n#z\r\n",
  );
});

test("a note whose tags cannot be changed safely is left whole", () => {
  const blocked = [
    // An anchored value may be another property's too.
    "---\ntags: &t [a]\nalso: *t\n---\n#a",
    "---\nx: &v a\ntags: [*v]\n---\n#a",
    "---\ntags: |-\n  a\n---\n#a",
    // Invalid YAML: the property cannot be read, and may hold the tag.
    "---\ntags: [a\n---\n#a",
    // The new name would close the emphasis early.
    "_#a_",
  ];
  for (const source of blocked.slice(0, 4)) {
    assert.equal(renameTagsInNote(source, "a", "z"), "blocked", source);
  }
  assert.equal(renameTagsInNote(blocked[4]!, "a", "z_"), "blocked");
  // Invalid YAML that says nothing of the tag: the body is renamed.
  assert.equal(renamed("---\nx: [\n---\n#a"), "---\nx: [\n---\n#z");
});

test("invalid properties block a note only when the tags property names the tag", () => {
  const header = (tags: string) => `---\n${tags}\ntitle: a: b\n---\n`;
  for (const [tags, from] of [
    ["tags: [x]", "s"],
    ["tags: [x]", "ta"],
    ["tags: [x]", "title"],
    ["Tags:\n  - xs\n  - x/s", "s"],
    ["tags: [tab]", "ta"],
  ] as const) {
    assert.equal(
      renamed(`${header(tags)}#${from} body`, from, "z"),
      `${header(tags)}#z body`,
      `${tags}: ${from}`,
    );
  }
  for (const tags of [
    "tags: [S]",
    "tags:\n- x\n\n- '#s/sub'",
    "tags:\r\n  # first\r\n  - s",
    "tags:\n  - x\ntags: s",
  ]) {
    assert.equal(
      renameTagsInNote(`${header(tags)}#s body`, "s", "z"),
      "blocked",
      tags,
    );
  }
});

test("an edit that would read back as something else blocks the note", () => {
  // YAML keeps an ideographic space in the value, and writing drops it.
  assert.equal(
    renameTagsInNote("---\ntags: a\u3000\n---\n#a", "a", "z"),
    "blocked",
  );
});

test("the nested tag names a note changes, every level counted", () => {
  const change = renameTagsInNote(
    "---\ntags: [a/p]\n---\n#a #A/b/c #a/B",
    "a",
    "z",
  );
  assert.ok(change && change !== "blocked");
  assert.deepEqual(change.nested.sort(), ["b", "b/c", "p"]);
});

test("a property item is matched by its start, whatever follows the slash", () => {
  assert.equal(
    renamed("---\ntags: [a, '#A/v1.2', a/b.c, a b, a.b, x/a]\n---\n", "a", "z"),
    "---\ntags: [z, '#z/v1.2', z/b.c, a b, a.b, x/a]\n---\n",
  );
  // Such items are duplicates of each other too.
  assert.equal(
    renamed("---\ntags: [z/v1.2, a/v1.2]\n---\n", "a", "z"),
    "---\ntags: [z/v1.2]\n---\n",
  );
});

test("a trailing slash is no nested name", () => {
  const change = renameTagsInNote("x #a/ y", "a", "z");
  assert.ok(change && change !== "blocked");
  assert.deepEqual(change.nested, []);
  assert.equal(renamed("x #a/ y"), "x #z/ y");
});

test("a new name that changes length when lower-cased keeps the tail", () => {
  assert.equal(renamed("#İ/x", "i̇", "z"), "#z/x");
});
