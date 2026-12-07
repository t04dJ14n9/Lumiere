import test from "node:test";
import assert from "node:assert/strict";
import { parsePdfEmbedSubpath } from "../../../src/plugins/embeds/pdf-embed";
import { metadata } from "../../../src/markdown/metadata";
import {
  linkpathOf,
  vaultLinks,
} from "../../../src/markdown/metadata/linkpaths";
import { rewriteLinks } from "../../../src/plugins/linkUpdates/rewrite";
import type { RewriteContext } from "../../../src/plugins/linkUpdates/rewrite";
import { memoryVaults } from "../views/fakes";

/** Apply edits (line/col) to text, last first. */
function apply(text: string, edits: ReturnType<typeof rewriteLinks>): string {
  const lines = text.split("\n");
  const offset = (point: { line: number; col: number }) =>
    lines.slice(0, point.line).reduce((sum, line) => sum + line.length + 1, 0) +
    point.col;
  return [...edits]
    .sort((a, b) => offset(b.start) - offset(a.start))
    .reduce(
      (result, edit) =>
        result.slice(0, offset(edit.start)) +
        edit.text +
        result.slice(offset(edit.end)),
      text,
    );
}

function context(
  notes: Record<string, string>,
  renames: Record<string, string>,
  format: RewriteContext["format"] = "shortest",
): RewriteContext {
  const { index } = memoryVaults(notes);
  const map = new Map(Object.entries(renames));
  return {
    renames: map,
    resolve: (linkpath, source, syntax) =>
      index.resolveLink(linkpath, source, syntax)?.path,
    pathsAfter: index.files().map((file) => map.get(file.path) ?? file.path),
    format,
  };
}

const vault = {
  "Old.md": "",
  "Other.md": "",
  "pic.png": "",
  "sub/Deep.md": "",
};

test("links to a renamed note keep their form, subpath and alias", () => {
  const text = [
    "---",
    'up: "[[Old]]"',
    "---",
    "[[Old]] [[Old#Part|shown]] ![[Old#^block]] [x](Old.md#Part) [[Other]]",
  ].join("\n");
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New Name.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    [
      "---",
      'up: "[[New Name]]"',
      "---",
      "[[New Name]] [[New Name#Part|shown]] ![[New Name#^block]] [x](New%20Name.md#Part) [[Other]]",
    ].join("\n"),
  );
});

test("an attachment keeps its extension; formats follow the setting", () => {
  const text = "![[pic.png]] [[Old]]";
  const renames = { "pic.png": "assets/photo.png", "Old.md": "sub/Moved.md" };
  const notes = { ...vault, "A.md": text };
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", context(notes, renames))),
    "![[photo.png]] [[Moved]]",
  );
  assert.equal(
    apply(
      text,
      rewriteLinks(text, "A.md", context(notes, renames, "absolute")),
    ),
    "![[assets/photo.png]] [[sub/Moved]]",
  );
  assert.equal(
    apply(
      text,
      rewriteLinks(
        text,
        "notes/A.md",
        context({ ...vault, "notes/A.md": text }, renames, "relative"),
      ),
    ),
    "![[../assets/photo.png]] [[../sub/Moved]]",
  );
});

test("a name that becomes ambiguous is written as a path", () => {
  const text = "[[Old]]";
  const ctx = context(
    { ...vault, "A.md": text },
    { "Old.md": "archive/Other.md" },
  );
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[[archive/Other]]",
  );
});

test("a moved note rewrites its own path-style links, not bare names", () => {
  const text = "[[./Other]] [[sub/Deep]] [[Other]]";
  const ctx = context(
    { ...vault, "A.md": text },
    { "A.md": "sub/A.md" },
    "relative",
  );
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[[../Other]] [[Deep]] [[Other]]",
  );
});

test("an escaped pipe in a table row stays escaped", () => {
  const text = "| [[Old\\|shown]] | [[Old#Part\\|x]] |\n| - | - |";
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "| [[New\\|shown]] | [[New#Part\\|x]] |\n| - | - |",
  );
});

