/** The text and forms of suggested Markdown links, read in Obsidian 1.16.2. */
import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import { metadata } from "../../src/markdown/metadata";
import { noteFragment } from "../../src/markdown/metadata/fragments";
import { linkpathOf } from "../../src/markdown/metadata/linkpaths";
import { linkSuggestion } from "../../src/plugins/links/suggestions";
import {
  acceptedEdit,
  drillEdit,
  typedLinkEdit,
} from "../../src/plugins/suggest/completion";
import { noMatch } from "../../src/plugins/suggest/insertion";
import { SuggestionIndex } from "../../src/plugins/suggest/sources";
import type { LinkFormat } from "../../src/plugins/vault/link-text";
import { MemoryVaultIndex } from "../../src/plugins/vault/memory-index";
import { memoryVaults } from "./views/fakes";

const NOTES = {
  "Daily.md": "## Tasks\n\nA line ^own\n",
  "Work/Plan.md":
    "---\naliases: [Roadmap]\n---\n## **Next** [[Steps|steps]]\n\n## Parent\n\n### Child\n\nBody ^a1b2c3\n",
  "Work/photo.png": "",
  "paper.pdf": "",
};

/** `marked` with its caret, and the trigger there with Wikilinks off. */
function at(marked: string) {
  const caret = marked.indexOf("¦");
  const state = EditorState.create({ doc: marked.replace("¦", "") });
  const trigger = linkSuggestion({ state, pos: caret }, true)!;
  return { state, caret, trigger };
}

function shown(state: EditorState) {
  const head = state.selection.main.head;
  const text = state.doc.toString();
  return `${text.slice(0, head)}¦${text.slice(head)}`;
}

/** `marked` in Daily.md after Enter on the first suggestion, Wikilinks off. */
function entered(
  marked: string,
  {
    tab = false,
    notes = NOTES as Record<string, string>,
    source = "Daily.md",
  } = {},
): string {
  const { state, caret, trigger } = at(marked);
  const vault = memoryVaults(notes).index;
  const request = { ...trigger, caret };
  const rows = new SuggestionIndex(vault).query(source, request, false);
  const [item] = rows.length
    ? rows
    : noMatch({ vault, source, request, useWikilinks: false });
  assert.ok(item, marked);
  const range = { from: trigger.from, to: caret };
  return shown(
    state.update(acceptedEdit(state, { range, item, trigger, tab })).state,
  );
}

test("a file shows its name without extension or folder, or the alias picked", () => {
  assert.equal(entered("[[Pla¦]]"), "[Plan](Plan.md)¦");
  assert.equal(entered("![[phot¦]]"), "![photo](photo.png)¦");
  assert.equal(entered("[[pape¦]]"), "[paper](paper.pdf)¦");
  assert.equal(entered("[[Road¦]]"), "[Roadmap](Plan.md)¦");
  // The typed `|words` gives way to the name.
  assert.equal(entered("[[Pla¦|words]]"), "[Plan](Plan.md)¦");
});

test("a heading shows its line as written; this note's is only the fragment", () => {
  // A link holds no link, so this one shows the heading's plain text.
  assert.equal(
    entered("[[Plan#Nex¦]]"),
    "[Next steps](Plan.md#**Next**%20Steps%20steps)¦",
  );
  assert.equal(entered("[[#Tas¦]]"), "[Tasks](#Tasks)¦");
  // A path typed by hand is kept, `.md` added, even to this note.
  assert.equal(entered("[[Daily#Tas¦]]"), "[Tasks](Daily.md#Tasks)¦");
  assert.equal(
    entered("[[Work/Plan#Paren¦]]"),
    "[Parent](Work/Plan.md#Parent)¦",
  );
  assert.equal(
    entered("[[Plan#Parent#Chi¦]]"),
    "[Child](Plan.md#Parent#Child)¦",
  );
});

