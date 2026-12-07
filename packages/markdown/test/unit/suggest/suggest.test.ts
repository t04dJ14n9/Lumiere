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
  completionEdit,
} from "../../../src/plugins/suggest/completion";
import { suggestions } from "../../../src/plugins/suggest/sources";
import { protocol } from "../../../src/plugins/suggest/protocol";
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
  // As in Obsidian, the note stays offered while an alias is typed, and
  // accepting keeps the typed text.
  assert.deepEqual(linkSuggestion(context("[[File|alias")), {
    kind: "link",
    query: "File",
    from: 12,
    closeLink: true,
    keepTyped: true,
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
  assert.equal(block.insert, "[block](Note.md#^block)");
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

test("an alias being typed keeps the note offered; accepting only finishes the link", () => {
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
    index.resolveLink(item.insert, "Home.md")?.path,
    "folder/Topic.markdown",
  );
});