test("a Markdown link keeps its angle brackets and its title", () => {
  const text = [
    "[a](<Old.md#Some Part>)",
    '[b](Old.md "Title")',
    "[c](<Old.md> 'single')",
  ].join("\n");
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New (1).md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    [
      "[a](<New (1).md#Some Part>)",
      '[b](New%20(1).md "Title")',
      "[c](<New (1).md> 'single')",
    ].join("\n"),
  );
});

test("a renamed note in angle brackets with parentheses is replaced whole", () => {
  const text = "[a](<Old (b).md>) after";
  const notes = { "Old (b).md": "", "A.md": text };
  const ctx = context(notes, { "Old (b).md": "New.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[a](<New.md>) after",
  );
});

test("a bare destination encodes backslashes as well as spaces", () => {
  const text = "[a](Old.md)";
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "a\\b c.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[a](a%5Cb%20c.md)",
  );
});

test("a bare destination encodes the parentheses that have no partner", () => {
  const text = "[a](Old.md)";
  const written = {
    "New).md": "[a](New%29.md)",
    "New(.md": "[a](New%28.md)",
    "a (1) b).md": "[a](a%20(1)%20b%29.md)",
    ")a(.md": "[a](%29a%28.md)",
  };
  for (const [name, link] of Object.entries(written)) {
    const ctx = context({ ...vault, "A.md": text }, { "Old.md": name });
    const result = apply(text, rewriteLinks(text, "A.md", ctx));
    assert.equal(result, link);
    // The parser reads the written link back as a link to the new name.
    assert.deepEqual(vaultLinks(metadata(result)).map(linkpathOf), [name]);
  }
});

test("a # in a new name is written %23, so the link reads back to that file", () => {
  const text = "[a](Old.md) [b](Old.md#Part) [c](<Old.md#Part>)";
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "a#b.md" });
  const result = apply(text, rewriteLinks(text, "A.md", ctx));
  assert.equal(result, "[a](a%23b.md) [b](a%23b.md#Part) [c](<a%23b.md#Part>)");
  const { index } = memoryVaults({ "A.md": result, "a#b.md": "" });
  assert.deepEqual(Object.fromEntries(index.resolvedLinks("A.md")), {
    "a#b.md": 3,
  });
});

test("a new name with %, spaces, # or parentheses reads back to that file", () => {
  const text = "[a](Old.md) [b](Old.md#Part) [c](<Old.md#Part>)";
  const names = [
    "a b.md",
    "50% off.md",
    "a%20b.md",
    "100%.md",
    "c#d.md",
    "e (f).md",
    "g(.md",
    "h%23i.md",
  ];
  for (const name of names) {
    const ctx = context({ ...vault, "A.md": text }, { "Old.md": name });
    const result = apply(text, rewriteLinks(text, "A.md", ctx));
    const { index } = memoryVaults({ "A.md": result, [name]: "" });
    assert.deepEqual(
      Object.fromEntries(index.resolvedLinks("A.md")),
      { [name]: 3 },
      `${name} written as ${result}`,
    );
  }
});

// Obsidian 1.15.0's rule for link text on rename, read from its link
// updater with REA (2026-11-07).
test("text showing the renamed file's name follows it; the writer's own text stays", () => {
  const text = [
    "[Old](Old.md) [ Old ](Old.md) [Old\u00A0](Old.md) [mine](Old.md)",
    "[sub/Deep](sub/Deep.md) [[sub/Deep|Deep]] [[sub/Deep|mine]]",
    "[[Old|Old]] [[sub/Deep\\|Deep]] ![pic.png](pic.png)",
  ].join("\n");
  const ctx = context(
    { ...vault, "A.md": text },
    {
      "Old.md": "New.md",
      "sub/Deep.md": "lib/Deeper.md",
      "pic.png": "photo.png",
    },
    "absolute",
  );
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    [
      "[New](New.md) [New](New.md) [New](New.md) [mine](New.md)",
      "[lib/Deeper](lib/Deeper.md) [[lib/Deeper|Deeper]] [[lib/Deeper|mine]]",
      // Without a folder in the link, Obsidian keeps a wikilink's alias.
      "[[New|Old]] [[lib/Deeper\\|Deeper]] ![photo.png](photo.png)",
    ].join("\n"),
  );
});

