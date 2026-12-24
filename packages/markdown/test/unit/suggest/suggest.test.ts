import { provideHostServices } from "../../../src/shared/host";
import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { linkSuggestion } from "../../../src/plugins/links/suggestions";
import { tagSuggestion } from "../../../src/plugins/tags/suggestions";
import {
  allowsSuggestions,
  asksForSuggestions,
  acceptedEdit,
  completionEdit,
  drillEdit,
  startsUnselected,
  typedLinkEdit,
} from "../../../src/plugins/suggest/completion";
import {
  SuggestionIndex,
  suggestions,
} from "../../../src/plugins/suggest/sources";
import { candidate } from "../../../src/plugins/suggest/candidates";
import { underParents } from "../../../src/plugins/suggest/subheadings";
import { noMatch } from "../../../src/plugins/suggest/insertion";
import { protocol, type Query } from "../../../src/plugins/suggest/protocol";
import { metadata } from "../../../src/markdown/metadata";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import { createRoot } from "@workshop/core";
import { suggestHost } from "../../../src/plugins/suggest/host";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";
import type { PanelShell } from "../../../src/shared/host";
import { rpcPair } from "../../support/rpc-pair";

function context(doc: string) {
  return { state: EditorState.create({ doc }), pos: doc.length };
}

test("an edit marked input.autocomplete asks for suggestions; typing is CodeMirror's", () => {
  const state = EditorState.create({ doc: "" });
  const insert = (userEvent?: string) =>
    state.update({
      changes: { from: 0, insert: "[[]]" },
      ...(userEvent && { userEvent }),
    });
  assert.equal(asksForSuggestions([insert("input.autocomplete")]), true);
  assert.equal(asksForSuggestions([insert("input.type")]), false);
  assert.equal(asksForSuggestions([insert()]), false);
});
test("deleting in a link or tag being typed asks for suggestions again", () => {
  const state = EditorState.create({ doc: "[[meetx" });
  const remove = (userEvent: string) =>
    state.update({ changes: { from: 6, to: 7 }, userEvent });
  for (const userEvent of ["delete.backward", "delete.forward", "delete.cut"]) {
    assert.equal(
      asksForSuggestions([remove(userEvent)], () => true),
      true,
      userEvent,
    );
  }
  // Nothing is being typed at the caret, or the edit is another kind.
  assert.equal(
    asksForSuggestions([remove("delete.backward")], () => false),
    false,
  );
  assert.equal(
    asksForSuggestions([remove("input.type")], () => true),
    false,
  );
});
test("only an empty [[ query opens with no row selected", () => {
  const unselected = (doc: string) =>
    startsUnselected(
      (linkSuggestion(context(doc)) ?? tagSuggestion(context(doc)))!,
    );
  for (const doc of ["[[", "![[", "> - [[", "中文[[", "[[#", "[[^"]) {
    assert.equal(unselected(doc), true, doc);
  }
  for (const doc of [
    "[[a",
    "[[#a",
    "[[Note#",
    "[[Note^",
    "[[^^",
    "[[#^",
    "[[Note|",
    "[x](",
    "#",
  ]) {
    assert.equal(unselected(doc), false, doc);
  }
});
test("link and tag sources recognize partial links, headings, local and global blocks", () => {
  assert.deepEqual(linkSuggestion(context("[[Note#^ab")), {
    kind: "block",
    query: "ab",
    note: "Note",
    from: 8,
    closeLink: true,
  });
  assert.deepEqual(linkSuggestion(context("[[^^body")), {
    kind: "block",
    query: "body",
    from: 2,
    closeLink: true,
  });
  assert.equal(linkSuggestion(context("[[#Heading"))?.kind, "heading");
  // As in Obsidian, the note's aliases are offered after `|`.
  assert.deepEqual(linkSuggestion(context("[[File|alias")), {
    kind: "display",
    query: "alias",
    note: "File",
    from: 7,
    closeLink: true,
  });
  assert.equal(linkSuggestion(context("[[Done]]")), undefined);
  assert.equal(tagSuggestion(context("# Heading")), undefined);
  assert.equal(tagSuggestion(context("word#no")), undefined);
  assert.deepEqual(tagSuggestion(context("text #proj/")), {
    kind: "tag",
    query: "proj/",
    from: 6,
    closeLink: false,
    spaceAfter: true,
  });
});
test("completion preserves suffix text and reuses auto-paired brackets", () => {
  for (const doc of ["[[No tail", "[[No]] tail"]) {
    const state = EditorState.create({ doc });
    const transaction = state.update(
      completionEdit(state, { from: 2, to: 4 }, "Note", { close: true }),
    );
    assert.equal(transaction.state.doc.toString(), "[[Note]] tail");
    assert.equal(transaction.state.selection.main.head, 8);
  }
  const state = EditorState.create({ doc: "#pro" });
  assert.equal(
    state
      .update(
        completionEdit(state, { from: 1, to: 4 }, "project", { close: false }),
      )
      .state.doc.toString(),
    "#project",
  );
});
test("completion excludes link suggestions in literal code and frontmatter", () => {
  for (const doc of ["`[[No`", "```\n[[No\n```", "---\nkey: '[[No'\n---"]) {
    const state = EditorState.create({
      doc,
      extensions: markdownLanguageSupport(),
    });
    const at = doc.indexOf("No") + 2;
    assert.equal(allowsSuggestions(state, at), false, doc);
    assert.equal(allowsSuggestions(state, at, "link"), false, doc);
  }
  assert.equal(allowsSuggestions(context("[[No").state, 4), true);
});

