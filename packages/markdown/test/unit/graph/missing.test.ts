import assert from "node:assert/strict";
import test from "node:test";
import { metadata } from "../../../src/markdown/metadata";
import { emptyFilters, filterGraph } from "../../../src/plugins/graph/filters";
import type { GraphFilters } from "../../../src/plugins/graph/filters";
import { buildNoteGraph } from "../../../src/plugins/graph/project";
import { drawGraph } from "../../../src/plugins/graph/view";

/** Each link names the note of that path without `.md`, else nothing. */
function graphOf(notes: Record<string, string>) {
  return buildNoteGraph({
    notes: Object.entries(notes).map(([path, text]) => ({
      path,
      metadata: metadata(text),
    })),
    resolve: (linktext) => {
      const path = `${linktext.replace(/\.md$/, "")}.md`;
      return path in notes ? { status: "file", path } : { status: "missing" };
    },
  });
}

const missingIn = (graph: ReturnType<typeof graphOf>) =>
  graph.nodes
    .filter((node) => node.missing)
    .map((node) => [node.id, node.title]);

test("a link to no file is a dot, named by the path as written", () => {
  const graph = graphOf({
    "A.md":
      "[[Gone]] [[Gone#a]] [[Gone|x]] ![[Gone]] [x](Gone.md) [[gone]] [[folder/Gone]] [x](./Gone.md) ![[gone.png]] [[#here]]\n",
  });
  assert.deepEqual(missingIn(graph), [
    ["/unresolved/Gone", "Gone"],
    ["/unresolved/gone", "gone"],
    ["/unresolved/folder/Gone", "Gone"],
    ["/unresolved/./Gone", "Gone"],
    ["/unresolved/gone.png", "gone.png"],
  ]);
  assert.equal(
    graph.edges.find((edge) => edge.target === "/unresolved/Gone")?.count,
    5,
  );
});

const VAULT = {
  "work/A.md": "---\ntype: metric\ntags: [t]\n---\n[[Gone]]\n",
  "home/B.md": "[[Lost]]\n",
  "C.md": "[[C]]\n",
};

function shown(
  filters: Partial<GraphFilters>,
  notes: Record<string, string> = VAULT,
) {
  return filterGraph(graphOf(notes), { ...emptyFilters(), ...filters })
    .nodes.map((node) => node.id)
    .sort();
}

test("Existing files only is off at first, and turns missing notes and their lines off", () => {
  assert.equal(emptyFilters().existingOnly, false);
  assert.ok(shown({}).includes("/unresolved/Gone"));
  const graph = filterGraph(graphOf(VAULT), {
    ...emptyFilters(),
    existingOnly: true,
  });
  assert.deepEqual(graph.edges, []);
  assert.deepEqual(shown({ existingOnly: true }), [
    "C.md",
    "home/B.md",
    "work/A.md",
  ]);
});

test("a missing note stays when a note that passes the filter links to it", () => {
  const kept = ["/unresolved/Gone", "work/A.md"];
  assert.deepEqual(shown({ text: "work" }), kept);
  assert.deepEqual(shown({ folders: ["work"] }), kept);
  assert.deepEqual(shown({ types: ["metric"] }), kept);
  assert.deepEqual(shown({ tags: ["t"] }), kept);
  // Its own name is not tested against the text.
  assert.deepEqual(shown({ text: "lost" }), []);
});

test("Orphans off drops dots with no line in the graph drawn", () => {
  // C links only itself: an orphan. A missing note never is one.
  assert.deepEqual(shown({ showOrphans: false }), [
    "/unresolved/Gone",
    "/unresolved/Lost",
    "home/B.md",
    "work/A.md",
  ]);
  // With the missing notes hidden, the notes that only linked them are.
  assert.deepEqual(shown({ showOrphans: false, existingOnly: true }), []);
  // So is a note whose only neighbour a filter hides.
  assert.deepEqual(
    shown(
      { showOrphans: false, text: "one" },
      { "one.md": "[[two]]\n", "two.md": "" },
    ),
    [],
  );
});

test("a missing note has no colour of a type, folder or tag, and no legend entry", () => {
  const drawn = drawGraph(graphOf(VAULT), {
    mode: "global",
    depth: 1,
    colorBy: "folder",
    filters: emptyFilters(),
    maxNodes: 100,
    maxEdges: 100,
  });
  assert.deepEqual(
    drawn.nodes.filter((node) => node.missing).map((node) => node.color),
    ["", ""],
  );
  assert.equal(
    drawn.legend.reduce((sum, entry) => sum + entry.count, 0),
    3,
  );
});

test("a local drawing does not reach notes through a missing one", () => {
  const drawn = drawGraph(
    graphOf({ "A.md": "[[Gone]]\n", "B.md": "[[Gone]]\n" }),
    {
      mode: "local",
      depth: 3,
      colorBy: "type",
      filters: emptyFilters(),
      focusId: "A.md",
      maxNodes: 100,
      maxEdges: 100,
    },
  );
  assert.deepEqual(
    drawn.nodes.map((node) => node.id),
    ["A.md", "/unresolved/Gone"],
  );
});

test("a note that links itself is marked, and is still an orphan", () => {
  const graph = graphOf({
    "A.md": "[[A]] [[A#x]]\n",
    "B.md": "[[#here]]\n",
    "C.md": "[t](#here)\n",
    "D.md": "[t](https://example.com/#x) [[A]]\n",
  });
  assert.deepEqual(
    graph.nodes.map((node) => [node.id, node.selfLinked === true]),
    [
      ["A.md", true],
      ["B.md", true],
      ["C.md", true],
      ["D.md", false],
    ],
  );
  // Orphans off hides it: a link to itself is no line.
  const linked = filterGraph(graph, { ...emptyFilters(), showOrphans: false });
  assert.deepEqual(
    linked.nodes.map((node) => node.id),
    ["A.md", "D.md"],
  );
});

test("canvas and base files are dots as notes are", () => {
  const files = ["board.canvas", "table.base", "pic.png"];
  const graph = buildNoteGraph({
    notes: [
      { path: "A.md", metadata: metadata("[[board.canvas]] ![[pic.png]]\n") },
      ...files.map((path) => ({ path })),
    ],
    resolve: (linktext) => ({ status: "file", path: linktext }),
  });
  assert.deepEqual(
    graph.nodes.map((node) => [node.id, node.title, node.indexing]),
    [
      ["A.md", "A", false],
      ["board.canvas", "board.canvas", false],
      ["table.base", "table.base", false],
    ],
  );
  assert.deepEqual(
    graph.edges.map((edge) => edge.target),
    ["board.canvas"],
  );
  const shown = filterGraph(graph, { ...emptyFilters(), showOrphans: false });
  assert.deepEqual(
    shown.nodes.map((node) => node.id),
    ["A.md", "board.canvas"],
  );
});