test("a dot in a wikilink's note name is not an extension when its alias follows", () => {
  const text = [
    "[[sub/Report.v1|Report]] [[sub/Report.v1|Report.v1]] [[sub/Report.v1\\|Report.v1]]",
    "[[sub/Old|Old]] [Old](sub/Old.md) [[sub/pic.png|pic.png]]",
  ].join("\n");
  const notes = {
    "sub/Report.v1.md": "",
    "sub/Old.md": "",
    "sub/pic.png": "",
    "A.md": text,
  };
  const ctx = context(
    notes,
    {
      "sub/Report.v1.md": "lib/Final.md",
      "sub/Old.md": "lib/New.v2.md",
      "sub/pic.png": "lib/photo.v2.png",
    },
    "absolute",
  );
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    [
      "[[lib/Final|Report]] [[lib/Final|Final]] [[lib/Final\\|Final]]",
      "[[lib/New.v2|New.v2]] [New.v2](lib/New.v2.md) [[lib/photo.v2.png|photo.v2.png]]",
    ].join("\n"),
  );
});

test("link text written from a new name escapes brackets and backslashes", () => {
  const text = "[Old](Old.md) ![Old](Old.md) [sub/Deep](sub/Deep.md)";
  const ctx = context(
    { ...vault, "A.md": text },
    { "Old.md": "a[b]\\c.md", "sub/Deep.md": "lib/De]ep.md" },
    "absolute",
  );
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[a\\[b\\]\\\\c](a[b]%5Cc.md) ![a\\[b\\]\\\\c](a[b]%5Cc.md) [lib/De\\]ep](lib/De]ep.md)",
  );
});

test("link text escaped by one rename follows the next rename", () => {
  const text = "[Old](Old.md) [sub/Deep](sub/Deep.md)";
  const firstRenames = {
    "Old.md": "a[b]\\c.md",
    "sub/Deep.md": "lib/De]ep.md",
  };
  const escaped = apply(
    text,
    rewriteLinks(
      text,
      "A.md",
      context({ ...vault, "A.md": text }, firstRenames, "absolute"),
    ),
  );
  const notes = { "a[b]\\c.md": "", "lib/De]ep.md": "", "A.md": escaped };
  const secondRenames = {
    "a[b]\\c.md": "Final.md",
    "lib/De]ep.md": "lib/Last.md",
  };
  assert.equal(
    apply(
      escaped,
      rewriteLinks(escaped, "A.md", context(notes, secondRenames, "absolute")),
    ),
    "[Final](Final.md) [lib/Last](lib/Last.md)",
  );
});

test("a bare destination may hold a literal quote, as the parser reads it", () => {
  const text = '[a](Old"note.md) [b](Old"note.md "Title")';
  const notes = { 'Old"note.md': "", "A.md": text };
  const ctx = context(notes, { 'Old"note.md': "New.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    '[a](New.md) [b](New.md "Title")',
  );
});

test("a title with escaped quotes survives a rename", () => {
  const text = [
    '[a](Old.md "Say \\"hello\\"")',
    "[b](Old.md 'it\\'s')",
    '[c](<Old.md> "Say \\"hello\\"")',
  ].join("\n");
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New (1).md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    [
      '[a](New%20(1).md "Say \\"hello\\"")',
      "[b](New%20(1).md 'it\\'s')",
      '[c](<New (1).md> "Say \\"hello\\"")',
    ].join("\n"),
  );
});

test("a parenthesized title with an escaped parenthesis survives a rename", () => {
  const text = [
    "[a](Old.md (a\\)b))",
    "[b](Old.md (a\\(b))",
    "[c](Old.md (ab))",
    "[d](<Old.md> (a\\)b))",
  ].join("\n");
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    [
      "[a](New.md (a\\)b))",
      "[b](New.md (a\\(b))",
      "[c](New.md (ab))",
      "[d](<New.md> (a\\)b))",
    ].join("\n"),
  );
});