test("tag suggestions open inside code and source-mode frontmatter (Obsidian)", () => {
  // Caret sits on the tag body (not on a closing mark) so the syntax node is
  // literal code/frontmatter and the `#` still follows whitespace.
  const cases: [doc: string, at: number][] = [
    ["` #pro`", 6],
    ["```\n#pro\n```", 8],
    ["---\ntags:\n  - #pro\n---", 18],
  ];
  for (const [doc, at] of cases) {
    const state = EditorState.create({
      doc,
      extensions: markdownLanguageSupport(),
    });
    assert.equal(allowsSuggestions(state, at, "tag"), true, doc);
    assert.equal(allowsSuggestions(state, at, "link"), false, doc);
    assert.equal(allowsSuggestions(state, at), false, doc);
    assert.deepEqual(tagSuggestion({ state, pos: at }), {
      kind: "tag",
      query: "pro",
      from: at - 3,
      closeLink: false,
      spaceAfter: true,
    });
  }
});
function index() {
  const vault = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  for (const [path, text, excluded] of [
    ["Home.md", "[[Missing]] #Project #project", false],
    [
      "Note.md",
      "---\naliases: [Alias]\n---\n# Heading\n\nA body ^block\n\n#Project",
      false,
    ],
    ["Hidden.md", "#secret\n\nSecret ^hidden", true],
    ["image.png", "", false],
  ] as const) {
    vault.upsertFile({
      path,
      uri: `file:///vault/${path}`,
      size: text.length,
      mtime: 0,
      excluded,
    });
    vault.setMetadata(path, metadata(text));
  }
  return vault;
}
test("indexed suggestions include aliases, unresolved texts and attachments but no excluded files", () => {
  const vault = index();
  const items = suggestions(vault, "Home.md", { kind: "link", query: "" });
  assert.ok(items.some((item) => item.insert === "Note|Alias"));
  assert.ok(items.some((item) => item.insert === "Missing"));
  assert.ok(items.some((item) => item.insert === "image.png"));
  assert.ok(!items.some((item) => item.label === "Hidden"));
  assert.deepEqual(
    suggestions(vault, "Home.md", {
      kind: "heading",
      query: "Head",
      note: "Note",
    }).map((item) => item.insert),
    ["Heading"],
  );
  assert.deepEqual(
    suggestions(vault, "Home.md", { kind: "block", query: "body" }).map(
      (item) => item.insert,
    ),
    ["Note#^block"],
  );
  assert.deepEqual(
    suggestions(vault, "Note.md", { kind: "block", query: "", note: "" }).map(
      (item) => item.insert,
    ),
    ["block"],
  );
  assert.deepEqual(suggestions(vault, "Home.md", { kind: "tag", query: "" }), [
    { label: "Project", insert: "Project", detail: "3 occurrences" },
  ]);
});
test("suggestion RPC rejects extra fields and oversized results", () => {
  assert.throws(() =>
    protocol.requests.query.params.parse({
      kind: "link",
      query: "",
      source: "/outside",
    }),
  );
  assert.throws(() =>
    protocol.requests.query.result.parse(
      Array(51).fill({ label: "a", insert: "a", detail: "" }),
    ),
  );
});
test("addBlockId accepts only a vault note and a generated block id", () => {
  const params = protocol.requests.addBlockId.params;
  assert.throws(() =>
    params.parse({
      uri: "file:///outside/config.ini",
      at: 0,
      before: "",
      insert: "compromised=true\n",
      here: false,
    }),
  );
  assert.throws(() =>
    params.parse({
      uri: "file:///vault/Home.md",
      at: 1,
      before: "x",
      insert: "not-a-block-id",
      here: false,
    }),
  );
  assert.throws(() =>
    params.parse({
      uri: "file:///vault/Home.md",
      at: -1,
      before: "x",
      insert: " ^abc123",
      here: false,
    }),
  );
  params.parse({
    uri: "file:///vault/Home.md",
    at: 28,
    before: "#project",
    insert: " ^abc123",
    here: false,
  });
});
test("addBlockId does not open files outside the vault", async () => {
  const pair = rpcPair();
  const opened: string[] = [];
  const applied: { from: number; insert: string }[] = [];
  const notes: Record<string, string> = {
    "file:///vault/Home.md": "[[Missing]] #Project #project",
  };
  const root = createRoot();
  root.provide("rpc", pair.host);
  root.provide("vault", index());
  provideHostServices(
    root,
    fakeHost({
      hostDocuments: {
        open: async (uri) => {
          opened.push(uri);
          return fakeDocument({
            uri,
            getText: () => notes[uri] ?? "",
          });
        },
        text: (uri) => notes[uri],
        apply: async (_document, edits) => {
          applied.push(
            ...edits.map((edit) => ({ from: edit.from, insert: edit.insert })),
          );
          return true;
        },
      },
    }),
  );
  root.plugin(suggestHost, {
    panel: {
      document: fakeDocument({ uri: "file:///vault/Home.md" }),
    } as PanelShell,
  });
  await root.settled();
  assert.equal(
    await pair.client.call(protocol, "addBlockId", {
      uri: "file:///outside/config.ini",
      at: 1,
      before: "x",
      insert: " ^abc123",
      here: false,
    }),
    false,
  );
  assert.deepEqual(opened, []);
  assert.equal(
    await pair.client.call(protocol, "addBlockId", {
      uri: "file:///vault/Hidden.md",
      at: 1,
      before: "x",
      insert: " ^abc123",
      here: false,
    }),
    false,
  );
  assert.deepEqual(opened, []);
  const home = notes["file:///vault/Home.md"]!;
  const at = home.length;
  const before = "#project";
  assert.equal(home.slice(at - before.length, at), before);
  assert.equal(
    await pair.client.call(protocol, "addBlockId", {
      uri: "file:///vault/Home.md",
      at,
      before,
      insert: " ^abc123",
      here: false,
    }),
    true,
  );
  assert.deepEqual(opened, ["file:///vault/Home.md"]);
  assert.deepEqual(applied, [{ from: at, insert: " ^abc123" }]);
  await root.dispose();
  await pair.dispose();
});
test("suggest host enforces source feature switches and disposes RPC handlers", async () => {
  const pair = rpcPair();
  const root = createRoot();
  let links = true;
  root.provide("rpc", pair.host);
  root.provide("vault", index());
  provideHostServices(
    root,
    fakeHost({
      settings: {
        forNote: () => ({
          preset: "obsidian",
          mode: "livePreview",
          features: { links: { enabled: links, config: {} } },
        }),
      },
    }),
  );
  root.plugin(suggestHost, {
    panel: {
      document: fakeDocument({ uri: "file:///vault/Home.md" }),
    } as PanelShell,
  });
  await root.settled();
  assert.ok(
    (await pair.client.call(protocol, "query", { kind: "link", query: "" }))
      .length,
  );
  links = false;
  assert.deepEqual(
    await pair.client.call(protocol, "query", { kind: "link", query: "" }),
    [],
  );
  await root.dispose();
  await assert.rejects(
    pair.client.call(protocol, "query", { kind: "link", query: "" }),
    { code: "PluginDisabled" },
  );
  await pair.dispose();
});

