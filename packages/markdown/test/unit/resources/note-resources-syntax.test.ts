import test from "node:test";
import { fakeHost } from "../../support/vscode-fake";
import assert from "node:assert/strict";
import {
  NoteResources,
  resourceKind,
} from "../../../src/plugins/resources/note-resources";
import type { VaultIndex } from "../../../src/plugins/vault/api";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import type { LinkSyntax } from "../../../src/shared/vault-path";

test("NoteResources classifies and resolves .markdown notes alongside .md notes", async () => {
  assert.equal(resourceKind("Note.md"), "note");
  assert.equal(resourceKind("Note.markdown"), "note");
  assert.equal(resourceKind("Note.MARKDOWN"), "note");

  const root = "vscode-remote://host/vault";
  const vault = new MemoryVaultIndex({
    root,
    folderNote: "",
    linkFormat: "shortest",
  });
  vault.replaceFiles([
    {
      uri: `${root}/Source.md`,
      path: "Source.md",
      mtime: 1,
      size: 10,
    },
    {
      uri: `${root}/Target.markdown`,
      path: "Target.markdown",
      mtime: 1,
      size: 14,
    },
  ]);
  const resources = new NoteResources({
    source: `${root}/Source.md`,
    vault: {
      root: vault.root,
      versions: vault.versions,
      revision: (path) => vault.revision(path),
      isPartial: vault.isPartial,
      isComplete: vault.isComplete,
      files: () => vault.files(),
      file: (path) => vault.file(path),
      metadata: (path) => vault.metadata(path),
      resolveLink: (linktext, sourcePath, syntax) =>
        vault.resolveLink(linktext, sourcePath, syntax),
      resolveLinkCandidates: (linktext, sourcePath, syntax) =>
        vault.resolveLinkCandidates(linktext, sourcePath, syntax),
      resolverFor: (paths) => vault.resolverFor(paths),
      linkText: (target, sourcePath) => vault.linkText(target, sourcePath),
      markdownPath: (target, sourcePath) =>
        vault.markdownPath(target, sourcePath),
      resolvedLinks: (sourcePath) => vault.resolvedLinks(sourcePath),
      unresolvedLinks: (sourcePath) => vault.unresolvedLinks(sourcePath),
      backlinks: (targetPath) => vault.backlinks(targetPath),
      affectedBy: (...paths) => vault.affectedBy(...paths),
      tags: () => vault.tags(),
      onDidChange: (listener) => vault.onDidChange(listener),
      onDidResolve: (listener) => vault.onDidResolve(listener),
    } satisfies VaultIndex,
    host: fakeHost({
      workspace: {
        stat: async () => ({ mtime: 1, symbolicLink: false }),
        read: async () => new TextEncoder().encode("note"),
      },
    }),
    resourceUrl: (uri) => uri,
  });

  const byStem = await resources.load(
    "Target",
    `${root}/Source.md`,
    "wikilink",
  );
  assert.equal(byStem.kind, "note");
  assert.equal(byStem.source, `${root}/Target.markdown`);
  assert.equal(byStem.text, "note");

  const byFull = await resources.load(
    "Target.markdown",
    `${root}/Source.md`,
    "wikilink",
  );
  assert.equal(byFull.kind, "note");
  assert.equal(byFull.source, `${root}/Target.markdown`);
  assert.equal(byFull.text, "note");
});

test("a Markdown image whose path has spaces resolves, as its link is written encoded", async () => {
  const root = "file:///vault";
  const vault = new MemoryVaultIndex({
    root,
    folderNote: "",
    linkFormat: "shortest",
  });
  vault.replaceFiles(
    ["Notes/Plan.md", "Attachments/My image.png", "100% done.png"].map(
      (path) => ({
        uri: `${root}/${encodeURI(path)}`,
        path,
        mtime: 1,
        size: 1,
      }),
    ),
  );
  const resources = new NoteResources({
    source: `${root}/Notes/Plan.md`,
    vault,
    host: fakeHost({
      workspace: {
        stat: async () => ({ mtime: 1, symbolicLink: false }),
        read: async () => new Uint8Array(),
      },
    }),
    resourceUrl: (uri) => uri,
  });
  const load = (target: string, syntax: LinkSyntax) =>
    resources.load(target, `${root}/Notes/Plan.md`, syntax);

  assert.equal(
    (await load("../Attachments/My%20image.png", "markdown")).source,
    `${root}/Attachments/My%20image.png`,
  );
  assert.equal(
    (await load("100%25%20done.png", "markdown")).source,
    `${root}/100%25%20done.png`,
  );
  // A wikilink is never percent-encoded.
  await assert.rejects(load("My%20image.png", "wikilink"), /not found/);
  assert.equal(
    (await load("My image.png", "wikilink")).source,
    `${root}/Attachments/My%20image.png`,
  );
});

test("a base snapshot reads each note's links once, not every note's per note", async () => {
  const { metadata } = await import("../../../src/markdown/metadata");
  const root = "file:///vault";
  const index = new MemoryVaultIndex({
    root,
    folderNote: "",
    linkFormat: "shortest",
  });
  const notes = ["A.md", "B.md", "C.md", "Self.md"];
  index.replaceFiles(
    [...notes, "View.base"].map((path) => ({
      uri: `${root}/${path}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  index.setMetadata("A.md", metadata("[[B]] [[C]] [[B]]"));
  index.setMetadata("B.md", metadata("[[C]]"));
  index.setMetadata("C.md", metadata("no links"));
  index.setMetadata("Self.md", metadata("[[Self]] [[C]]"));
  const asked = { resolvedLinks: 0, backlinks: 0 };
  const vault = new Proxy(index, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (typeof value !== "function") {
        return value;
      }
      return (...args: unknown[]) => {
        if (key === "resolvedLinks" || key === "backlinks") {
          asked[key]++;
        }
        return value.apply(target, args);
      };
    },
  });
  const resources = new NoteResources({
    source: `${root}/A.md`,
    vault,
    host: fakeHost({
      workspace: { stat: async () => ({ mtime: 1, symbolicLink: false }) },
    }),
    resourceUrl: (uri) => uri,
  });
  const base = await resources.load("View.base", `${root}/A.md`, "wikilink");
  const backlinks = Object.fromEntries(
    base.entries!.map((entry) => [entry.path, entry.backlinks]),
  );
  for (const note of notes) {
    // As the index's, and a note that links to itself lists itself.
    const self = index.resolvedLinks(note).has(note) ? [note] : [];
    assert.deepEqual(
      backlinks[note],
      [...index.backlinks(note).map((link) => link.path), ...self],
      `${note}'s backlinks are the index's`,
    );
  }
  // `file.backlinks` lists a file that links to itself, unlike the panel.
  assert.deepEqual(backlinks["Self.md"], ["Self.md"]);
  assert.deepEqual(backlinks["C.md"], ["A.md", "B.md", "Self.md"]);
  assert.equal(asked.backlinks, 0, "no note inverts every note's links");
  assert.equal(asked.resolvedLinks, notes.length + 1, "once per file");
});