test("a link to a file with # in its name follows that file, not the name before the #", () => {
  const text = "See [ch](chapter%231.md) and [x](chapter.md)";
  const notes = {
    "Index.md": text,
    "chapter.md": "",
    "chapter#1.md": "",
  };
  assert.equal(
    apply(
      text,
      rewriteLinks(
        text,
        "Index.md",
        context(notes, { "chapter.md": "renamed.md" }),
      ),
    ),
    "See [ch](chapter%231.md) and [x](renamed.md)",
  );
  assert.equal(
    apply(
      text,
      rewriteLinks(
        text,
        "Index.md",
        context(notes, { "chapter#1.md": "second.md" }),
      ),
    ),
    "See [ch](second.md) and [x](chapter.md)",
  );
});

test("a Markdown link to a .markdown or .MD note keeps that extension", () => {
  const text = "[x](Old.markdown) [[Old]] [y](Up.MD)";
  const notes = { "A.md": text, "Old.markdown": "", "Up.MD": "" };
  const renames = { "Old.markdown": "New.markdown", "Up.MD": "Down.MD" };
  const result = apply(
    text,
    rewriteLinks(text, "A.md", context(notes, renames)),
  );
  assert.equal(result, "[x](New.markdown) [[New]] [y](Down.MD)");
  const { index } = memoryVaults({
    "A.md": result,
    "New.markdown": "",
    "Down.MD": "",
  });
  assert.deepEqual(Object.fromEntries(index.resolvedLinks("A.md")), {
    "New.markdown": 2,
    "Down.MD": 1,
  });
});

test("a rename reads the vault's file list once, not once per link", () => {
  const text = Array.from({ length: 50 }, () => "[[Old]]").join("\n");
  for (const format of ["shortest", "relative", "absolute"] as const) {
    const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New.md" });
    let scans = 0;
    // Every pass over the list reads its first path.
    const pathsAfter = new Proxy([...ctx.pathsAfter], {
      get(target, property, receiver) {
        if (property === "0") {
          scans += 1;
        }
        return Reflect.get(target, property, receiver) as unknown;
      },
    });
    const edits = rewriteLinks(text, "A.md", { ...ctx, pathsAfter, format });
    assert.equal(edits.length, 50);
    assert.ok(scans <= 1, `${format}: ${scans} passes over the file list`);
  }
});

test("a moved note's own links keep their text", () => {
  const text = "[sub/Deep](sub/Deep.md)";
  const ctx = context(
    { ...vault, "A.md": text },
    { "A.md": "notes/A.md" },
    "relative",
  );
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[sub/Deep](../sub/Deep.md)",
  );
});

test("links that do not touch a renamed file are left alone", () => {
  const text = "[[Other]] [[Missing]] [web](https://example.com)";
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New.md" });
  assert.deepEqual(rewriteLinks(text, "A.md", ctx), []);
});

