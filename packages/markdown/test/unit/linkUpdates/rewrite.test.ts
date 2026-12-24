import test from "node:test";
import assert from "node:assert/strict";
import { parsePdfEmbedSubpath } from "../../../src/plugins/embeds/pdf-subpath";
import { metadata } from "../../../src/markdown/metadata";
import {
  linkpathOf,
  vaultLinks,
} from "../../../src/markdown/metadata/linkpaths";
import { linkSource } from "../../../src/plugins/linkUpdates/link-source";
import { rewriteLinks } from "../../../src/plugins/linkUpdates/rewrite";
import type { RewriteContext } from "../../../src/plugins/linkUpdates/rewrite";
import { memoryVaults } from "../views/fakes";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";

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
  const pathsAfter = index
    .files()
    .map((file) => map.get(file.path) ?? file.path);
  const afterRename = index.resolverFor(pathsAfter);
  return {
    renames: map,
    resolve: (linkpath, source, syntax) =>
      index.resolveLink(linkpath, source, syntax)?.path,
    resolveAfter: (linkpath, source, syntax) =>
      afterRename(linkpath, source, syntax)?.path,
    pathsAfter,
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

test("a moved note rewrites its own ./ links, not vault-path links or bare names (Obsidian 1.15.1)", () => {
  const text = "[[./Other]] [[sub/Deep]] [[Other]]";
  const ctx = context(
    { ...vault, "A.md": text },
    { "A.md": "sub/A.md" },
    "relative",
  );
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[[../Other]] [[sub/Deep]] [[Other]]",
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
      '[b](New%20%281%29.md "Title")',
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

test("a bare destination encodes every parenthesis", () => {
  const text = "[a](Old.md)";
  const written = {
    "New).md": "[a](New%29.md)",
    "New(.md": "[a](New%28.md)",
    "a (1) b).md": "[a](a%20%281%29%20b%29.md)",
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
      "[New](/New.md) [New](/New.md) [New](/New.md) [mine](/New.md)",
      "[lib/Deeper](/lib/Deeper.md) [[lib/Deeper|Deeper]] [[lib/Deeper|mine]]",
      // Without a folder in the link, Obsidian keeps a wikilink's alias.
      "[[New|Old]] [[lib/Deeper\\|Deeper]] ![photo.png](/photo.png)",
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
      "[[lib/New.v2|New.v2]] [New.v2](/lib/New.v2.md) [[lib/photo.v2.png|photo.v2.png]]",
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
    "[a\\[b\\]\\\\c](/a[b]%5Cc.md) ![a\\[b\\]\\\\c](/a[b]%5Cc.md) [lib/De\\]ep](/lib/De]ep.md)",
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
    "[Final](/Final.md) [lib/Last](/lib/Last.md)",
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
      '[a](New%20%281%29.md "Say \\"hello\\"")',
      "[b](New%20%281%29.md 'it\\'s')",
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
  const text = "[sub/Deep](./sub/Deep.md)";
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
    '  - "[[Old]] [o](Old.md)"',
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
    // A link inside other text is no link, as in Obsidian.
    plain: "see [[Old]] here",
    list: [link, `[[It's "q"|shown]]`, "see [[Old]]", "[[Old]] [o](Old.md)"],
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

test("a Markdown link in a property is rewritten in the value's own quoting, percent-encoded as in the body", async () => {
  const { parse } = await import("yaml");
  const text = [
    "---",
    "single: '[Old](Old.md)'",
    'double: "[shown](Old.md#a%20b)"',
    "literal: |",
    "  [o](<Old.md>)",
    "folded: >-",
    "  [Old](Old.md)",
    "inside: see [o](Old.md)",
    "---",
    "[Old](Old.md)",
  ].join("\n");
  const name = `It's #"q".md`;
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": name });
  const result = apply(text, rewriteLinks(text, "A.md", ctx));
  const encoded = `It's%20%23"q".md`;
  const body = `[It's #"q"](${encoded})`;
  assert.deepEqual(parse(result.split("---")[1]!), {
    single: body,
    double: `[shown](${encoded}#a%20b)`,
    literal: `[o](<It's %23"q".md>)\n`,
    folded: body,
    inside: "see [o](Old.md)",
  });
  assert.ok(result.endsWith(`\n${body}`), result);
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
  // Shortest path: the name alone is unique.
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", context(notes, renames))),
    "[a#b](a%23b.MD) [a#b#Part](a%23b.MD#Part)",
  );
  assert.equal(
    apply(
      text,
      rewriteLinks(text, "A.md", context(notes, renames, "absolute")),
    ),
    "[sub/a#b](/sub/a%23b.MD) [sub/a#b#Part](/sub/a%23b.MD#Part)",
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
    "[shown](a^b]].md#^block)",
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

test("fallback destinations reach a nested note in every link format", () => {
  const source = "journal/daily/Home.md";
  const text = "[[Old|Guide]]";
  const notes = { [source]: text, "notes/Old.md": "" };
  const renames = { "notes/Old.md": "notes/A#B.md" };
  for (const [format, path] of [
    ["shortest", "A%23B.md"],
    ["absolute", "/notes/A%23B.md"],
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
    ["A#B.pdf", "![A#B.pdf#page=3&height=400](A%23B.pdf#page=3&height=400)"],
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

test("a second rename uses the configured shortest spelling for a converted link", () => {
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
    "[Guide](New.md)",
  );
});

test("renaming a target preserves the closing fence after a folded property link", () => {
  const text =
    "---\ntitle: Index\ndescription: >-\n  [one\n  two](Old.md)\n---\nBody";
  const ctx = context(
    { "Index.md": text, "Old.md": "" },
    { "Old.md": "New.md" },
  );
  assert.equal(apply(text, rewriteLinks(text, "Index.md", ctx)), text);
});

test("renaming a root note leaves a neighboring Markdown property link alone", () => {
  const text = '---\nrelated: "[Plan](Plan.md)"\n---';
  const ctx = context(
    { "proj/Index.md": text, "proj/Plan.md": "", "Plan.md": "" },
    { "Plan.md": "Root.md" },
  );
  assert.deepEqual(rewriteLinks(text, "proj/Index.md", ctx), []);
});

test("shortest keeps the vault path when a renamed neighbor has a namesake", () => {
  const text = "[Plan](Old.md)";
  const ctx = context(
    { "proj/Index.md": text, "proj/Old.md": "", "archive/Plan.md": "" },
    { "proj/Old.md": "proj/Plan.md" },
  );
  assert.equal(
    apply(text, rewriteLinks(text, "proj/Index.md", ctx)),
    "[Plan](proj/Plan.md)",
  );
});

// The expected texts below were measured in Obsidian 1.15.1 (Automatically
// update internal links on, Use Markdown links on): the files were renamed
// with `fileManager.renameFile` in a disposable vault, once for each New link
// format, and the notes read back.
type Expected = Record<RewriteContext["format"], string[]>;
const FORMATS = ["shortest", "relative", "absolute"] as const;

const ROOTED_LINKS = [
  "[a](/folder/note.md)",
  "[b](/folder/note.md#Heading)",
  "[c](folder/note.md)",
  "[[folder/note]]",
  '[d](/folder/note.md "title")',
  "[e](/folder/note)",
  "[note](/folder/note.md)",
].join("\n");

test("a rooted link to a renamed note is written in the link format and keeps its slash", () => {
  const base = {
    "folder/note.md": "# Heading\n",
    "folder/sub.md": "",
    "other/seed.md": "",
    "deep/dir/seed.md": "",
  };
  const cases: [string, Record<string, string>, Expected][] = [
    [
      "src.md",
      { "folder/note.md": "other/note.md" },
      {
        shortest: [
          "[a](/other/note.md)",
          "[b](/other/note.md#Heading)",
          "[c](note.md)",
          "[[note]]",
          '[d](/other/note.md "title")',
          "[e](/other/note.md)",
          "[note](/other/note.md)",
        ],
        relative: [
          "[a](/other/note.md)",
          "[b](/other/note.md#Heading)",
          "[c](other/note.md)",
          "[[other/note]]",
          '[d](/other/note.md "title")',
          "[e](/other/note.md)",
          "[note](/other/note.md)",
        ],
        absolute: [
          "[a](/other/note.md)",
          "[b](/other/note.md#Heading)",
          "[c](/other/note.md)",
          "[[other/note]]",
          '[d](/other/note.md "title")',
          "[e](/other/note.md)",
          "[note](/other/note.md)",
        ],
      },
    ],
    [
      "deep/dir/src.md",
      { "folder/note.md": "other/Renamed Note.md" },
      {
        shortest: [
          "[a](/other/Renamed%20Note.md)",
          "[b](/other/Renamed%20Note.md#Heading)",
          "[c](Renamed%20Note.md)",
          "[[Renamed Note]]",
          '[d](/other/Renamed%20Note.md "title")',
          "[e](/other/Renamed%20Note.md)",
          "[Renamed Note](/other/Renamed%20Note.md)",
        ],
        relative: [
          "[a](/other/Renamed%20Note.md)",
          "[b](/other/Renamed%20Note.md#Heading)",
          "[c](../../other/Renamed%20Note.md)",
          "[[../../other/Renamed Note]]",
          '[d](/other/Renamed%20Note.md "title")',
          "[e](/other/Renamed%20Note.md)",
          "[Renamed Note](/other/Renamed%20Note.md)",
        ],
        absolute: [
          "[a](/other/Renamed%20Note.md)",
          "[b](/other/Renamed%20Note.md#Heading)",
          "[c](/other/Renamed%20Note.md)",
          "[[other/Renamed Note]]",
          '[d](/other/Renamed%20Note.md "title")',
          "[e](/other/Renamed%20Note.md)",
          "[Renamed Note](/other/Renamed%20Note.md)",
        ],
      },
    ],
    [
      "deep/dir/src.md",
      { "folder/note.md": "folder/note2.md" },
      {
        shortest: [
          "[a](/folder/note2.md)",
          "[b](/folder/note2.md#Heading)",
          "[c](note2.md)",
          "[[note2]]",
          '[d](/folder/note2.md "title")',
          "[e](/folder/note2.md)",
          "[note2](/folder/note2.md)",
        ],
        relative: [
          "[a](/folder/note2.md)",
          "[b](/folder/note2.md#Heading)",
          "[c](../../folder/note2.md)",
          "[[../../folder/note2]]",
          '[d](/folder/note2.md "title")',
          "[e](/folder/note2.md)",
          "[note2](/folder/note2.md)",
        ],
        absolute: [
          "[a](/folder/note2.md)",
          "[b](/folder/note2.md#Heading)",
          "[c](/folder/note2.md)",
          "[[folder/note2]]",
          '[d](/folder/note2.md "title")',
          "[e](/folder/note2.md)",
          "[note2](/folder/note2.md)",
        ],
      },
    ],
    [
      "src.md",
      {
        "folder/note.md": "dest/folder/note.md",
        "folder/sub.md": "dest/folder/sub.md",
      },
      {
        shortest: [
          "[a](/dest/folder/note.md)",
          "[b](/dest/folder/note.md#Heading)",
          "[c](note.md)",
          "[[note]]",
          '[d](/dest/folder/note.md "title")',
          "[e](/dest/folder/note.md)",
          "[note](/dest/folder/note.md)",
        ],
        relative: [
          "[a](/dest/folder/note.md)",
          "[b](/dest/folder/note.md#Heading)",
          "[c](dest/folder/note.md)",
          "[[dest/folder/note]]",
          '[d](/dest/folder/note.md "title")',
          "[e](/dest/folder/note.md)",
          "[note](/dest/folder/note.md)",
        ],
        absolute: [
          "[a](/dest/folder/note.md)",
          "[b](/dest/folder/note.md#Heading)",
          "[c](/dest/folder/note.md)",
          "[[dest/folder/note]]",
          '[d](/dest/folder/note.md "title")',
          "[e](/dest/folder/note.md)",
          "[note](/dest/folder/note.md)",
        ],
      },
    ],
  ];
  for (const [source, renames, expected] of cases) {
    const notes = { ...base, [source]: ROOTED_LINKS };
    for (const format of FORMATS) {
      assert.equal(
        apply(
          ROOTED_LINKS,
          rewriteLinks(ROOTED_LINKS, source, context(notes, renames, format)),
        ),
        expected[format].join("\n"),
        `${format}: ${source}, ${Object.values(renames)[0]}`,
      );
    }
  }
});

test("a moved note keeps its rooted, vault-path and wikilink links as written (Obsidian 1.15.1)", () => {
  const text = [
    "[w](/folder/note.md)",
    "[p](folder/note.md)",
    "[[folder/note]]",
    "[s](/deep/z.md)",
    // Above the vault root a `..` is dropped, so from a folder one level down
    // this names the same note as it does from the root.
    "[u](../folder/note.md)",
  ].join("\n");
  const notes = {
    "folder/note.md": "",
    "deep/z.md": "",
    "other/seed.md": "",
    "dest/seed.md": "",
    "src.md": text,
  };
  for (const destination of ["other/src.md", "deep/src.md", "dest/src.md"]) {
    for (const format of FORMATS) {
      const ctx = context(notes, { "src.md": destination }, format);
      assert.deepEqual(
        rewriteLinks(text, "src.md", ctx),
        [],
        `${format}: ${destination}`,
      );
    }
  }
});

test("a moved note keeps a link to a note in the folder it moves to (Obsidian 1.15.1)", () => {
  const text = "[[folder/note|alias]] [w](/folder/note.md) [[folder/note]]";
  const notes = { "folder/note.md": "", "src.md": text };
  for (const format of FORMATS) {
    const ctx = context(notes, { "src.md": "folder/src.md" }, format);
    assert.deepEqual(rewriteLinks(text, "src.md", ctx), [], format);
  }
});

test("a moved note's ./ and ../ links are rewritten when they would name another path (Obsidian 1.15.1)", () => {
  const text = [
    "[1](../x.md)",
    "[2](../../x.md)",
    "[3](./x.md)",
    "[4](../../../x.md)",
    "[5](../../../../x.md)",
    "[[../x]]",
  ].join("\n");
  const notes = {
    "a/b/x.md": "",
    "a/z/x.md": "",
    "a/b/c/x.md": "",
    "a/x.md": "",
    "x.md": "",
    "a/b/d/x.md": "",
    "a/b/d/e/seed.md": "",
    "a/b/c2/x.md": "",
    "a/z/c/seed.md": "",
    "a/b/c/src.md": text,
  };
  // From a/b/c, `../x.md` names a/b/x.md, `../../x.md` names a/x.md and
  // `../../../x.md` names x.md; a fourth `..` above the root is dropped.
  // Moved to a/b/c2, a sibling, `../` and `../../` still name those notes and
  // keep their text, while `./x.md` would now name a/b/c2/x.md and does not.
  const moves: [string, Expected][] = [
    // Obsidian writes `x.md` and `[[x]]` for the first and last link in the relative
    // format, which read back as the root note x.md; VSCodian keeps their `./`.
    [
      "a/b/src.md",
      {
        shortest: [
          "[1](a/b/x.md)",
          "[2](a/x.md)",
          "[3](a/b/c/x.md)",
          "[4](../../../x.md)",
          "[5](../../../../x.md)",
          "[[a/b/x]]",
        ],
        relative: [
          "[1](./x.md)",
          "[2](../x.md)",
          "[3](c/x.md)",
          "[4](../../../x.md)",
          "[5](../../../../x.md)",
          "[[./x]]",
        ],
        absolute: [
          "[1](/a/b/x.md)",
          "[2](/a/x.md)",
          "[3](/a/b/c/x.md)",
          "[4](../../../x.md)",
          "[5](../../../../x.md)",
          "[[a/b/x]]",
        ],
      },
    ],
    [
      "a/b/c2/src.md",
      {
        shortest: [
          "[1](../x.md)",
          "[2](../../x.md)",
          "[3](a/b/c/x.md)",
          "[4](../../../x.md)",
          "[5](../../../../x.md)",
          "[[../x]]",
        ],
        relative: [
          "[1](../x.md)",
          "[2](../../x.md)",
          "[3](../c/x.md)",
          "[4](../../../x.md)",
          "[5](../../../../x.md)",
          "[[../x]]",
        ],
        absolute: [
          "[1](../x.md)",
          "[2](../../x.md)",
          "[3](/a/b/c/x.md)",
          "[4](../../../x.md)",
          "[5](../../../../x.md)",
          "[[../x]]",
        ],
      },
    ],
    [
      "a/b/d/e/src.md",
      {
        shortest: [
          "[1](a/b/x.md)",
          "[2](a/x.md)",
          "[3](a/b/c/x.md)",
          "[4](x.md)",
          "[5](../../../../x.md)",
          "[[a/b/x]]",
        ],
        relative: [
          "[1](../../x.md)",
          "[2](../../../x.md)",
          "[3](../../c/x.md)",
          "[4](../../../../x.md)",
          "[5](../../../../x.md)",
          "[[../../x]]",
        ],
        absolute: [
          "[1](/a/b/x.md)",
          "[2](/a/x.md)",
          "[3](/a/b/c/x.md)",
          "[4](/x.md)",
          "[5](../../../../x.md)",
          "[[a/b/x]]",
        ],
      },
    ],
    [
      "a/z/c/src.md",
      {
        shortest: [
          "[1](a/b/x.md)",
          "[2](../../x.md)",
          "[3](a/b/c/x.md)",
          "[4](../../../x.md)",
          "[5](../../../../x.md)",
          "[[a/b/x]]",
        ],
        relative: [
          "[1](../../b/x.md)",
          "[2](../../x.md)",
          "[3](../../b/c/x.md)",
          "[4](../../../x.md)",
          "[5](../../../../x.md)",
          "[[../../b/x]]",
        ],
        absolute: [
          "[1](/a/b/x.md)",
          "[2](../../x.md)",
          "[3](/a/b/c/x.md)",
          "[4](../../../x.md)",
          "[5](../../../../x.md)",
          "[[a/b/x]]",
        ],
      },
    ],
  ];
  for (const [destination, expected] of moves) {
    for (const format of FORMATS) {
      const ctx = context(notes, { "a/b/c/src.md": destination }, format);
      assert.equal(
        apply(text, rewriteLinks(text, "a/b/c/src.md", ctx)),
        expected[format].join("\n"),
        `${format}: ${destination}`,
      );
    }
  }
});

test("moving a folder rewrites links between its notes and to them, not a rooted link out of it (Obsidian 1.15.1)", () => {
  const inside = [
    "[sib](/proj/A/tasks.md)",
    "[sib2](tasks.md)",
    "[sib3](./tasks.md)",
    "[[tasks]]",
    "[out](/areas/X.md)",
    "[out2](../../areas/X.md)",
    "[[X]]",
  ].join("\n");
  const outside = [
    "[a](/proj/A/overview.md)",
    "[b](/proj/A/tasks.md#H)",
    "[c](proj/A/tasks.md)",
  ].join("\n");
  const notes = {
    "proj/A/overview.md": inside,
    "proj/A/tasks.md": "# H\n",
    "areas/X.md": "",
    "areas/Index.md": outside,
    "arch/seed.md": "",
  };
  const renames = {
    "proj/A/overview.md": "arch/A/overview.md",
    "proj/A/tasks.md": "arch/A/tasks.md",
  };
  const insideExpected: Expected = {
    shortest: [
      "[sib](/arch/A/tasks.md)",
      "[sib2](tasks.md)",
      "[sib3](tasks.md)",
      "[[tasks]]",
      "[out](/areas/X.md)",
      "[out2](../../areas/X.md)",
      "[[X]]",
    ],
    relative: [
      "[sib](/arch/A/tasks.md)",
      "[sib2](tasks.md)",
      "[sib3](tasks.md)",
      "[[tasks]]",
      "[out](/areas/X.md)",
      "[out2](../../areas/X.md)",
      "[[X]]",
    ],
    absolute: [
      "[sib](/arch/A/tasks.md)",
      "[sib2](/arch/A/tasks.md)",
      "[sib3](/arch/A/tasks.md)",
      "[[arch/A/tasks]]",
      "[out](/areas/X.md)",
      "[out2](../../areas/X.md)",
      "[[X]]",
    ],
  };
  const outsideExpected: Expected = {
    shortest: [
      "[a](/arch/A/overview.md)",
      "[b](/arch/A/tasks.md#H)",
      "[c](tasks.md)",
    ],
    relative: [
      "[a](/arch/A/overview.md)",
      "[b](/arch/A/tasks.md#H)",
      "[c](../arch/A/tasks.md)",
    ],
    absolute: [
      "[a](/arch/A/overview.md)",
      "[b](/arch/A/tasks.md#H)",
      "[c](/arch/A/tasks.md)",
    ],
  };
  for (const format of FORMATS) {
    const ctx = context(notes, renames, format);
    assert.equal(
      apply(inside, rewriteLinks(inside, "proj/A/overview.md", ctx)),
      insideExpected[format].join("\n"),
      `${format}: inside`,
    );
    assert.equal(
      apply(outside, rewriteLinks(outside, "areas/Index.md", ctx)),
      outsideExpected[format].join("\n"),
      `${format}: outside`,
    );
  }
});

test("a moved note's ../ link above the vault root keeps its text; a ./ link that now names another note does not (Obsidian 1.15.1)", () => {
  // `../X.md` and `[[../X]]` in a root note name the root's X.md after the
  // note moves up out of `notes/`, so they stay. `./Y.md` named notes/Y.md and
  // would now name the root's Y.md, so it is written for notes/Y.md.
  const text = "[X](../X.md)\n[[../X]]\n[Y](./Y.md)";
  const notes = {
    "X.md": "",
    "Y.md": "",
    "notes/Y.md": "",
    "notes/A.md": text,
  };
  const expected: Expected = {
    shortest: ["[X](../X.md)", "[[../X]]", "[Y](notes/Y.md)"],
    relative: ["[X](../X.md)", "[[../X]]", "[Y](notes/Y.md)"],
    absolute: ["[X](../X.md)", "[[../X]]", "[Y](/notes/Y.md)"],
  };
  for (const format of FORMATS) {
    const ctx = context(notes, { "notes/A.md": "A.md" }, format);
    assert.equal(
      apply(text, rewriteLinks(text, "notes/A.md", ctx)),
      expected[format].join("\n"),
      format,
    );
  }
});

test("a moved note's ../ link that no longer resolves is rewritten (Obsidian 1.15.1)", () => {
  const text = "[u](../folder/note.md)\n[[../folder/note]]";
  const notes = {
    "folder/note.md": "",
    "deep/dir/seed.md": "",
    "src.md": text,
  };
  const expected: Expected = {
    shortest: ["[u](note.md)", "[[note]]"],
    relative: ["[u](../../folder/note.md)", "[[../../folder/note]]"],
    absolute: ["[u](/folder/note.md)", "[[folder/note]]"],
  };
  for (const format of FORMATS) {
    const ctx = context(notes, { "src.md": "deep/dir/src.md" }, format);
    assert.equal(
      apply(text, rewriteLinks(text, "src.md", ctx)),
      expected[format].join("\n"),
      format,
    );
  }
});

test("a moved note's folder-qualified link is rewritten when the new folder holds a file at the same path (Obsidian 1.15.1)", () => {
  const text = [
    "![i](assets/image.png)",
    "![[assets/image.png]]",
    "[l](assets/image.png)",
  ].join("\n");
  const notes = {
    "old/assets/image.png": "",
    "new/assets/image.png": "",
    "old/A.md": text,
  };
  const expected: Expected = {
    shortest: [
      "![i](old/assets/image.png)",
      "![[old/assets/image.png]]",
      "[l](old/assets/image.png)",
    ],
    relative: [
      "![i](../old/assets/image.png)",
      "![[../old/assets/image.png]]",
      "[l](../old/assets/image.png)",
    ],
    absolute: [
      "![i](/old/assets/image.png)",
      "![[old/assets/image.png]]",
      "[l](/old/assets/image.png)",
    ],
  };
  for (const format of FORMATS) {
    const ctx = context(notes, { "old/A.md": "new/A.md" }, format);
    assert.equal(
      apply(text, rewriteLinks(text, "old/A.md", ctx)),
      expected[format].join("\n"),
      format,
    );
  }
});

test("a moved note's folder-qualified link keeps its text when the new folder holds no file at that path (Obsidian 1.15.1)", () => {
  const text = "![i](assets/image.png)\n![[assets/image.png]]";
  const notes = {
    "old/assets/image.png": "",
    "old/A.md": text,
    "new/seed.md": "",
  };
  for (const format of FORMATS) {
    const ctx = context(notes, { "old/A.md": "new/A.md" }, format);
    assert.deepEqual(rewriteLinks(text, "old/A.md", ctx), [], format);
  }
});

test("a moved note's link by name or by folder and name is rewritten when a nearer file of that name answers it (Obsidian 1.15.1)", () => {
  const cases: [Record<string, string>, string, Expected][] = [
    [
      { "old/B.md": "", "new/B.md": "" },
      "[[B]]\n[b](B.md)",
      {
        shortest: ["[[old/B]]", "[b](old/B.md)"],
        relative: ["[[../old/B]]", "[b](../old/B.md)"],
        absolute: ["[[old/B]]", "[b](/old/B.md)"],
      },
    ],
    [
      { "old/sub/N.md": "", "new/sub/N.md": "" },
      "[[sub/N]]\n[n](sub/N.md)",
      {
        shortest: ["[[old/sub/N]]", "[n](old/sub/N.md)"],
        relative: ["[[../old/sub/N]]", "[n](../old/sub/N.md)"],
        absolute: ["[[old/sub/N]]", "[n](/old/sub/N.md)"],
      },
    ],
  ];
  for (const [files, text, expected] of cases) {
    const notes = { ...files, "old/A.md": text };
    for (const format of FORMATS) {
      const ctx = context(notes, { "old/A.md": "new/A.md" }, format);
      assert.equal(
        apply(text, rewriteLinks(text, "old/A.md", ctx)),
        expected[format].join("\n"),
        format,
      );
    }
  }
});

test("a bare . or .. link in a moved note names no file and is left alone (Obsidian 1.15.1)", () => {
  const text = [
    "[here](.)",
    "[up](..)",
    "[here2](./)",
    "[up2](../)",
    "[[.]]",
    "[[..]]",
  ].join("\n");
  const notes = { "sib/A.md": text, "sib.md": "", "root/seed.md": "" };
  for (const format of FORMATS) {
    const ctx = context(notes, { "sib/A.md": "root/A.md" }, format);
    assert.deepEqual(rewriteLinks(text, "sib/A.md", ctx), [], format);
  }
});

test("a moved note still opens a root file shadowed by a new sibling", () => {
  const text = "[x](X.md)";
  for (const format of FORMATS) {
    const ctx = context(
      { "X.md": "", "old/A.md": text, "new/X.md": "" },
      { "old/A.md": "new/A.md" },
      format,
    );
    const path = format === "relative" ? "../X.md" : "/X.md";
    assert.equal(
      apply(text, rewriteLinks(text, "old/A.md", ctx)),
      `[x](${path})`,
      format,
    );
    assert.equal(ctx.resolveAfter(path, "new/A.md", "markdown"), "X.md");
  }
});

test("relative wikilinks keep the note extension when an attachment shadows the stem", () => {
  const text = "[[Old]]";
  const ctx = context(
    { "folder/A.md": text, "Old.md": "", "folder/B.pdf": "" },
    { "Old.md": "folder/B.pdf.md" },
    "relative",
  );
  assert.equal(
    apply(text, rewriteLinks(text, "folder/A.md", ctx)),
    "[[folder/B.pdf.md]]",
  );
});

test("renaming a linked image's destination keeps the image, also when both move", () => {
  const text =
    "[![Cover](pic.png)](Old.md) [![b](https://x.io/b.svg)](Old.md) [![c (1)](pic.png)](Old.md)";
  const notes = { ...vault, "A.md": text };
  const outer = context(notes, { "Old.md": "New.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", outer)),
    "[![Cover](pic.png)](New.md) [![b](https://x.io/b.svg)](New.md) [![c (1)](pic.png)](New.md)",
  );
  const both = context(notes, { "Old.md": "New.md", "pic.png": "art.png" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", both)),
    "[![Cover](art.png)](New.md) [![b](https://x.io/b.svg)](New.md) [![c (1)](art.png)](New.md)",
  );
});

/** As `context`, in a vault where a folder link opens its `index.md`. */
function folderNoteContext(
  notes: Record<string, string>,
  renames: Record<string, string>,
): RewriteContext {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "index.md",
    linkFormat: "shortest",
  });
  index.replaceFiles(
    Object.keys(notes).map((path) => ({
      uri: `file:///vault/${path}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  const map = new Map(Object.entries(renames));
  const pathsAfter = Object.keys(notes).map((path) => map.get(path) ?? path);
  const after = index.resolverFor(pathsAfter);
  return {
    renames: map,
    resolve: (linkpath, source, syntax) =>
      index.resolveLink(linkpath, source, syntax)?.path,
    resolveAfter: (linkpath, source, syntax) =>
      after(linkpath, source, syntax)?.path,
    pathsAfter,
    format: "shortest",
  };
}

test("a link to a folder note keeps naming its folder when the folder is renamed", () => {
  const text =
    "[[Projects]] [[Projects|mine]] [p](Projects/) [q](Projects) [[Projects/index]] [[sub/Area]]";
  const notes = {
    "Projects/index.md": "",
    "sub/Area/index.md": "",
    "A.md": text,
  };
  const ctx = folderNoteContext(notes, {
    "Projects/index.md": "Work/index.md",
    "sub/Area/index.md": "sub/Zone/index.md",
  });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[[Work]] [[Work|mine]] [p](Work/) [q](Work) [[Work/index]] [[sub/Zone]]",
  );
});

test("a link holding many images that fails to parse is given up at once", () => {
  const original = `[${"![a](b)".repeat(24)} x`;
  const started = performance.now();
  assert.equal(linkSource(original), undefined);
  assert.ok(performance.now() - started < 200);
});

test("a linked image with an escaped bracket in its alt text stays", () => {
  const text = "[![a\\]](pic.png)](Old.md)";
  const ctx = context({ ...vault, "A.md": text }, { "Old.md": "New.md" });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[![a\\]](pic.png)](New.md)",
  );
});

test("text naming a folder follows its rename whether or not the link ends in a slash", () => {
  const text =
    "[Projects](Projects/) [Projects](Projects) [mine](Projects/) [Projects/](Projects/)";
  const notes = { "Projects/index.md": "", "A.md": text };
  const ctx = folderNoteContext(notes, {
    "Projects/index.md": "Work/index.md",
  });
  assert.equal(
    apply(text, rewriteLinks(text, "A.md", ctx)),
    "[Work](Work/) [Work](Work) [mine](Work/) [Projects/](Work/)",
  );
});