test("suggestion cache invalidates changed metadata and computes link text only for shown results", async () => {
  const { SuggestionIndex } =
    await import("../../../src/plugins/suggest/sources");
  const vault = index();
  for (let n = 0; n < 100; n++) {
    vault.upsertFile({
      path: `Extra${n}.md`,
      uri: `file:///vault/Extra${n}.md`,
      mtime: 0,
      size: 0,
    });
  }
  const cached = new SuggestionIndex(vault);
  const stop = vault.onDidChange((change) => cached.invalidate(change));
  let calls = 0;
  const original = vault.linkText.bind(vault);
  vault.linkText = (file, source) => {
    calls++;
    return original(file, source);
  };
  assert.equal(
    cached.query("Home.md", { kind: "link", query: "Extra" }).length,
    50,
  );
  assert.equal(calls, 50);
  assert.equal(
    cached.query("Home.md", { kind: "heading", query: "", note: "Note" })[0]!
      .label,
    "Heading",
  );
  vault.setMetadata("Note.md", metadata("# Changed"));
  assert.equal(
    cached.query("Home.md", { kind: "heading", query: "", note: "Note" })[0]!
      .label,
    "Changed",
  );
  vault.upsertFile({
    path: "Note.md",
    uri: "file:///vault/Note.md",
    mtime: 1,
    size: 1,
    excluded: true,
  });
  assert.deepEqual(
    cached.query("Home.md", { kind: "heading", query: "", note: "Note" }),
    [],
  );
  await stop();
});

