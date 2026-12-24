import test from "node:test";
import assert from "node:assert/strict";
import {
  HARD_MAX_EDGES,
  HARD_MAX_NODES,
  HARD_MAX_PAYLOAD_BYTES,
} from "../../../src/plugins/graph/admission";
import { collectNotes } from "../../../src/plugins/graph/collect";
import { emptyFilters } from "../../../src/plugins/graph/filters";
import { defaultLocalOptions } from "../../../src/plugins/graph/local-options";
import type { LocalGraphOptions } from "../../../src/plugins/graph/local-options";
import {
  localSnapshot,
  signatureOf,
  withinPayload,
} from "../../../src/plugins/graph/local-snapshot";
import { unresolvedNodeId } from "../../../src/plugins/graph/neighbourhood";
import { buildNoteGraph } from "../../../src/plugins/graph/project";
import { drawGraph } from "../../../src/plugins/graph/view";
import { memoryVaults, ROOT } from "../views/fakes";

const NOTES = {
  "A.md":
    "---\nrelated: '[[E]]'\n---\n[[B]] and [[C]] and ![[pic.png]] #topic\n",
  "B.md": "[[C]] [[C]] [[Missing]]\n",
  "C.md": "[[D]]\n",
  "D.md": "[[A]]\n",
  "E.md": "plain\n",
  "F.md": "[[pic.png]]\n",
  "G.md": "alone\n",
  "pic.png": "",
};

function snapshotOf(
  focusPath: string,
  overrides: Partial<LocalGraphOptions> = {},
  limits = { maxNodes: 2000, maxEdges: 20000 },
) {
  const { index } = memoryVaults(NOTES);
  return localSnapshot({
    index,
    scopeId: ROOT,
    focusPath,
    options: { ...defaultLocalOptions(1), ...overrides },
    completeness: "ready",
    ...limits,
  });
}

test("with every direction and neighbor links on, the pane draws the panel's local graph", () => {
  const { index, vaults } = memoryVaults(NOTES);
  const vault = vaults.all()[0]!;
  const graph = buildNoteGraph({
    notes: collectNotes(vault).notes,
    resolve: (linktext, sourcePath, syntax) => {
      const file = index.resolveLink(linktext, sourcePath, syntax);
      return file ? { status: "file", path: file.path } : { status: "missing" };
    },
  });
  for (const [depth, existingOnly] of [1, 2, 3].flatMap(
    (hops) =>
      [
        [hops, false],
        [hops, true],
      ] as const,
  )) {
    const panel = drawGraph(graph, {
      mode: "local",
      depth,
      colorBy: "type",
      filters: { ...emptyFilters(), existingOnly },
      focusId: "A.md",
      maxNodes: 2000,
      maxEdges: 20000,
    });
    const pane = snapshotOf("A.md", {
      depth,
      neighbors: true,
      existingOnly,
    });
    assert.deepEqual(
      pane.nodes.map((node) => node.id).sort(),
      panel.nodes.map((node) => node.id).sort(),
      `depth ${depth}, existing only ${existingOnly}: nodes`,
    );
    const edges = (list: { source: string; target: string; count: number }[]) =>
      list.map((edge) => `${edge.source}>${edge.target}×${edge.count}`).sort();
    assert.deepEqual(edges(pane.edges), edges(panel.edges), `depth ${depth}`);
  }
});

test("frontmatter links are edges, and the focus is marked", () => {
  const drawn = snapshotOf("A.md", { existingOnly: true });
  assert.ok(drawn.edges.some((edge) => edge.id === "A.md->E.md"));
  assert.deepEqual(
    drawn.nodes.filter((node) => node.focus).map((node) => node.id),
    ["A.md"],
  );
  assert.equal(drawn.focusId, "A.md");
  assert.deepEqual(
    drawn.nodes.map((node) => node.title).sort(),
    ["A", "B", "D", "E"].concat("C").sort(),
  );
});

test("search keeps the focus and matching nodes; Orphans off drops what is left unlinked", () => {
  const searched = snapshotOf("A.md", { depth: 2, search: "c" });
  assert.deepEqual(searched.nodes.map((node) => node.id).sort(), [
    "A.md",
    "C.md",
  ]);
  const linked = snapshotOf("A.md", { search: "e", orphans: false });
  assert.deepEqual(
    linked.nodes.map((node) => node.id),
    ["A.md", "E.md"],
  );
  const alone = snapshotOf("G.md", { orphans: false });
  assert.deepEqual(
    alone.nodes.map((node) => node.id),
    ["G.md"],
    "the focus stays",
  );
});