test("a block link has no text, with the caret between the brackets", () => {
  assert.equal(entered("[[Plan#^a1b¦]]"), "[¦](Plan.md#^a1b2c3)");
  assert.equal(
    entered("[[Plan#^a1b¦]]", { tab: true }),
    "[¦](Plan.md#^a1b2c3)",
  );
  assert.equal(entered("[[#^ow¦]]"), "[¦](#^own)");
  assert.equal(entered("[[^^a1b¦]]"), "[¦](Plan.md#^a1b2c3)");
  // Found in the whole vault, a block of the note itself is still `#` alone.
  assert.equal(entered("[[^^own¦]]"), "[¦](#^own)");
  // A `|name` after the caret fills the empty text.
  assert.equal(entered("[[Plan#^a1b¦|words]]"), "[words](Plan.md#^a1b2c3)¦");
});

test("with no match the typed text becomes the link", () => {
  assert.equal(entered("[[Zz new¦]] tail"), "[¦](Zz%20new) tail");
  assert.equal(entered("![[zz.png¦]]"), "![¦](zz.png)");
  assert.equal(entered("[[Zz: a¦]]"), "[¦](./Zz:%20a)");
  assert.equal(entered("[[Plan|my words¦]]"), "[my words](Plan)¦");
  assert.equal(entered("[[Plan#Parent|x|y¦]]"), "[x\\|y](Plan#Parent)¦");
  assert.equal(entered("[[Ghost#Sec¦]]"), "[¦](Ghost#Sec)");
  // A heading an existing note does not have stays as typed, as in Obsidian.
  assert.equal(entered("[[Plan#zzz¦]]"), "[[Plan#zzz]]¦");
  // A table writes the `|` of the typed link `\|`.
  assert.equal(entered("| [[Plan\\|my words¦]] |"), "| [my words](Plan)¦ |");
});

test("a list that leaves the typed text on Enter still writes Markdown on Shift+Enter", () => {
  const address = at("[[https://a.example/b¦]]");
  const edit = typedLinkEdit(address.state, address.trigger, address.caret);
  assert.equal(
    shown(address.state.update(edit!).state),
    "[¦](https://a.example/b)",
  );
});

test("the trigger says which link Shift+Enter writes, before any list answers", () => {
  const state = EditorState.create({ doc: "[[some text" });
  const written = (writesMarkdown: boolean) => {
    const trigger = linkSuggestion({ state, pos: 11 }, writesMarkdown)!;
    return shown(state.update(typedLinkEdit(state, trigger, 11)!).state);
  };
  assert.equal(written(true), "[¦](some%20text)");
  assert.equal(written(false), "[[some text]]¦");
});

test("an alias picked after | is a Markdown link", () => {
  assert.equal(entered("[[Plan|Road¦]]"), "[Roadmap](Plan.md)¦");
  assert.equal(entered("[[Plan|Road¦]]", { tab: true }), "[Roadmap](Plan.md)¦");
});

test("Shift+Enter writes the typed text as a Markdown link", () => {
  const pressed = (marked: string) => {
    const { state, caret, trigger } = at(marked);
    const edit = typedLinkEdit(state, trigger, caret);
    return edit && shown(state.update(edit).state);
  };
  assert.equal(pressed("[[some text¦]]"), "[¦](some%20text)");
  assert.equal(pressed("> - ![[meet¦ tail"), "> - ![¦](meet) tail");
  assert.equal(pressed("[[Plan#Goals|the plan¦]]"), "[the plan](Plan#Goals)¦");
  assert.equal(pressed("[[#Goals¦]]"), "[¦](#Goals)");
  // Nothing typed: the brackets are only finished.
  assert.equal(pressed("[[¦]]"), "[[]]¦");
});

const TWO_PLANS = {
  "Plan.md": "---\naliases: [Roadmap]\n---\n## Goals\n",
  "Work/Plan.md": "",
  "Work/n.md": "",
};

test("a typed path that would open another file gives way to one that opens the picked one", () => {
  // `[[Plan` is the root's note; `Plan.md` in a Markdown link is the neighbour.
  const picked = (marked: string) =>
    entered(marked, { notes: TWO_PLANS, source: "Work/n.md" });
  assert.equal(picked("[[Plan#Goa¦]]"), "[Goals](/Plan.md#Goals)¦");
  assert.equal(picked("[[Plan|Road¦]]"), "[Roadmap](/Plan.md)¦");
});

