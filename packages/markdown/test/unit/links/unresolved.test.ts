import { provideHostServices } from "../../../src/shared/host";
import { fakeHost } from "../../support/vscode-fake";
import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { createRoot } from "@workshop/core";
import { metadata } from "../../../src/markdown/metadata";
import { linksHost } from "../../../src/plugins/links/host";
import { MAX_KNOWN_NOTES, protocol } from "../../../src/plugins/links/protocol";
import {
  unresolvedKey,
  knownNoteKeys,
} from "../../../src/plugins/links/target";
import {
  unresolvedLinks,
  knownNotes,
  wikiLinkRenderer,
} from "../../../src/plugins/links/webview";
import { documentTree } from "../../../src/plugins/livePreview/document-tree";
import { inlineDecorations } from "../../../src/plugins/livePreview/inline";
import { inlineRenderers } from "../../../src/plugins/livePreview/registry";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import { Endpoint } from "../../../src/shared/rpc/endpoint";
import type { PanelShell } from "../../../src/shared/host";

test("an unresolved key is the link path as written, lower-cased, without subpath or alias", () => {
  assert.equal(unresolvedKey("New Note"), "new note");
  assert.equal(unresolvedKey("Folder/Note#Heading"), "folder/note");
  assert.equal(unresolvedKey("Note#^block|alias"), "note");
  assert.equal(unresolvedKey("#Heading"), "");
});

/** The classes of every wikilink mark, with the cursor at `cursor`. */
function wikiLinkClasses(
  doc: string,
  cursor: number,
  unresolved: string[],
  known: string[] = [],
) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [
      documentTree,
      inlineRenderers.of(wikiLinkRenderer),
      unresolvedLinks.init(() => new Set(unresolved)),
      knownNotes.init(() => new Set(known)),
    ],
  });
  const classes: Record<string, string> = {};
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (_from, _to, value) => {
      const href = value.spec.attributes?.["data-href"];
      if (href) {
        classes[href] = value.spec.class;
      }
    },
  );
  return classes;
}

test("rendered wikilinks to missing notes are styled unresolved; revealed ones are not", () => {
  const doc = "[[Missing]] [[Here|alias]] [[missing#Part]] [[#Top]]\n\nend";
  assert.deepEqual(wikiLinkClasses(doc, doc.length, ["missing"]), {
    Missing: "md-link md-link-rendered is-unresolved",
    Here: "md-link md-link-rendered",
    "missing#Part": "md-link md-link-rendered is-unresolved",
    "#Top": "md-link md-link-rendered",
  });
  assert.equal(
    wikiLinkClasses(doc, 3, ["missing"]).Missing,
    "md-link",
    "a revealed link shows its source, without unresolved styling",
  );
});

function connectedEndpoints() {
  let toClient: (value: unknown) => void = () => {};
  let toHost: (value: unknown) => void = () => {};
  const scope = { after: () => () => {} };
  const host = new Endpoint(
    {
      send: (value) => toClient(value),
      listen(listener) {
        toHost = listener;
        return () => {};
      },
    },
    scope,
  );
  const client = new Endpoint(
    {
      send: (value) => toHost(value),
      listen(listener) {
        toClient = listener;
        return () => {};
      },
    },
    scope,
  );
  return { host, client };
}

test("the links host sends the note's unresolved set, then only its changes", async () => {
  const index = new MemoryVaultIndex({
    root: "memory:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  const entry = (path: string) => ({
    uri: `memory:///vault/${encodeURI(path)}`,
    path,
    mtime: 1,
    size: 1,
  });
  index.replaceFiles([entry("A.md"), entry("B.md")]);
  index.setMetadata("A.md", metadata("[[B]] [[Missing]] [[missing#x]] [[C]]"));
  index.notifyResolved();

  const { host, client } = connectedEndpoints();
  const root = createRoot();
  root.provide("rpc", host);
  root.provide("vault", index);
  provideHostServices(root, fakeHost());
  root.provide("resources", {
    load: async () => {
      throw new Error("Unused");
    },
  });
  const panel = {
    document: { uri: "memory:///vault/A.md" },
    active: () => true,
  } as PanelShell;
  root.plugin(linksHost, { panel });
  await root.settled();

  const updates: string[][] = [];
  client.on(protocol, "unresolvedChanged", (paths) => {
    updates.push(paths);
  });
  assert.deepEqual(await client.call(protocol, "unresolved", {}), [
    "c",
    "missing",
  ]);

  index.upsertFile(entry("Missing.md"));
  index.notifyResolved();
  index.notifyResolved();
  index.setMetadata("A.md", metadata("[[B]] [[Missing]] [[D]]"));
  index.notifyResolved();
  await new Promise((resolve) => setTimeout(resolve, 10));
  // Both changes happened in one task: the set is state, so only the
  // latest one is sent.
  assert.deepEqual(updates, [["d"]]);

  await root.dispose();
  host.dispose();
  client.dispose();
});