test("a Markdown link suggested beside a root note of the same name is written with ./", async () => {
  const { SuggestionIndex } =
    await import("../../../src/plugins/suggest/sources");
  const vault = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "relative",
  });
  for (const path of ["X.md", "notes/X.md", "notes/Src.md"]) {
    vault.upsertFile({
      path,
      uri: `file:///vault/${path}`,
      size: 0,
      mtime: 0,
      excluded: false,
    });
  }
  const inserts = new SuggestionIndex(vault)
    .query("notes/Src.md", { kind: "link", query: "X" }, false)
    .map((suggestion) => suggestion.insert);
  assert.ok(inserts.includes("[X](./X.md)"), inserts.join(", "));
  assert.ok(inserts.includes("[X](../X.md)"), inserts.join(", "));
  const wiki = new SuggestionIndex(vault)
    .query("notes/Src.md", { kind: "link", query: "X" }, true)
    .map((suggestion) => suggestion.insert);
  assert.ok(wiki.includes("./X"), wiki.join(", "));
});

test("a root note whose name differs only in case also gets a Markdown link ./", async () => {
  const { SuggestionIndex } =
    await import("../../../src/plugins/suggest/sources");
  const vault = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "relative",
  });
  for (const path of ["x.md", "notes/X.md", "notes/Src.md"]) {
    vault.upsertFile({
      path,
      uri: `file:///vault/${path}`,
      size: 0,
      mtime: 0,
      excluded: false,
    });
  }
  const inserts = new SuggestionIndex(vault)
    .query("notes/Src.md", { kind: "link", query: "X" }, false)
    .map((suggestion) => suggestion.insert);
  assert.ok(inserts.includes("[X](./X.md)"), inserts.join(", "));
});

test("Use Wikilinks off materializes Markdown links and replaces the entire partial wiki token", async () => {
  const { SuggestionIndex } =
    await import("../../../src/plugins/suggest/sources");
  const cached = new SuggestionIndex(index());
  const alias = cached.query(
    "Home.md",
    { kind: "link", query: "Alias" },
    false,
  )[0]!;
  assert.equal(alias.insert, "[Alias](Note.md)");
  assert.equal(alias.replaceLink, true);
  const heading = cached.query(
    "Home.md",
    { kind: "heading", note: "Note", query: "Head" },
    false,
  )[0]!;
  assert.equal(heading.insert, "[Heading](Note.md#Heading)");
  const block = cached.query(
    "Home.md",
    { kind: "block", query: "body" },
    false,
  )[0]!;
  assert.equal(block.insert, "[](Note.md#^block)");
  const state = EditorState.create({ doc: "text [[Note#Head]] tail" });
  const edited = state.update(
    completionEdit(state, { from: 12, to: 16 }, heading.insert, {
      close: "replace",
    }),
  ).state;
  assert.equal(edited.doc.toString(), "text [Heading](Note.md#Heading) tail");
  assert.equal(
    cached.query("Home.md", { kind: "tag", query: "Project" }, false)[0]!
      .insert,
    "Project",
  );
});

// Measured in a throwaway Obsidian vault (2026-10-17).
test("accepting a tag with Enter adds a space unless one follows, as in Obsidian", () => {
  const state = EditorState.create({ doc: "#ta", selection: { anchor: 3 } });
  const spaced = state.update(
    completionEdit(state, { from: 1, to: 3 }, "tag", {
      close: false,
      spaceAfter: true,
    }),
  ).state;
  assert.equal(spaced.doc.toString(), "#tag ");
  assert.equal(spaced.selection.main.head, 5);
  // The end of a line is no space: what is typed next is no part of the tag.
  const line = EditorState.create({ doc: "#ta\nnext" });
  assert.equal(
    line
      .update(
        completionEdit(line, { from: 1, to: 3 }, "tag", {
          close: false,
          spaceAfter: true,
        }),
      )
      .state.doc.toString(),
    "#tag \nnext",
  );
  const before = EditorState.create({
    doc: "#ta next",
    selection: { anchor: 3 },
  });
  assert.equal(
    before
      .update(
        completionEdit(before, { from: 1, to: 3 }, "tag", {
          close: false,
          spaceAfter: true,
        }),
      )
      .state.doc.toString(),
    "#tag next",
  );
});

test("accepting a typed display text only finishes the link", () => {
  const state = EditorState.create({
    doc: "[[Other|ali]]",
    selection: { anchor: 11 },
  });
  const next = state.update(
    completionEdit(state, { from: 11, to: 11 }, "", { close: true }),
  ).state;
  assert.equal(next.doc.toString(), "[[Other|ali]]");
  assert.equal(next.selection.main.head, 13);
});

test("BH-041: unresolved literal equal to the query is not offered (live overlay)", () => {
  const vault = index();
  // Home.md already links [[Missing]]; that unresolved must stay when the
  // query is a prefix, but the exact typed stub must not outrank real notes.
  vault.upsertFile({
    path: "Welcome.md",
    uri: "file:///vault/Welcome.md",
    size: 1,
    mtime: 1,
    excluded: false,
  });
  vault.setMetadata("Welcome.md", metadata("# Welcome\n"));
  // Simulate the live overlay: the note being edited contains [[Wel]].
  vault.setMetadata(
    "Home.md",
    metadata("[[Missing]] #Project #project\n[[Wel]]\n"),
  );
  const labels = suggestions(vault, "Home.md", {
    kind: "link",
    query: "Wel",
  }).map((item) => item.label);
  assert.ok(labels.includes("Welcome"), `got ${JSON.stringify(labels)}`);
  assert.equal(labels[0], "Welcome");
  assert.ok(!labels.includes("Wel"), `typed stub still offered: ${labels}`);
  // A different unresolved still matches a shorter query.
  assert.ok(
    suggestions(vault, "Home.md", { kind: "link", query: "Miss" }).some(
      (item) => item.label === "Missing",
    ),
  );
});