test("unresolved, attachment and tag nodes have their own kinds", () => {
  const drawn = snapshotOf("A.md", {
    depth: 2,
    attachments: true,
    tags: true,
  });
  const kinds = new Map(drawn.nodes.map((node) => [node.id, node.kind]));
  assert.equal(kinds.get("pic.png"), "attachment");
  assert.equal(kinds.get("F.md"), "note", "reached through the attachment");
  assert.equal(kinds.get(unresolvedNodeId("Missing")), "unresolved");
  assert.equal(kinds.get("/tag/#topic"), "tag");
});

test("a missing note is labelled with the last part of its name", () => {
  const { index } = memoryVaults({ "A.md": "[[folder/Gone]]\n" });
  const drawn = localSnapshot({
    index,
    scopeId: ROOT,
    focusPath: "A.md",
    options: defaultLocalOptions(1),
    completeness: "ready",
    maxNodes: 10,
    maxEdges: 10,
  });
  assert.deepEqual(
    drawn.nodes.map((node) => node.title),
    ["A", "Gone"],
  );
});

test("search does not test a missing note: it stays while a shown note links it", () => {
  const ids = (search: string) =>
    snapshotOf("A.md", { depth: 2, search })
      .nodes.map((node) => node.id)
      .sort();
  assert.deepEqual(ids("b"), ["/unresolved/Missing", "A.md", "B.md"]);
  assert.deepEqual(ids("missing"), ["A.md"]);
});

test("a neighbourhood over the caps is refused before it is drawn", () => {
  const nodes = snapshotOf("A.md", { depth: 5 }, { maxNodes: 3, maxEdges: 9 });
  assert.deepEqual(nodes.nodes, []);
  assert.match(nodes.reason ?? "", /more than 3 dots/);
  const edges = snapshotOf("A.md", { depth: 5 }, { maxNodes: 50, maxEdges: 2 });
  assert.deepEqual(edges.nodes, []);
  assert.match(edges.reason ?? "", /more than 2 links/);
});

test("the pane, built on each note switch, stops far below the vault graph's caps", () => {
  const links = Array.from({ length: 2000 }, (_, i) => `[[m${i}]]`).join(" ");
  const { index } = memoryVaults({ "A.md": links });
  const drawn = localSnapshot({
    index,
    scopeId: ROOT,
    focusPath: "A.md",
    options: defaultLocalOptions(1),
    completeness: "ready",
    maxNodes: HARD_MAX_NODES,
    maxEdges: HARD_MAX_EDGES,
  });
  assert.deepEqual(drawn.nodes, []);
  assert.match(drawn.reason ?? "", /more than 2000 dots.*Lower the depth/);
});

test("a snapshot over the payload cap is sent as a refusal", () => {
  const drawn = snapshotOf("A.md");
  assert.equal(withinPayload(drawn, signatureOf(drawn)), drawn);
  const huge = "x".repeat(HARD_MAX_PAYLOAD_BYTES + 1);
  const refused = withinPayload(drawn, huge);
  assert.deepEqual(refused.nodes, []);
  assert.ok(refused.reason);
});

test("a note whose path is too long to name is refused, not sent broken", () => {
  const drawn = snapshotOf(`${"deep/".repeat(250)}Note.md`);
  assert.equal(drawn.focusId, undefined);
  assert.deepEqual(drawn.nodes, []);
  assert.match(drawn.reason ?? "", /too long/);
});

test("the pane draws canvas and base files as notes, and marks self-links", () => {
  const { index } = memoryVaults({
    "A.md": "[[A]] [[board.canvas]] [[table.base]] [[B]]\n",
    "B.md": "[[#here]]\n",
    "board.canvas": "",
    "table.base": "",
  });
  const { nodes } = localSnapshot({
    index,
    scopeId: ROOT,
    focusPath: "A.md",
    options: defaultLocalOptions(1),
    completeness: "ready",
    maxNodes: 2000,
    maxEdges: 20000,
  });
  assert.deepEqual(
    nodes.map((node) => [
      node.title,
      node.kind,
      node.indexing,
      node.selfLinked === true,
    ]),
    [
      ["A", "note", false, true],
      ["board.canvas", "note", false, false],
      ["table.base", "note", false, false],
      ["B", "note", false, true],
    ],
  );
});

test("the vault graph collects canvas and base files and waits for none of them", () => {
  const { vaults } = memoryVaults({
    "A.md": "",
    "board.canvas": "",
    "table.base": "",
    "pic.png": "",
  });
  const collected = collectNotes(vaults.all()[0]!);
  assert.deepEqual(collected.notes.map((note) => note.path).sort(), [
    "A.md",
    "board.canvas",
    "table.base",
  ]);
  assert.equal(collected.completeness, "ready");
});