test("rendered Markdown links to missing notes are styled unresolved; revealed ones are not", () => {
  const doc = "See [Missing](Missing.md) and [Here](Here.md).\n\nend";
  const classes = (cursor: number) => {
    const state = EditorState.create({
      doc,
      selection: EditorSelection.cursor(cursor),
      extensions: [
        documentTree,
        unresolvedLinks.init(() => new Set(["missing"])),
      ],
    });
    const byHref: Record<string, string> = {};
    inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
      0,
      doc.length,
      (_from, _to, value) => {
        const href = value.spec.attributes?.["data-href"];
        if (href && value.spec.class?.includes("md-link")) {
          byHref[href] = value.spec.class;
        }
      },
    );
    return byHref;
  };
  assert.deepEqual(classes(doc.length), {
    "Missing.md": "md-link md-link-rendered is-unresolved",
    "Here.md": "md-link md-link-rendered",
  });
  // Caret inside the Missing link reveals source — no unresolved class.
  const revealed = classes(doc.indexOf("Missing]"));
  assert.equal(revealed["Missing.md"], "md-link");
});

test("unresolved accepts an embedded note URI for that note's outbound misses", async () => {
  const index = new MemoryVaultIndex({
    root: "memory:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  const entry = (path: string) => ({
    uri: `memory:///vault/${encodeURI(path)}`,
    path,
    mtime: 1,
    size: 1,
  });
  index.replaceFiles([entry("Host.md"), entry("Embed.md")]);
  index.setMetadata("Host.md", metadata("![[Embed]]"));
  index.setMetadata("Embed.md", metadata("[[OnlyInEmbed]] [[Host]]"));
  index.notifyResolved();

  const { host, client } = connectedEndpoints();
  const root = createRoot();
  root.provide("rpc", host);
  root.provide("vault", index);
  provideHostServices(root, fakeHost());
  root.provide("resources", {
    load: async () => {
      throw new Error("Unused");
    },
  });
  const panel = {
    document: { uri: "memory:///vault/Host.md" },
    active: () => true,
  } as PanelShell;
  root.plugin(linksHost, { panel });
  await root.settled();

  assert.deepEqual(await client.call(protocol, "unresolved", {}), []);
  assert.deepEqual(
    await client.call(protocol, "unresolved", {
      source: "memory:///vault/Embed.md",
    }),
    ["onlyinembed"],
  );
  assert.deepEqual(
    await client.call(protocol, "unresolved", {
      source: "memory:///elsewhere/Evil.md",
    }),
    [],
  );

  await root.dispose();
  host.dispose();
  client.dispose();
});