test("a rename to a name with quotes keeps every frontmatter style valid", async () => {
  const { parseDocument } = await import("yaml");
  const text = [
    "---",
    "single: '[[Old]]'",
    'double: "[[Old]]"',
    "plain: see [[Old]] here",
    "list:",
    "  - '[[Old]]'",
    '  - "[[Old|shown]]"',
    "  - see [[Old]]",
    "flow: ['[[Old]]', \"[[Old]]\"]",
    "---",
    "[[Old]]",
  ].join("\n");
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": `It's "q".md` });
  const result = apply(text, rewriteLinks(text, "A.md", ctx));
  const yaml = result.split("---")[1]!;
  const document = parseDocument(yaml);
  assert.deepEqual(document.errors, []);
  const link = `[[It's "q"]]`;
  assert.deepEqual(document.toJS(), {
    single: link,
    double: link,
    plain: `see ${link} here`,
    list: [link, `[[It's "q"|shown]]`, `see ${link}`],
    flow: [link, link],
  });
  // Quoted values keep their quoting; the body is written as it is.
  assert.match(result, /^single: '\[\[It''s "q"\]\]'$/m);
  assert.match(result, /^double: "\[\[It's \\"q\\"\]\]"$/m);
  assert.match(result, /\n\[\[It's "q"\]\]$/);
});

test("a link to a name with an apostrophe in a single-quoted value is found and rewritten", () => {
  const text = ["---", "up: '[[Bob''s]]'", "---", ""].join("\n");
  const ctx = context(
    { ...vault, "Bob's.md": "", "A.md": text },
    { "Bob's.md": "Bob.md" },
  );
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    ["---", "up: '[[Bob]]'", "---", ""].join("\n"),
  );
});

test("a plain value that cannot hold the new name is written double-quoted", async () => {
  const { parse } = await import("yaml");
  const text = ["---", "up: see [[Old]]", "---", ""].join("\n");
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "a #b: c.md" });
  const result = apply(text, rewriteLinks(text, "A.md", ctx));
  // The name's `#` cannot be spelled in a wikilink, so the link is a Markdown
  // one; its text still holds ` #` and `: `, which a plain value cannot.
  const link = "[a #b: c](a%20%23b%3A%20c.md)";
  assert.equal(result, ["---", `up: "see ${link}"`, "---", ""].join("\n"));
  assert.deepEqual(parse(result.split("---")[1]!), { up: `see ${link}` });
});

test("a relative link to a note beside a root note of the same name keeps ./ and reads back", () => {
  const text = "[[Old]] [o](Old.md)";
  const notes = { "X.md": "", "notes/Old.md": "", "notes/Src.md": text };
  const ctx = context(notes, { "notes/Old.md": "notes/X.md" }, "relative");
  const result = apply(text, rewriteLinks(text, "notes/Src.md", ctx));
  assert.equal(result, "[[./X]] [o](./X.md)");
  const { index } = memoryVaults({
    "X.md": "",
    "notes/X.md": "",
    "notes/Src.md": result,
  });
  for (const link of vaultLinks(metadata(result))) {
    assert.equal(
      index.resolveLink(linkpathOf(link)!, "notes/Src.md")?.path,
      "notes/X.md",
    );
  }
  // With no root note of that name, the bare name is enough.
  const alone = context(
    { "notes/Old.md": "", "notes/Src.md": text },
    { "notes/Old.md": "notes/X.md" },
    "relative",
  );
  assert.equal(
    apply(text, rewriteLinks(text, "notes/Src.md", alone)),
    "[[X]] [o](X.md)",
  );
});

test("a CRLF note's property link is rewritten once, with its body link", () => {
  const text = '---\r\nup: "[[Old]]"\r\n---\r\n[[Old]]';
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    '---\r\nup: "[[New]]"\r\n---\r\n[[New]]',
  );
});

test("a link listed twice is rewritten once", async () => {
  const { linkRewriteEdits } =
    await import("../../../src/plugins/linkUpdates/yaml-safe-edits");
  const text = '---\nup: "[[Old]]"\n---\n';
  const rewrite = { from: 9, to: 16, rewrite: () => "[[New]]" };
  assert.deepEqual(linkRewriteEdits(text, [rewrite, rewrite]), [
    { from: 9, to: 16, insert: "[[New]]" },
  ]);
});

test("renaming a note with a colon rewrites its wikilinks, not a Markdown scheme destination", () => {
  const text =
    "See [[Meeting: notes]] and [[Meeting: notes#Heading]] and [app](<Meeting: notes>) and [[100% done]].";
  const notes = {
    "A.md": text,
    "Meeting: notes.md": "# Heading\n",
    "100% done.md": "",
  };
  const renamed = context(notes, { "Meeting: notes.md": "Agenda.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", renamed)),
    "See [[Agenda]] and [[Agenda#Heading]] and [app](<Meeting: notes>) and [[100% done]].",
  );
  const percent = context(notes, { "100% done.md": "Finished.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", percent)),
    "See [[Meeting: notes]] and [[Meeting: notes#Heading]] and [app](<Meeting: notes>) and [[Finished]].",
  );
});

