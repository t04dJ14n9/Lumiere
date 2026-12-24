import assert from "node:assert/strict";
import test from "node:test";
import { packDrawing, unpackDrawing } from "../../../src/plugins/graph/columns";
import { protocol } from "../../../src/plugins/graph/protocol";
import { presentSnapshot } from "../../../src/plugins/graph/snapshot";
import { emptyFilters } from "../../../src/plugins/graph/filters";
import { metadata } from "../../../src/markdown/metadata";

test("columns give back the dots and lines, labelled by file name", () => {
  const nodes = [
    { id: "a/One.md", color: "#111111", indexing: false, focus: true },
    { id: "Two.md", color: "#222222", indexing: true },
    { id: "/unresolved/b/Gone", color: "", indexing: false },
  ];
  const edges = [
    { source: "a/One.md", target: "Two.md", count: 2 },
    { source: "Two.md", target: "/unresolved/b/Gone", count: 1 },
    { source: "Two.md", target: "not drawn", count: 1 },
  ];
  assert.deepEqual(unpackDrawing(packDrawing(nodes, edges)), {
    nodes: [
      {
        id: "a/One.md",
        title: "One",
        color: "#111111",
        indexing: false,
        focus: true,
      },
      { id: "Two.md", title: "Two", color: "#222222", indexing: true },
      {
        id: "/unresolved/b/Gone",
        title: "Gone",
        color: "",
        indexing: false,
        missing: true,
      },
    ],
    edges: edges.slice(0, 2),
  });
});

test("a missing note whose link ends in a slash is labelled without the prefix", () => {
  const nodes = [{ id: "/unresolved/folder/", color: "", indexing: false }];
  assert.equal(
    unpackDrawing(packDrawing(nodes, [])).nodes[0]!.title,
    "folder/",
  );
});

test("a note that links itself, and a canvas's extension, cross the columns", () => {
  const nodes = [
    { id: "One.md", color: "#111111", indexing: false, selfLinked: true },
    { id: "a/Board.canvas", color: "#111111", indexing: false },
    { id: "Table.base", color: "#111111", indexing: false },
  ];
  assert.deepEqual(
    unpackDrawing(packDrawing(nodes, [])).nodes.map((node) => [
      node.title,
      node.selfLinked,
    ]),
    [
      ["One", true],
      ["Board.canvas", undefined],
      ["Table.base", undefined],
    ],
  );
});

test("a vault of 10,000 notes is drawn, in a message under 100 bytes a dot", () => {
  const count = 10_000;
  const notes = Array.from({ length: count }, (_, i) => ({
    path: `area ${i % 100}/Note about topic ${i}.md`,
    metadata: metadata(
      `[[n${(i + 1) % count}]] [[n${(i + 7) % count}]] [[n${(i * 13) % count}]]\n`,
    ),
  }));
  const snapshot = presentSnapshot({
    scope: { id: "v", name: "v", vaultRoot: "file:///v" },
    notes,
    resolve: (linktext) => ({
      status: "file",
      path: notes[Number(linktext.slice(1))]!.path,
    }),
    completeness: "ready",
    generation: 1,
    mode: "global",
    depth: 1,
    colorBy: "type",
    filters: emptyFilters(),
    maxNodes: 20_000,
    maxEdges: 100_000,
  });
  assert.equal(snapshot.nodes.ids.length, count);
  const message = protocol.notifications.snapshot.parse(snapshot);
  assert.ok(JSON.stringify(message).length < 100 * count);
});