/** A memory vault holding `paths`; those in `excluded` are Excluded files. */
function vaultOf(
  paths: readonly string[],
  excluded: readonly string[] = [],
): MemoryVaultIndex {
  const index = new MemoryVaultIndex({
    root: "memory:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  index.replaceFiles(
    paths.map((path) => ({
      uri: `memory:///vault/${encodeURI(path)}`,
      path,
      mtime: 1,
      size: 1,
      excluded: excluded.includes(path),
    })),
  );
  return index;
}

test("known note keys are basenames and aliases", () => {
  const index = vaultOf(["Folder/Note.md"]);
  index.setMetadata(
    "Folder/Note.md",
    metadata("---\naliases: [Big Map]\n---\n"),
  );
  assert.deepEqual(knownNoteKeys(index), ["big map", "note"]);
});

test("known keys name attachments with their extension and keep excluded notes", () => {
  const index = vaultOf(
    ["Papers/Paper.pdf", "image.PNG", "Archive/Old.markdown", "Excluded.md"],
    ["Excluded.md"],
  );
  assert.deepEqual(knownNoteKeys(index), [
    "excluded",
    "image.png",
    "old",
    "paper.pdf",
  ]);
});

test("links to attachments and excluded notes stay bright before the unresolved set arrives", () => {
  const known = knownNoteKeys(
    vaultOf(["Papers/Paper.pdf", "Excluded.md", "Here.md"], ["Excluded.md"]),
  );
  const doc =
    "[[Paper.pdf]] [[Papers/Paper.pdf#page=3]] [[Excluded]] [[Missing.pdf]] end";
  assert.deepEqual(wikiLinkClasses(doc, doc.length, [], known), {
    "Paper.pdf": "md-link md-link-rendered",
    "Papers/Paper.pdf#page=3": "md-link md-link-rendered",
    Excluded: "md-link md-link-rendered",
    "Missing.pdf": "md-link md-link-rendered is-unresolved",
  });
});

test("too many known keys send none, which turns optimistic dimming off", () => {
  const paths = Array.from(
    { length: MAX_KNOWN_NOTES + 1 },
    (_, n) => `n${n}.md`,
  );
  const keys = knownNoteKeys(vaultOf(paths));
  assert.deepEqual(keys, []);
  const doc = "[[n0]] [[Missing]] end";
  assert.deepEqual(wikiLinkClasses(doc, doc.length, [], keys), {
    n0: "md-link md-link-rendered",
    Missing: "md-link md-link-rendered",
  });
});

test("a missing link dims from vault known-keys before the unresolved set updates", () => {
  const doc = "[[Missing]] [[Here]] end";
  // Authoritative unresolved set still empty (overlay lag); known notes loaded.
  assert.deepEqual(wikiLinkClasses(doc, doc.length, [], ["here"]), {
    Missing: "md-link md-link-rendered is-unresolved",
    Here: "md-link md-link-rendered",
  });
  // Without known notes, keep prior behaviour (looks resolved until re-index).
  assert.deepEqual(wikiLinkClasses(doc, doc.length, [], []), {
    Missing: "md-link md-link-rendered",
    Here: "md-link md-link-rendered",
  });
});

test("the path basename matches known notes for folder/Note keys", () => {
  const doc = "[[Folder/Note]] end";
  assert.equal(
    wikiLinkClasses(doc, doc.length, [], ["note"])["Folder/Note"],
    "md-link md-link-rendered",
  );
});

test("unresolvedKey decodes percent-encoded Markdown destinations to match known notes", () => {
  const alphaDecoded = "Alpha（Beta-Gamma）.md";
  const alphaEncoded = encodeURIComponent(alphaDecoded);
  const sampleDecoded = "样例.md";
  const sampleEncoded = encodeURIComponent(sampleDecoded);

  assert.equal(unresolvedKey(alphaEncoded), unresolvedKey(alphaDecoded));
  assert.equal(unresolvedKey(alphaEncoded), "alpha（beta-gamma）");
  assert.equal(unresolvedKey(sampleEncoded), unresolvedKey(sampleDecoded));
  assert.equal(unresolvedKey(sampleEncoded), "样例");

  // #fragment and |alias still stripped after decode
  assert.equal(
    unresolvedKey(`${alphaEncoded}#Heading|alias`),
    "alpha（beta-gamma）",
  );
  assert.equal(unresolvedKey(`${sampleEncoded}#^block`), "样例");

  // Literal filename # via %23 stays in the path (split is on literal # only)
  assert.equal(unresolvedKey("foo%23bar.md"), "foo#bar");
});

test("percent-encoded Markdown destinations stay bright when known notes have the decoded key", () => {
  const alphaDecoded = "Alpha（Beta-Gamma）.md";
  const alphaEncoded = encodeURIComponent(alphaDecoded);
  const sampleDecoded = "样例.md";
  const sampleEncoded = encodeURIComponent(sampleDecoded);
  const doc = `See [Alpha](${alphaEncoded}) and [样例](${sampleEncoded}) and [Plain](Plain.md).\n\nend`;

  const classes = (known: string[]) => {
    const state = EditorState.create({
      doc,
      selection: EditorSelection.cursor(doc.length),
      extensions: [
        documentTree,
        unresolvedLinks.init(() => new Set()),
        knownNotes.init(() => new Set(known)),
      ],
    });
    const byHref: Record<string, string> = {};
    inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
      0,
      doc.length,
      (_from, _to, value) => {
        const href = value.spec.attributes?.["data-href"];
        if (href && value.spec.class?.includes("md-link")) {
          byHref[href] = value.spec.class;
        }
      },
    );
    return byHref;
  };

  const known = ["alpha（beta-gamma）", "样例", "plain"];
  const byHref = classes(known);
  assert.equal(
    byHref[alphaEncoded],
    "md-link md-link-rendered",
    "encoded Alpha with fullwidth parens must not false-dim",
  );
  assert.equal(
    byHref[sampleEncoded],
    "md-link md-link-rendered",
    "encoded Unicode basename must not false-dim",
  );
  assert.equal(byHref["Plain.md"], "md-link md-link-rendered");

  // Without decode, known-keys miss would dim — confirm missing note still dims
  assert.equal(
    classes(["plain"])[alphaEncoded],
    "md-link md-link-rendered is-unresolved",
  );
});