// A wikilink cannot spell `#` (the subpath), `|` (the alias) or `]]` (its end),
// so a note renamed to such a name gets Markdown links instead of corrupted
// wikilinks that would name another file or none.
test("a wikilink to a name it cannot spell becomes a Markdown link that reads back", () => {
  const text = [
    "[[Old]] [[Old#Part|shown]] ![[Old]] ![[Old|200]] [m](Old.md)",
    "| [[Old\\|cell]] | [[Old]] |",
    "| - | - |",
  ].join("\n");
  for (const name of ["a#b", "a|b", "a]]b", "a]", "a#b|c]]"]) {
    const ctx = context({ ...vault, "A.md": text }, { "Old.md": `${name}.md` });
    const result = apply(text, rewriteLinks(text, "A.md", ctx));
    const { index } = memoryVaults({ "A.md": result, [`${name}.md`]: "" });
    assert.deepEqual(
      Object.fromEntries(index.resolvedLinks("A.md")),
      { [`${name}.md`]: 7 },
      `${name} written as ${result}`,
    );
  }
});

test("a wikilink turned into a Markdown link keeps its alias, subpath, embed mark and table row", () => {
  const text = [
    "[[Old]] [[Old#Part|shown]] ![[Old]] ![[Old|200]]",
    "| [[Old\\|cell]] | [[Old#a b\\|x\\|y]] |",
    "| - | - |",
  ].join("\n");
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "a#b|c.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    [
      "[a#b\\|c](a%23b%7Cc.md) [shown](a%23b%7Cc.md#Part) ![a#b\\|c](a%23b%7Cc.md) ![200](a%23b%7Cc.md)",
      "| [cell](a%23b%7Cc.md) | [x\\|y](a%23b%7Cc.md#a%20b) |",
      "| - | - |",
    ].join("\n"),
  );
});

test("a wikilink to a name it cannot spell becomes a Markdown link with the note's own extension and folder", () => {
  const text = "[[Old]] [[Old#Part]]";
  const renames = { "Old.md": "sub/a#b.MD" };
  const notes = { ...vault, "A.md": text };
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", context(notes, renames))),
    "[a#b](sub/a%23b.MD) [a#b#Part](sub/a%23b.MD#Part)",
  );
  assert.equal(
    apply(
      text,
      rewriteLinks(text, "A.md", context(notes, renames, "absolute")),
    ),
    "[sub/a#b](sub/a%23b.MD) [sub/a#b#Part](sub/a%23b.MD#Part)",
  );
});

test("interior brackets and carets stay in wikilinks to nested notes", () => {
  const text = "[[Old]] ![[Old]]";
  for (const name of ["a]b", "a[b", "a[[b", "a^b"]) {
    const ctx = context(
      { "notes/Old.md": "", "A.md": text },
      { "notes/Old.md": `notes/${name}.md` },
    );
    const result = apply(text, rewriteLinks(text, "A.md", ctx));
    assert.equal(result, `[[${name}]] ![[${name}]]`);
    const { index } = memoryVaults({
      "A.md": result,
      [`notes/${name}.md`]: "",
    });
    assert.deepEqual(Object.fromEntries(index.resolvedLinks("A.md")), {
      [`notes/${name}.md`]: 2,
    });
  }
});

test("a property link to a name a wikilink cannot spell becomes a Markdown link and the YAML stays valid", async () => {
  const { parseDocument } = await import("yaml");
  const text = ["---", 'up: "[[Old]]"', "plain: [[Old]]", "---", ""].join("\n");
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "a#b.md" });
  const result = apply(text, rewriteLinks(text, "A.md", ctx));
  const document = parseDocument(result.split("---")[1]!);
  assert.deepEqual(document.errors, []);
  assert.equal(document.toJS().up, "[a#b](a%23b.md)");
});

test("a caret in the renamed file is encoded separately from its block reference", () => {
  const text = "[[Old#^block|shown]]";
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "a^b]].md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[shown](a%5Eb%5D%5D.md#^block)",
  );
  const caret = context({ ...vault, "A.md": text }, { "Old.md": "a^b.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", caret)),
    "[[a^b#^block|shown]]",
  );
});

