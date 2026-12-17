import assert from "node:assert/strict";
import test from "node:test";
import { emptyFilters } from "../../../src/plugins/graph/filters";
import type { NoteGraph, NoteNode } from "../../../src/plugins/graph/project";
import { drawGraph } from "../../../src/plugins/graph/view";

function note(id: string): NoteNode {
  return {
    id,
    path: id,
    title: id,
    folder: "",
    tags: [],
    indexing: false,
    degree: 1,
    orphan: false,
    unresolved: 0,
    assets: 0,
    outOfScope: 0,
  };
}

const chain: NoteGraph = {
  nodes: [note("A.md"), note("B.md"), note("C.md")],
  edges: [
    { id: "A.md->B.md", source: "A.md", target: "B.md", count: 1 },
    { id: "B.md->C.md", source: "B.md", target: "C.md", count: 1 },
  ],
};

function focusIds(mode: "global" | "local"): string[] {
  const drawn = drawGraph(chain, {
    mode,
    depth: 2,
    colorBy: "folder",
    filters: emptyFilters(),
    focusId: "A.md",
    maxNodes: 100,
    maxEdges: 100,
  });
  return drawn.nodes.filter((node) => node.focus).map((node) => node.id);
}

test("a local drawing marks the note it is centred on", () => {
  assert.deepEqual(focusIds("local"), ["A.md"]);
});

test("a global drawing marks no focus", () => {
  assert.deepEqual(focusIds("global"), []);
});