test("BH-042: tag literal equal to the query is not offered (live overlay)", () => {
  const vault = index();
  // Simulate the live overlay: the note being edited ends with the stub #fi.
  vault.setMetadata(
    "Home.md",
    metadata("[[Missing]] #Project #project #fixture\n#fi\n"),
  );
  const labels = suggestions(vault, "Home.md", {
    kind: "tag",
    query: "fi",
  }).map((item) => item.label);
  assert.ok(labels.includes("fixture"), `got ${JSON.stringify(labels)}`);
  assert.equal(labels[0], "fixture");
  assert.ok(!labels.includes("fi"), `typed stub still offered: ${labels}`);
  // A fully typed tag with no longer match stays offered (Enter → space).
  const full = suggestions(vault, "Home.md", {
    kind: "tag",
    query: "fixture",
  }).map((item) => item.label);
  assert.ok(full.includes("fixture"), `got ${JSON.stringify(full)}`);
});

test("a tag written elsewhere stays in the list above its longer tags", () => {
  const vault = index();
  vault.setMetadata("Note.md", metadata("#work\n\n#workout/legs"));
  const labels = (text: string, line: number) => {
    vault.setMetadata("Home.md", metadata(text));
    return suggestions(vault, "Home.md", {
      kind: "tag",
      query: "work",
      line,
    }).map((item) => item.label);
  };
  assert.deepEqual(labels("#work", 0), ["work", "workout", "workout/legs"]);
  // Used once, on another line of the note being typed in: still a real tag.
  vault.setMetadata("Note.md", metadata("#workout"));
  assert.deepEqual(labels("#work\r\n\r\ntext", 2), ["work", "workout"]);
  // Its only use is the one being typed: not offered.
  assert.deepEqual(labels("text\r\n\r\n#work", 2), ["workout"]);
  assert.deepEqual(labels("---\ntags:\n  - work\n---", 2), ["workout"]);
});

test("a wikilink list with no match offers the typed text, which finishes the link", () => {
  const vault = index();
  const rows = (request: Query, useWikilinks = true) =>
    noMatch({ vault, source: "Home.md", request, useWikilinks });
  const typed = [
    { label: "No match found", detail: "", insert: "", keepTyped: true },
  ];
  assert.deepEqual(rows({ kind: "link", query: "Brand new" }), typed);
  assert.deepEqual(rows({ kind: "heading", query: "z", note: "Note" }), typed);
  assert.deepEqual(rows({ kind: "block", query: "", note: "Ghost" }), typed);
  assert.deepEqual(rows({ kind: "block", query: "zzz" }), typed);
  // Nothing typed, a tag, or a Markdown link's destination: no such row.
  assert.deepEqual(rows({ kind: "heading", query: "", note: "" }), []);
  assert.deepEqual(rows({ kind: "tag", query: "zzz" }), []);
  assert.deepEqual(
    rows({ kind: "link", query: "z", destination: "relative" }),
    [],
  );
  // With Use Wikilinks off a note is written as a Markdown link.
  const [markdown] = rows({ kind: "link", query: "Brand new" }, false);
  assert.equal(markdown!.label, "No match found");
  assert.equal(markdown!.markdown, true);
  const written = EditorState.create({ doc: "[[Brand new]] tail" });
  assert.equal(
    written
      .update(
        acceptedEdit(written, {
          range: { from: 2, to: 11 },
          item: markdown!,
          trigger: linkSuggestion({ state: written, pos: 11 })!,
          tab: false,
        }),
      )
      .state.doc.toString(),
    "[](Brand%20new) tail",
  );
  // Accepting closes the link and moves past it; Tab leaves it open.
  for (const [doc, tab, head] of [
    ["[[Brand new]] tail", false, 13],
    ["[[Brand new tail", false, 13],
    ["[[Brand new]] tail", true, 11],
  ] as const) {
    const state = EditorState.create({ doc, selection: { anchor: 11 } });
    const next = state.update(
      acceptedEdit(state, {
        range: { from: 2, to: 11 },
        item: { insert: "", keepTyped: true },
        trigger: linkSuggestion({ state, pos: 11 })!,
        tab,
      }),
    ).state;
    assert.equal(next.selection.main.head, head, doc);
    assert.equal(next.doc.toString(), "[[Brand new]] tail", doc);
  }
});