test("renaming to a pipe preserves existing Markdown links in a table", () => {
  const text = "| [Old](Old.md) | [shown](<Old.md>) |\n| - | - |";
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "a|b.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "| [a\\|b](a%7Cb.md) | [shown](<a%7Cb.md>) |\n| - | - |",
  );
});

test("a rewritten property link remains a backlink and follows the next rename", () => {
  const text = '---\nup: "[[Old]]"\n---';
  const renamed = "a]]b^.md";
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": renamed });
  const result = apply(text, rewriteLinks(text, "A.md", ctx));
  const notes = { "A.md": result, [renamed]: "" };
  const { index } = memoryVaults(notes);
  assert.deepEqual(Object.fromEntries(index.resolvedLinks("A.md")), {
    [renamed]: 1,
  });
  assert.equal(
    apply(
      result,
      rewriteLinks(result, "A.md", context(notes, { [renamed]: "End.md" })),
    ),
    '---\nup: "[End](End.md)"\n---',
  );
});

test("fallback destinations reach a nested note in every link format", () => {
  const source = "journal/daily/Home.md";
  const text = "[[Old|Guide]]";
  const notes = { [source]: text, "notes/Old.md": "" };
  const renames = { "notes/Old.md": "notes/A#B.md" };
  for (const [format, path] of [
    ["shortest", "notes/A%23B.md"],
    ["absolute", "notes/A%23B.md"],
    ["relative", "../../notes/A%23B.md"],
  ] as const) {
    assert.equal(
      apply(text, rewriteLinks(text, source, context(notes, renames, format))),
      `[Guide](${path})`,
    );
  }
});

test("a renamed PDF embed keeps its page and height in both link syntaxes", () => {
  const text = "![[Old.pdf#page=3&height=400]]";
  const notes = { "Home.md": text, "notes/Old.pdf": "" };
  for (const [name, expected] of [
    ["A^B.pdf", "![[A^B.pdf#page=3&height=400]]"],
    [
      "A#B.pdf",
      "![A#B.pdf#page=3&height=400](notes/A%23B.pdf#page=3&height=400)",
    ],
  ] as const) {
    const ctx = context(notes, { "notes/Old.pdf": `notes/${name}` });
    const result = apply(text, rewriteLinks(text, "Home.md", ctx));
    assert.equal(result, expected);
    assert.deepEqual(parsePdfEmbedSubpath(metadata(result).embeds[0]!.link), {
      page: 3,
      height: 400,
    });
  }
});

test("property renames leave identical examples in code spans intact", () => {
  for (const [old, renamed] of [
    ["[Guide](Old.md)", "[Guide](New.md)"],
    ["[[Old]]", "[[New]]"],
  ]) {
    const text =
      "---\ndescription: Type `" + old + "` to insert " + old + "\n---";
    const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New.md" });
    assert.equal(
      apply(text, rewriteLinks(text, "A.md", ctx)),
      text.replace("insert " + old, "insert " + renamed),
    );
  }
});

test("folded YAML keeps code examples and rewrites the identical live links", () => {
  const text = [
    "---",
    "description: >-",
    "  Type `[[Old]] [Guide](Old.md)`",
    "  to insert [[Old]] and [Guide](Old.md)",
    "---",
  ].join("\n");
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    text.replace(
      "insert [[Old]] and [Guide](Old.md)",
      "insert [[New]] and [Guide](New.md)",
    ),
  );
});

test("a converted link still opens its nested target after a second rename", () => {
  const text = "[[Old|Guide]]";
  const first = context(
    { "Home.md": text, "sub/Old.md": "" },
    { "sub/Old.md": "sub/A#B.md" },
  );
  const converted = apply(text, rewriteLinks(text, "Home.md", first));
  const second = context(
    { "Home.md": converted, "sub/A#B.md": "" },
    { "sub/A#B.md": "sub/New.md" },
  );
  assert.equal(
    apply(converted, rewriteLinks(converted, "Home.md", second)),
    "[Guide](sub/New.md)",
  );
});
