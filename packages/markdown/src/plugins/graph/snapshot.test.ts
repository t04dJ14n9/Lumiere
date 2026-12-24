import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../markdown/metadata";
import { presentSnapshot } from "./snapshot";
import type { GraphNote } from "./project";
import type { GraphScope } from "./scope";

const scope: GraphScope = {
  id: "vault",
  name: "vault",
  vaultRoot: "file:///vault",
};

function note(path: string, body: string): GraphNote {
  return { path, metadata: metadata(body) };
}

test("a graph snapshot keeps untyped notes and refuses an oversized payload", () => {
  // Paths near the protocol's limit: within the note cap, past the byte cap.
  const folder = "d".repeat(900);
  const notes: GraphNote[] = [
    note("notes/metrics/topic.md", "---\ntype: metric\ntitle: Topic\n---\n"),
  ];
  for (let index = 0; index < 9000; index += 1) {
    notes.push(note(`${folder}/n${index}.md`, ""));
  }
  const snapshot = presentSnapshot({
    scope,
    notes,
    resolve: () => ({ status: "missing" }),
    completeness: "ready",
    generation: 1,
    mode: "global",
    depth: 2,
    colorBy: "type",
    filters: {
      types: [],
      tags: [],
      folders: [],
      text: "",
      existingOnly: false,
      showOrphans: true,
    },
    maxNodes: 20_000,
    maxEdges: 100_000,
  });
  assert.equal(snapshot.nodes.ids.length, 0);
  assert.match(snapshot.reason ?? "", /too large/);
  assert.ok(snapshot.facets.types.includes("metric"));
});

test("paths that cannot fit the protocol are left out of the drawing", () => {
  const snapshot = presentSnapshot({
    scope,
    notes: [
      note("notes/ok.md", "---\ntype: metric\n---\n"),
      note(`notes/${"p".repeat(1100)}.md`, "---\ntype: metric\n---\n"),
    ],
    resolve: () => ({ status: "missing" }),
    completeness: "indexing",
    generation: 2,
    mode: "global",
    depth: 2,
    colorBy: "type",
    filters: {
      types: [],
      tags: [],
      folders: [],
      text: "",
      existingOnly: false,
      showOrphans: true,
    },
    maxNodes: 2000,
    maxEdges: 20000,
  });
  assert.deepEqual(snapshot.nodes.ids, ["notes/ok.md"]);
  assert.equal(snapshot.completeness, "indexing");
});

test("a vault over the note cap is refused without resolving its links", () => {
  const request = {
    scope,
    notes: [
      note("a/one.md", "---\ntags: x\n---\n[[two]]\n"),
      note("two.md", "[[one]]\n"),
    ],
    completeness: "ready" as const,
    generation: 1,
    mode: "global" as const,
    depth: 1,
    colorBy: "type" as const,
    filters: {
      types: [],
      tags: [],
      folders: [],
      text: "",
      existingOnly: false,
      showOrphans: true,
    },
    maxNodes: 1,
    maxEdges: 20000,
  };
  let resolved = 0;
  const resolve = () => {
    resolved += 1;
    return { status: "missing" as const };
  };
  const refused = presentSnapshot({ ...request, resolve });
  assert.equal(refused.nodes.ids.length, 0);
  assert.match(refused.reason ?? "", /2 notes/);
  assert.deepEqual(refused.facets, { types: [], tags: ["x"], folders: ["a"] });
  assert.equal(resolved, 0);

  // Filters that bring it under the cap, or that need the links, resolve them.
  const narrowed = { ...request.filters, folders: ["a"] };
  presentSnapshot({ ...request, filters: narrowed, resolve });
  assert.equal(resolved, 2);
});