test("the host answers a [[ list with no match with that row", async () => {
  const root = createRoot();
  const services = fakeHost({});
  provideHostServices(root, services);
  const pair = rpcPair();
  root.provide("vault", index());
  root.provide("rpc", pair.host);
  const document = fakeDocument({ uri: "file:///vault/Home.md" });
  await root.plugin(suggestHost, { panel: { document } as PanelShell });
  const items = await pair.client.call(protocol, "query", {
    kind: "link",
    query: "Brand new",
  });
  assert.deepEqual(
    items.map((item) => [item.label, item.keepTyped]),
    [["No match found", true]],
  );
  await pair.dispose();
});

test("a link that needs a folder shows the file's name, except for an image", () => {
  const vault = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  for (const path of [
    "a/Meeting.md",
    "b/Meeting.md",
    "a/plan.pdf",
    "b/plan.pdf",
    "a/shot.png",
    "b/shot.png",
    "Solo.md",
  ]) {
    vault.upsertFile({ path, uri: `file:///vault/${path}`, mtime: 0, size: 0 });
  }
  const inserts = (query: string) =>
    suggestions(vault, "Home.md", { kind: "link", query }).map(
      (item) => item.insert,
    );
  assert.deepEqual(inserts("meeting"), [
    "a/Meeting|Meeting",
    "b/Meeting|Meeting",
  ]);
  assert.deepEqual(inserts("plan"), ["a/plan.pdf|plan", "b/plan.pdf|plan"]);
  assert.deepEqual(inserts("shot"), ["a/shot.png", "b/shot.png"]);
  assert.deepEqual(inserts("solo"), ["Solo"]);
  // The `./` VSCodian writes before a path is no folder.
  const relative = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "relative",
  });
  for (const path of ["d/Home.md", "d/Near.md"]) {
    relative.upsertFile({
      path,
      uri: `file:///vault/${path}`,
      mtime: 0,
      size: 0,
    });
  }
  const [near] = suggestions(relative, "d/Home.md", {
    kind: "link",
    query: "Near",
  });
  assert.ok(!near!.insert.includes("|"), near!.insert);

  // Tab leaves the added name selected, to type over, as in Obsidian.
  for (const [doc, expected] of [
    ["[[meet]]", "[[a/Meeting|Meeting]]"],
    ["[[meet", "[[a/Meeting|Meeting]]"],
    ["[[me¦et]]", "[[a/Meeting|Meeting]]"],
  ] as const) {
    const at = doc.includes("¦") ? doc.indexOf("¦") : "[[meet".length;
    const state = EditorState.create({ doc: doc.replace("¦", "") });
    const next = state.update(
      acceptedEdit(state, {
        range: { from: 2, to: at },
        item: { insert: "a/Meeting|Meeting" },
        trigger: linkSuggestion({ state, pos: at })!,
        tab: true,
      }),
    ).state;
    const { from, to } = next.selection.main;
    assert.equal(next.doc.toString(), expected, doc);
    assert.equal(next.sliceDoc(from, to), "Meeting", doc);
  }
});

test("in a table row the display text's | is written \\|", () => {
  const accept = (marked: string, how: "enter" | "tab" | "#") => {
    const caret = marked.indexOf("¦");
    const state = EditorState.create({ doc: marked.replace("¦", "") });
    const trigger = linkSuggestion({ state, pos: caret })!;
    const accepted = {
      range: { from: trigger.from, to: caret },
      item: { insert: "a/Meeting|Meeting" },
      trigger,
    };
    const next = state.update(
      how === "#"
        ? drillEdit(state, accepted, how)
        : acceptedEdit(state, { ...accepted, tab: how === "tab" }),
    ).state;
    return next.doc.line(1).text;
  };
  const table = (row: string) => `${row}\n| --- |`;
  assert.equal(
    accept(table("| [[meet¦ |"), "enter"),
    "| [[a/Meeting\\|Meeting]] |",
  );
  assert.equal(
    accept(table("| [[meet¦ |"), "tab"),
    "| [[a/Meeting\\|Meeting]] |",
  );
  assert.equal(
    accept(table("| [[meet¦]] |"), "#"),
    "| [[a/Meeting#\\|Meeting]] |",
  );
  // Inside an existing link, its own alias stays the only one.
  assert.equal(
    accept(table("| [[me¦ta\\|x]] |"), "enter"),
    "| [[a/Meeting\\|x]] |",
  );
});

test("a nested subpath lists the headings under its parents", () => {
  const vault = index();
  vault.setMetadata(
    "Note.md",
    metadata("# One\n## Sub a\n### Deep\n## Sub b\n# Two\n## Sub c"),
  );
  const inserts = (query: string) =>
    suggestions(vault, "Home.md", {
      kind: "heading",
      query,
      note: "Note",
    }).map((item) => item.insert);
  assert.deepEqual(inserts("One#"), ["One#Sub a", "One#Deep", "One#Sub b"]);
  assert.deepEqual(inserts("one#de"), ["one#Deep"]);
  assert.deepEqual(inserts("One#Sub a#"), ["One#Sub a#Deep"]);
  assert.deepEqual(inserts("Two#"), ["Two#Sub c"]);
  assert.deepEqual(inserts("Three#"), []);
  const [destination] = suggestions(vault, "Home.md", {
    kind: "heading",
    query: "One#Sub b",
    note: "Note",
    destination: "relative",
  });
  assert.equal(destination!.insert, "One#Sub%20b");
});