test("an alias of the note itself names it, and keeps a lone fragment", () => {
  const picked = (marked: string) =>
    entered(marked, { notes: TWO_PLANS, source: "Plan.md" });
  assert.equal(picked("[[|Road¦]]"), "[Roadmap](Plan.md)¦");
  assert.equal(picked("[[#Goals|Road¦]]"), "[Roadmap](#Goals)¦");
});

/** A heading's line, and the text a suggested Markdown link to it shows. */
const HEADINGS: [string, string][] = [
  ["1\\. Intro", "1\\. Intro"],
  ["Use `a[0]` here", "Use `a[0]` here"],
  ["Cost $x[1]$ now", "Cost $x[1]$ now"],
  ["A \\[draft\\]", "A \\[draft\\]"],
  ["A [draft] of a | b", "A \\[draft\\] of a \\| b"],
  ["Ends in \\", "Ends in \\\\"],
  ["*Why* `[[x]]`", "*Why* `[[x]]`"],
  ["[Label](http://x.y) end", "Label end"],
  ["![shot](a.png) and [[Note|the note]]", "shot and the note"],
  ["See http://x.y now", "See http\\://x.y now"],
  ["At www.example.com", "At www\\.example.com"],
  ["Ask me@example.com", "Ask me\\@example.com"],
];

test("a heading's link text is its line, changed only where the link would break", () => {
  for (const [heading, text] of HEADINGS) {
    const notes = { "Daily.md": "", "Esc.md": `## ${heading}\n` };
    const link = entered("[[Esc#¦]]", { notes }).replace("¦", "");
    assert.ok(link.startsWith(`[${text}](Esc.md#`), `${heading} → ${link}`);
    assert.deepEqual(
      metadata(link).links.map((found) => linkpathOf(found)),
      ["Esc.md"],
      link,
    );
  }
});

test("in a table row every `|` of a heading's link text is escaped", () => {
  const notes = { "Daily.md": "", "Esc.md": "## `a|b` or c | d\n" };
  const table = "| a |\n| - |\n";
  assert.equal(
    entered(`${table}| [[Esc#¦]] |`, { notes }),
    `${table}| [\`a\\|b\` or c \\| d](Esc.md#%60a%20b%60%20or%20c%20d)¦ |`,
  );
});

/** A heading's line, and what a suggested link to it holds after `#`. */
const WRITTEN: [string, string][] = [
  ["_Next_ steps", "_Next_ steps"],
  ["a__b - c", "a__b - c"],
  ["See [[Steps|the steps]]", "See Steps the steps"],
  ["<b>Tag</b> here", "<b>Tag</b> here"],
  ["[Label](http://x.y) end", "[Label](http //x.y) end"],
];

test("a picked heading's fragment is its line as written, in every form", () => {
  for (const [heading, written] of WRITTEN) {
    const note = `## ${heading}\n`;
    const vault = memoryVaults({ "Daily.md": "", "Esc.md": note }).index;
    const picked = (
      useWikilinks: boolean,
      destination?: "format" | "relative" | "root",
    ) =>
      new SuggestionIndex(vault).query(
        "Daily.md",
        {
          kind: "heading",
          query: "",
          note: "Esc",
          ...(destination && { destination }),
        },
        useWikilinks,
      )[0]!.insert;
    assert.equal(picked(true), written, heading);
    for (const fragment of [
      picked(false, "format"),
      /#(.*)\)$/u.exec(picked(false))![1]!,
    ]) {
      assert.equal(decodeURIComponent(fragment), written, heading);
      assert.equal(noteFragment(note, fragment)?.from, 0, heading);
    }
  }
});

test("a parent taken with # is found under the name it was written", () => {
  const vault = memoryVaults({
    "Daily.md": "",
    "Esc.md": "## _A_ [[x|y]]\n\n### Child\n",
  }).index;
  const [child] = new SuggestionIndex(vault).query(
    "Daily.md",
    { kind: "heading", query: "_A_ x y#", note: "Esc" },
    true,
  );
  assert.equal(child?.insert, "_A_ x y#Child");
});