test("a wikilink unresolved key stays literal; Markdown destinations still decode", () => {
  assert.equal(unresolvedKey("A%2B", true), "a%2b");
  assert.equal(unresolvedKey("Note%20one", true), "note%20one");
  assert.equal(unresolvedKey("A%2B#Heading|alias", true), "a%2b");
  assert.equal(unresolvedKey("Meeting: notes", true), "meeting: notes");
  assert.equal(unresolvedKey("A%2B"), "a+");
  assert.equal(unresolvedKey("Note%20one"), "note one");
  assert.equal(unresolvedKey("foo%23bar.md"), "foo#bar");
});

test("wikilink unresolved styling matches the literal path Follow Link opens", () => {
  const encoded =
    "See [[A%2B]] and [[Note%20one]] and [[Meeting: notes]].\n\nend";
  // File A%2B.md exists: the literal key is known, the decoded a+ is not.
  assert.equal(
    wikiLinkClasses(encoded, encoded.length, [], ["a%2b"])["A%2B"],
    "md-link md-link-rendered",
  );
  // File Note one.md exists: decoding would look resolved, but Follow Link
  // looks for Note%20one.md, so the wikilink is unresolved.
  assert.equal(
    wikiLinkClasses(encoded, encoded.length, ["note%20one"], ["note one"])[
      "Note%20one"
    ],
    "md-link md-link-rendered is-unresolved",
  );
  assert.equal(
    wikiLinkClasses(encoded, encoded.length, [], ["meeting: notes"])[
      "Meeting: notes"
    ],
    "md-link md-link-rendered",
  );
});

test("known keys are made once while no name or alias changes, and always equal a fresh list", () => {
  const build = () => {
    const index = vaultOf(["Folder/Note.md", "Other.md", "pic.png"]);
    index.setMetadata("Other.md", metadata("[[Note]]"));
    return index;
  };
  const index = build();
  let listed = 0;
  const files = index.files.bind(index);
  index.files = () => {
    listed++;
    return files();
  };
  const first = knownNoteKeys(index);
  // Every panel asks after every typing pause; typing changes no name.
  index.setMetadata("Other.md", metadata("words first, [[Note]]"));
  assert.equal(knownNoteKeys(index), first);
  assert.equal(knownNoteKeys(index), first);
  assert.equal(listed, 1);

  const entry = (path: string) => ({
    uri: `memory:///vault/${path}`,
    path,
    mtime: 1,
    size: 1,
  });
  const edits: [string, (index: MemoryVaultIndex) => void][] = [
    [
      "an alias",
      (i) => i.setMetadata("Other.md", metadata("---\naliases: [Mapa]\n---\n")),
    ],
    ["a new file", (i) => i.upsertFile(entry("New.md"))],
    ["a deleted file", (i) => i.deleteFile("pic.png")],
    ["a rename", (i) => i.renameFile("Other.md", entry("Moved.md"))],
  ];
  const applied: ((index: MemoryVaultIndex) => void)[] = [];
  for (const [name, edit] of edits) {
    edit(index);
    applied.push(edit);
    assert.notEqual(knownNoteKeys(index), first, `${name} makes a new list`);
    const fresh = build();
    applied.forEach((apply) => apply(fresh));
    assert.deepEqual(knownNoteKeys(index), knownNoteKeys(fresh), name);
  }
});