test("each parent of a nested subpath is looked for in the one before", () => {
  const vault = index();
  vault.setMetadata(
    "Note.md",
    metadata("# A\n## B\n### C\n## D\n# E\n## B\n# F | G\n## H"),
  );
  const inserts = (query: string) =>
    suggestions(vault, "Home.md", {
      kind: "heading",
      query,
      note: "Note",
    }).map((item) => item.insert);
  assert.deepEqual(inserts("A#"), ["A#B", "A#C", "A#D"]);
  assert.deepEqual(inserts("A#B#"), ["A#B#C"]);
  assert.deepEqual(inserts("A#C#"), []);
  assert.deepEqual(inserts("A#B#c"), ["A#B#C"]);
  assert.deepEqual(inserts("E#"), ["E#B"]);
  assert.deepEqual(inserts("X#"), []);
  // Only the first B counts, though the one under E is also a B.
  assert.deepEqual(inserts("B#"), ["B#C"]);
  // Empty pieces name no parent.
  assert.deepEqual(inserts("A#C"), ["A#C"]);
  assert.deepEqual(inserts("A##d"), ["A#D"]);
  // The next parent must be inside the section of the one before.
  assert.deepEqual(inserts("B#D#"), []);
  // A parent is named by its text, or as a link writes it.
  assert.deepEqual(inserts("f g#"), ["f g#H"]);
  assert.deepEqual(inserts("F | G#"), ["F | G#H"]);
});

test("# and ^ take the highlighted row and go on inside the link", () => {
  const drill = (marked: string, insert: string, character: "#" | "^") => {
    const caret = marked.indexOf("¦");
    const state = EditorState.create({ doc: marked.replace("¦", "") });
    const trigger = linkSuggestion({ state, pos: caret })!;
    const next = state.update(
      drillEdit(
        state,
        { range: { from: trigger.from, to: caret }, item: { insert }, trigger },
        character,
      ),
    ).state;
    const text = next.doc.toString();
    const head = next.selection.main.head;
    return `${text.slice(0, head)}¦${text.slice(head)}`;
  };
  assert.equal(drill("[[mee¦]]", "Meet", "#"), "[[Meet#¦]]");
  assert.equal(drill("> - [[mee¦", "Meet", "^"), "> - [[Meet^¦");
  assert.equal(
    drill("[[mee¦]]", "a/Meeting|Meeting", "#"),
    "[[a/Meeting#¦|Meeting]]",
  );
  assert.equal(drill("[[Meet#Go¦]]", "Goals", "#"), "[[Meet#Goals#¦]]");
  // A display text needs the link closed, or a later pick lands before it.
  for (const character of ["#", "^"] as const) {
    assert.equal(
      drill("[[mee¦word", "a/Meeting|Meeting", character),
      `[[a/Meeting${character}¦|Meeting]]word`,
    );
  }
  // Inside an existing link, its alias stays.
  assert.equal(drill("[[me¦ta|x]]", "Meet", "#"), "[[Meet#¦|x]]");
});

test("after | the note's aliases are offered as display text", () => {
  const vault = index();
  vault.setMetadata(
    "Note.md",
    metadata("---\naliases: [Alias, Another name]\n---\n"),
  );
  const rows = (query: string, note = "Note", useWikilinks = true) =>
    new SuggestionIndex(vault)
      .query("Home.md", { kind: "display", query, note }, useWikilinks)
      .map((item) => item.insert);
  assert.deepEqual(rows(""), ["Alias", "Another name"]);
  assert.deepEqual(rows("anot"), ["Another name"]);
  assert.deepEqual(rows("anot", "Note", false), ["Another name"]);
  assert.deepEqual(rows("zzz"), []);
  assert.deepEqual(rows("a", "Ghost"), []);
  const [typed] = noMatch({
    vault,
    source: "Home.md",
    request: { kind: "display", query: "", note: "" },
    useWikilinks: false,
  });
  assert.equal(typed?.keepTyped, true);
  // Accepting replaces the whole display text and finishes the link.
  for (const [marked, tab, expected, selected] of [
    ["[[Note|an¦]]", false, "[[Note|Another name]]", ""],
    ["[[Note|an¦ld]] tail", false, "[[Note|Another name]] tail", ""],
    ["| [[Note\\|an¦", false, "| [[Note\\|Another name]]", ""],
    ["[[Note|an¦ld]]", true, "[[Note|Another name]]", "Another name"],
  ] as const) {
    const caret = marked.indexOf("¦");
    const state = EditorState.create({ doc: marked.replace("¦", "") });
    const trigger = linkSuggestion({ state, pos: caret })!;
    const next = state.update(
      acceptedEdit(state, {
        range: { from: trigger.from, to: caret },
        item: { insert: "Another name" },
        trigger,
        tab,
      }),
    ).state;
    const { from, to } = next.selection.main;
    assert.equal(next.doc.toString(), expected, marked);
    assert.equal(next.sliceDoc(from, to), selected, marked);
  }
});

