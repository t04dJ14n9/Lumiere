import test from "node:test";
import assert from "node:assert/strict";
import { vaultScope } from "./choose";
import { collectNotes, indexCompleteness } from "./collect";
import { selectScope } from "./scope";
import type { GraphScope } from "./scope";
import type { GraphNote } from "./project";

const scope = (name: string): GraphScope =>
  vaultScope({ index: { root: `file:///vaults/${name}` } });

test("a vault scope is named after its folder", () => {
  assert.deepEqual(scope("personal"), {
    id: encodeURIComponent("file:///vaults/personal"),
    name: "personal",
    vaultRoot: "file:///vaults/personal",
  });
});

test("an open graph keeps its vault until the user asks", () => {
  assert.equal(
    selectScope({
      explicit: false,
      hasCurrent: true,
      choices: [scope("a"), scope("b")],
    }).kind,
    "keep",
  );
});

test("the active note's vault is used without a workspace guess", () => {
  const owner = scope("a");
  assert.deepEqual(
    selectScope({
      explicit: false,
      hasCurrent: false,
      owner,
      choices: [owner, scope("b")],
    }),
    { kind: "use", scope: owner },
  );
});

test("with no active note, several vaults ask and none is empty", () => {
  assert.equal(
    selectScope({
      explicit: false,
      hasCurrent: false,
      choices: [scope("a"), scope("b")],
    }).kind,
    "ask",
  );
  assert.deepEqual(
    selectScope({ explicit: false, hasCurrent: false, choices: [] }),
    { kind: "empty" },
  );
});

test("one vault is used when nothing is open yet", () => {
  const only = scope("only");
  assert.deepEqual(
    selectScope({ explicit: false, hasCurrent: false, choices: [only] }),
    { kind: "use", scope: only },
  );
});

test("choosing a vault asks even when only one is open", () => {
  assert.equal(
    selectScope({
      explicit: true,
      hasCurrent: true,
      owner: scope("only"),
      choices: [scope("only")],
    }).kind,
    "ask",
  );
});

test("index completeness distinguishes a full vault from a missing parse", () => {
  assert.equal(indexCompleteness(true, false), "partial");
  assert.equal(indexCompleteness(false, true), "indexing");
  assert.equal(indexCompleteness(false, false), "ready");
});

test("collectNotes includes every markdown note in the vault", () => {
  const notesByPath = new Map<string, GraphNote["metadata"]>([
    ["a.md", undefined],
    ["wiki/b.md", undefined],
    ["pic.png", undefined],
  ]);
  const vault = {
    index: {
      files: () =>
        [...notesByPath.keys()].map((path) => ({
          path,
          extension: path.endsWith(".md") ? "md" : "png",
        })),
      metadata: (path: string) => notesByPath.get(path),
    },
  };
  const collected = collectNotes(vault as never);
  assert.deepEqual(collected.notes.map((note) => note.path).sort(), [
    "a.md",
    "wiki/b.md",
  ]);
});

test("a complete listing at the file budget is still ready", () => {
  const files = Array.from({ length: 50_000 }, (_, i) => ({
    path: `notes/${i}.md`,
  }));
  const index = { isPartial: false, files: () => files, metadata: () => ({}) };
  assert.equal(collectNotes({ index } as never).completeness, "ready");
});
