import assert from "node:assert/strict";
import test from "node:test";
import { embedFor, linkToFile } from "../../src/attachments/embed";
import { metadata } from "../../src/markdown/metadata";
import { linkpathOf } from "../../src/markdown/metadata/linkpaths";
import { linkTrigger } from "../../src/markdown/link-trigger";
import { rewriteLinks } from "../../src/plugins/linkUpdates/rewrite";
import { SuggestionIndex } from "../../src/plugins/suggest/sources";
import { MemoryVaultIndex } from "../../src/plugins/vault/memory-index";
import type { LinkFormat } from "../../src/plugins/vault/link-text";
import { nativeLinks } from "../../src/shared/native-links";
import { noteLink } from "../../src/shared/note-link";

function vaultOf(
  notes: Record<string, string>,
  linkFormat: LinkFormat = "shortest",
) {
  const index = new MemoryVaultIndex({
    root: "memory:///v",
    folderNote: "",
    linkFormat,
  });
  index.replaceFiles(
    Object.keys(notes).map((path) => ({
      uri: `memory:///v/${path}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  for (const [path, text] of Object.entries(notes)) {
    if (path.endsWith(".md")) {
      index.setMetadata(path, metadata(text));
    }
  }
  return index;
}

/** What accepting the first suggestion for `before` writes, Wikilinks off. */
function suggested(
  index: MemoryVaultIndex,
  source: string,
  before: string,
): string {
  const first = new SuggestionIndex(index)
    .query(source, linkTrigger(before)!, false)
    .find((item) => item.detail !== source);
  assert.ok(first, before);
  return first.insert;
}

/**
 * The path of a bare destination as Obsidian 1.16.2 reads it (spaces and
 * parentheses, escapes and entities, percent sequences but for the reserved
 * ones, a `:` outside `./` and `../` being external); undefined when it is no
 * link into the vault.
 */
function obsidianReads(destination: string): string | undefined {
  let depth = 0;
  for (const character of destination) {
    depth += character === "(" ? 1 : character === ")" ? -1 : 0;
    if (depth < 0 || character === " ") {
      return undefined;
    }
  }
  const unescaped = destination
    .replace(/\\(\p{P}|\p{S})/gu, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&copy;/g, "©");
  let decoded: string;
  try {
    decoded = decodeURI(unescaped);
  } catch {
    return undefined;
  }
  const isInternal = /^\.\.?\//.test(decoded) || !decoded.includes(":");
  return depth === 0 && isInternal ? decoded.split("#")[0] : undefined;
}

const destinationOf = (link: string) => /\]\((.*)\)$/u.exec(link)![1]!;

const NAMES = [
  "笔记 one.md",
  "日本 😀.md",
  "Plan (v2) [draft].md",
  "a(b.md",
  "a)b.md",
  "100% sure.md",
  "a%20b.md",
  "R&D + 'x', y;z=@.md",
  "a<b>c.md",
  "a|b.md",
  "back`tick.md",
  "x`y`z.md",
  "全角\u3000空格.md",
  "a&amp;b.md",
  "&copy;.md",
  'say"x".md',
  "$1 & $2.md",
  "==a== *b* _c_ ~d~ ^e {f}.md",
  "[[x]].md",
  "what? #1.md",
];

test("every written destination reads back to its file, in VSCodian and in Obsidian", () => {
  for (const name of NAMES) {
    const link = `[x](${suggested(vaultOf({ "Home.md": "", [name]: "" }), "Home.md", "[x](")})`;
    const context = `${name} → ${link}`;
    const note = `${link}\n\n| a |\n| - |\n| ${link} |\n`;
    assert.deepEqual(
      metadata(note).links.map((found) => linkpathOf(found)),
      [name, name],
      context,
    );
    const [native] = nativeLinks(link);
    assert.equal(decodeURIComponent(native!.href), name, context);
    // Obsidian leaves `%23` and `%3F` as written.
    const literally = name.replace("#", "%23").replace("?", "%3F");
    assert.equal(obsidianReads(destinationOf(link)), literally, context);
  }
});

test("a destination stays readable: only what would break the link is encoded", () => {
  const written = (name: string) =>
    suggested(vaultOf({ "Home.md": "", [name]: "" }), "Home.md", "[x](");
  assert.equal(written("笔记 one.md"), "笔记%20one.md");
  assert.equal(written("日本 😀 👨‍👩‍👧.md"), "日本%20😀%20👨‍👩‍👧.md");
  assert.equal(written("R&D+a,'b' [c].md"), "R&D+a,'b'%20[c].md");
  assert.equal(written("a (1)#?.md"), "a%20%281%29%23%3F.md");
  assert.equal(written("a&amp;b.md"), "a&%61mp;b.md");
});

test("Copy Link for Notes, attachments and link updates encode the same way", () => {
  assert.equal(
    noteLink({ path: "笔记/一 (二).md", startLine: 1, endLine: 1, text: "" }),
    "[一 (二), line 1](/笔记/一%20%28二%29.md#L1)",
  );
  const attachment = {
    path: "图/a b.png",
    notePath: "Home.md",
    useWikilinks: false,
    format: "shortest",
    isNameUnique: false,
  } as const;
  assert.equal(embedFor(attachment), "![](图/a%20b.png)");
  assert.equal(
    linkToFile({ ...attachment, path: "笔记/a|b.md" }),
    "[a\\|b](笔记/a%7Cb.md)",
  );
});

const PLAN = "Work/Sub/Plan.md";
const PLACES = {
  "Work/Daily.md": "",
  [PLAN]: "# Next steps\n",
  "R/P 2.md": "",
};

test("the path follows New link format", () => {
  const written = (format: LinkFormat, typed: string) =>
    suggested(vaultOf(PLACES, format), "Work/Daily.md", `[[${typed}`);
  assert.equal(written("shortest", "Plan"), "[Plan](Plan.md)");
  assert.equal(written("relative", "Plan"), "[Plan](Sub/Plan.md)");
  assert.equal(written("relative", "P 2"), "[P 2](../R/P%202.md)");
  assert.equal(written("absolute", "Plan"), "[Plan](/Work/Sub/Plan.md)");
});

test("shortest is the bare name when unique or at the root, else the whole path", () => {
  const index = vaultOf({
    "f/n.md": "",
    "x.md": "",
    "g/x.md": "",
    "g/y.md": "",
    "h/y.md": "",
  });
  const path = (target: string, source = "f/n.md") =>
    index.markdownPath(index.file(target)!, source);
  assert.equal(path("x.md"), "x.md");
  assert.equal(path("g/y.md"), "g/y.md");
  // Beside the note, a bare name means the neighbour.
  assert.equal(path("x.md", "g/y.md"), "/x.md");
});

test("a path that reads as a URL, or starts with a space, is written from the note's folder", () => {
  for (const format of ["shortest", "relative", "absolute"] as const) {
    const index = vaultOf({ "f/n.md": "", "a: b.md": "" }, format);
    const link = suggested(index, "f/n.md", "[[a");
    assert.equal(link, "[a: b](../a:%20b.md)", format);
    assert.equal(obsidianReads(destinationOf(link)), "../a: b.md");
  }
  const index = vaultOf({ "n.md": "", " pad.md": "" });
  assert.equal(index.markdownPath(index.file(" pad.md")!, "n.md"), "./ pad.md");
});

test("a destination typed by hand completes the way it was begun", () => {
  const index = vaultOf(PLACES);
  const written = (before: string) => suggested(index, "Work/Daily.md", before);
  assert.equal(written("[x](Pla"), "Plan.md");
  assert.equal(written("[x](/Pla"), "/Work/Sub/Plan.md");
  assert.equal(written("[x](./Pla"), "./Sub/Plan.md");
  assert.equal(written("[x](../P%202"), "../R/P%202.md");
  const absolute = vaultOf(PLACES, "absolute");
  assert.equal(
    suggested(absolute, "Work/Daily.md", "[x](Pla"),
    "/Work/Sub/Plan.md",
  );
});

test("moved files get links in the new format; a leading slash is kept", () => {
  const edits = (text: string, format: LinkFormat) =>
    rewriteLinks(text, "Home.md", {
      renames: new Map([["a/旧 x.md", "b/新 x.md"]]),
      resolve: (path) => (/旧 x(\.md)?$/.test(path) ? "a/旧 x.md" : undefined),
      resolveAfter: () => "b/新 x.md",
      pathsAfter: ["Home.md", "b/新 x.md"],
      format,
    }).map((edit) => edit.text);
  const old = "[a](a/%E6%97%A7%20x.md)";
  assert.deepEqual(edits(old, "shortest"), ["[a](新%20x.md)"]);
  assert.deepEqual(edits(old, "absolute"), ["[a](/b/新%20x.md)"]);
  assert.deepEqual(edits("[a](/a/旧%20x.md)", "shortest"), [
    "[a](/b/新%20x.md)",
  ]);
  assert.deepEqual(edits("[[/a/旧 x]]", "relative"), ["[[/b/新 x]]"]);
  assert.deepEqual(edits("[a](a/旧%20x.md#%E7%AB%A0%20%231)", "shortest"), [
    "[a](新%20x.md#章%20%231)",
  ]);
  assert.deepEqual(edits('[a](<a/旧 x.md> "t")', "shortest"), [
    '[a](<新 x.md> "t")',
  ]);
});

test("a move that leaves a link's path as it is does not re-encode it", () => {
  const edits = rewriteLinks("[a](%E7%AC%94.md) [b](%E7%AC%94)", "Home.md", {
    renames: new Map([["a/笔.md", "b/笔.md"]]),
    resolve: () => "a/笔.md",
    resolveAfter: () => "b/笔.md",
    pathsAfter: ["Home.md", "b/笔.md"],
    format: "shortest",
  });
  // The one without `.md` is updated, so it is written in the new way.
  assert.deepEqual(
    edits.map((edit) => edit.text),
    ["[b](笔.md)"],
  );
});