/** `marked` in Daily.md after Enter on an alias of Work/Plan.md. */
function aliasEntered(marked: string, linkFormat: LinkFormat): string {
  const { state, caret, trigger } = at(marked);
  const vault = new MemoryVaultIndex({
    root: "memory:///v",
    folderNote: "",
    linkFormat,
  });
  for (const path of ["Daily.md", "Work/Plan.md"]) {
    vault.upsertFile({ path, uri: `memory:///v/${path}`, mtime: 1, size: 1 });
  }
  vault.setMetadata("Work/Plan.md", metadata(NOTES["Work/Plan.md"]));
  const [item] = new SuggestionIndex(vault).query("Daily.md", trigger, false);
  const range = { from: trigger.from, to: caret };
  return shown(
    state.update(
      acceptedEdit(state, { range, item: item!, trigger, tab: false }),
    ).state,
  );
}

test("an alias picked after | is written in the New link format", () => {
  const forms: [LinkFormat, string][] = [
    ["shortest", "Plan.md"],
    ["relative", "Work/Plan.md"],
    ["absolute", "/Work/Plan.md"],
  ];
  for (const [format, path] of forms) {
    for (const typed of ["Plan", "Work/Plan"]) {
      assert.equal(
        aliasEntered(`[[${typed}|Road¦]]`, format),
        `[Roadmap](${path})¦`,
        `${format} ${typed}`,
      );
    }
    assert.equal(
      aliasEntered("[[Work/Plan#Parent|Road¦]]", format),
      `[Roadmap](${path}#Parent)¦`,
    );
  }
});

test("with no match a missing block or own heading is converted too", () => {
  assert.equal(entered("[[Plan#^zzz¦]]"), "[¦](Plan#^zzz)");
  assert.equal(entered("[[#^zzz¦]]"), "[¦](#^zzz)");
  assert.equal(entered("[[#Nothing¦]]"), "[Nothing](#Nothing)¦");
  assert.equal(entered("[[#No¦thing]]"), "[Nothing](#Nothing)¦");
  assert.equal(entered("[[#Tasks#No such¦]]"), "[No such](#Tasks#No%20such)¦");
  assert.equal(entered("[[#Nothing¦|words]]"), "[words](#Nothing)¦");
  // Only another note's missing heading stays, however the note is named.
  assert.equal(entered("[[Daily#zzz¦]]"), "[[Daily#zzz]]¦");
  // `[[^^` and `[[Note^` name no `#` to write.
  assert.equal(entered("[[^^zzz¦]]"), "[[^^zzz]]¦");
  assert.equal(entered("[[Plan^zzz¦]]"), "[[Plan^zzz]]¦");
});

/**
 * `marked` after `character` on the first row, then Enter on the first row of
 * the list it opens; with Use Wikilinks off.
 */
function drilled(marked: string, character: "#" | "^") {
  const vault = memoryVaults(NOTES).index;
  const index = new SuggestionIndex(vault);
  const first = at(marked);
  const [row] = index.query("Daily.md", first.trigger, false);
  const draft = first.state.update(
    drillEdit(
      first.state,
      {
        range: { from: first.trigger.from, to: first.caret },
        item: row!,
        trigger: first.trigger,
      },
      character,
    ),
  ).state;
  const caret = draft.selection.main.head;
  const trigger = linkSuggestion({ state: draft, pos: caret }, true)!;
  const [item] = index.query("Daily.md", { ...trigger, caret }, false);
  const range = { from: trigger.from, to: caret };
  const edit = acceptedEdit(draft, { range, item: item!, trigger, tab: false });
  return [shown(draft), shown(draft.update(edit).state)];
}

test("# and ^ on a row go on in a draft that becomes the Markdown link", () => {
  assert.deepEqual(drilled("[[Pla¦]]", "#"), [
    "[[Plan.md#¦]]",
    "[Next steps](Plan.md#**Next**%20Steps%20steps)¦",
  ]);
  assert.deepEqual(drilled("[[Road¦]]", "^"), [
    "[[Plan.md^¦|Roadmap]]",
    "[Roadmap](Plan.md#^a1b2c3)¦",
  ]);
  // A heading taken with `#` lists the headings under it.
  assert.deepEqual(drilled("[[Plan#Paren¦]]", "#"), [
    "[[Plan#Parent#¦]]",
    "[Child](Plan.md#Parent#Child)¦",
  ]);
});