test("Tab completes a nested tag one level past what was matched", () => {
  const tab = (doc: string, insert: string) => {
    const state = EditorState.create({ doc });
    const trigger = tagSuggestion({ state, pos: doc.length })!;
    const transaction = state.update(
      acceptedEdit(state, {
        range: { from: trigger.from, to: doc.length },
        item: { insert },
        trigger,
        tab: true,
      }),
    );
    const next = transaction.state;
    assert.equal(next.selection.main.head, next.doc.length);
    return [next.doc.toString(), asksForSuggestions([transaction])];
  };
  assert.deepEqual(tab("#pro", "project/alpha/one"), ["#project/", true]);
  assert.deepEqual(tab("- #project/al", "project/alpha/one"), [
    "- #project/alpha/",
    true,
  ]);
  assert.deepEqual(tab("#alp", "project/alpha"), ["#project/alpha", false]);
  assert.deepEqual(tab("#pro", "project"), ["#project", false]);
  assert.deepEqual(tab("#", "project/alpha"), ["#project/alpha", false]);
  assert.deepEqual(tab("#项", "项目/子"), ["#项目/", true]);
});

test("Shift+Enter finishes a [[ link with the text exactly as typed", () => {
  const press = (marked: string) => {
    const caret = marked.indexOf("¦");
    const state = EditorState.create({ doc: marked.replace("¦", "") });
    const trigger = (linkSuggestion({ state, pos: caret }) ??
      tagSuggestion({ state, pos: caret }))!;
    const edit = typedLinkEdit(state, trigger, caret);
    if (!edit) {
      return undefined;
    }
    const next = state.update(edit).state;
    const head = next.selection.main.head;
    const text = next.doc.toString();
    return `${text.slice(0, head)}¦${text.slice(head)}`;
  };
  assert.equal(press("[[meet¦]]"), "[[meet]]¦");
  assert.equal(press("> - ![[meet¦ tail"), "> - ![[meet]]¦ tail");
  assert.equal(press("[[Note#Sec¦]]"), "[[Note#Sec]]¦");
  assert.equal(press("[[Note|al¦]]"), "[[Note|al]]¦");
  assert.equal(press("[x](me¦"), undefined);
  assert.equal(press("#me¦"), undefined);
});

test("a note with a .MD or .markdown extension is offered by its name, as a note", () => {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  for (const path of ["Home.md", "Shout.MD", "dir/Long.markdown"]) {
    index.upsertFile({
      path,
      uri: `file:///vault/${path}`,
      size: 0,
      mtime: 0,
      excluded: false,
    });
  }
  const labels = (query: string) =>
    suggestions(index, "Home.md", { kind: "link", query }).map((item) => [
      item.label,
      item.insert,
    ]);
  assert.deepEqual(labels("shout"), [["Shout", "Shout"]]);
  assert.deepEqual(labels("long"), [["Long.markdown", "Long.markdown"]]);
  assert.deepEqual(labels("markdown"), [["Long.markdown", "Long.markdown"]]);
  assert.deepEqual(labels("dir/lon"), [["Long.markdown", "Long.markdown"]]);
  assert.deepEqual(labels("Shout.MD"), [["Shout", "Shout"]]);
});

test("a .markdown suggestion opens the long-extension sibling", () => {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  for (const path of ["folder/Topic.md", "folder/Topic.markdown"]) {
    index.upsertFile({ path, uri: `file:///vault/${path}`, mtime: 0, size: 0 });
  }
  const [item] = suggestions(index, "Home.md", {
    kind: "link",
    query: "markdown",
  });
  assert.equal(item?.label, "Topic.markdown");
  assert.equal(
    index.resolveLink(item.insert.split("|")[0]!, "Home.md")?.path,
    "folder/Topic.markdown",
  );
});

test("a nested parent may be deeper than a child, and a mixed list is left alone", () => {
  const heading = (text: string, level: number) =>
    candidate(text, "", {
      kind: "heading",
      target: index().file("Note.md")!,
      text,
      level,
    });
  const entries = [heading("A", 1), heading("B", 2), heading("C", 3)];
  entries.push(heading("D", 4));
  assert.deepEqual(
    underParents(entries, "a#c#").entries.map((entry) => entry.label),
    ["D"],
  );
  const mixed = [
    ...entries,
    candidate("x", "", { kind: "literal", text: "x" }),
  ];
  assert.deepEqual(underParents(mixed, "A#b"), {
    entries: mixed,
    query: "A#b",
  });
});
