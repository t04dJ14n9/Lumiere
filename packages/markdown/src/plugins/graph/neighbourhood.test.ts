import test from "node:test";
import assert from "node:assert/strict";
import { defaultLocalOptions } from "./local-options";
import type { LocalGraphOptions } from "./local-options";
import {
  neighbourhood,
  tagNodeId,
  unresolvedNodeId,
  type LinkLookup,
} from "./neighbourhood";

/** Notes as `path → links`; a link to a path that is not a note is an attachment, `?name` is unresolved. */
function lookup(
  links: Record<string, readonly string[]>,
  tags: Record<string, readonly string[]> = {},
): LinkLookup {
  const out = (path: string) =>
    new Map(
      (links[path] ?? [])
        .filter((target) => !target.startsWith("?"))
        .map((target) => [target, 1]),
    );
  return {
    outgoing: out,
    incoming: (path) =>
      Object.keys(links)
        .filter((source) => source !== path && out(source).has(path))
        .map((source) => ({ path: source, count: 1 })),
    unresolved: (path) =>
      new Map(
        (links[path] ?? [])
          .filter((target) => target.startsWith("?"))
          .map((target) => [target.slice(1), 1]),
      ),
    isNote: (path) => path.endsWith(".md"),
    tags: (path) => tags[path] ?? [],
  };
}

const options = (
  overrides: Partial<LocalGraphOptions> = {},
): LocalGraphOptions => ({ ...defaultLocalOptions(1), ...overrides });

function drawn(
  focus: string,
  links: Record<string, readonly string[]>,
  overrides: Partial<LocalGraphOptions>,
) {
  const found = neighbourhood(focus, options(overrides), lookup(links), 100);
  return {
    nodes: found.nodes.map((node) => node.id).sort(),
    edges: found.edges.map((edge) => `${edge.source}>${edge.target}`).sort(),
  };
}

// The triangle A → B → C → A, drawn around A. Obsidian's rule as VSCodian
// reads it (PARITY.md, unverified): a hop follows the enabled directions from
// the nodes the last hop reached, and draws the links it followed; Neighbor
// links adds every other link among the nodes reached.
const TRIANGLE = { "A.md": ["B.md"], "B.md": ["C.md"], "C.md": ["A.md"] };

const TRIANGLE_CASES: {
  depth: number;
  incoming: boolean;
  outgoing: boolean;
  neighbors: boolean;
  nodes: string[];
  edges: string[];
}[] = [
  // Depth 1, both directions: B (A's link) and C (links to A); B → C was not followed.
  {
    depth: 1,
    incoming: true,
    outgoing: true,
    neighbors: false,
    nodes: ["A.md", "B.md", "C.md"],
    edges: ["A.md>B.md", "C.md>A.md"],
  },
  {
    depth: 1,
    incoming: true,
    outgoing: true,
    neighbors: true,
    nodes: ["A.md", "B.md", "C.md"],
    edges: ["A.md>B.md", "B.md>C.md", "C.md>A.md"],
  },
  {
    depth: 1,
    incoming: false,
    outgoing: true,
    neighbors: false,
    nodes: ["A.md", "B.md"],
    edges: ["A.md>B.md"],
  },
  {
    depth: 1,
    incoming: true,
    outgoing: false,
    neighbors: false,
    nodes: ["A.md", "C.md"],
    edges: ["C.md>A.md"],
  },
  // Neighbor links never adds nodes: C is not reached going out one hop.
  {
    depth: 1,
    incoming: false,
    outgoing: true,
    neighbors: true,
    nodes: ["A.md", "B.md"],
    edges: ["A.md>B.md"],
  },
  // Depth 2 going out: A → B → C. C → A is a link the search did not follow.
  {
    depth: 2,
    incoming: false,
    outgoing: true,
    neighbors: false,
    nodes: ["A.md", "B.md", "C.md"],
    edges: ["A.md>B.md", "B.md>C.md"],
  },
  {
    depth: 2,
    incoming: false,
    outgoing: true,
    neighbors: true,
    nodes: ["A.md", "B.md", "C.md"],
    edges: ["A.md>B.md", "B.md>C.md", "C.md>A.md"],
  },
  // Neither direction: the focus alone.
  {
    depth: 3,
    incoming: false,
    outgoing: false,
    neighbors: true,
    nodes: ["A.md"],
    edges: [],
  },
];

for (const expected of TRIANGLE_CASES) {
  const { depth, incoming, outgoing, neighbors } = expected;
  test(`triangle around A: depth ${depth}, incoming ${incoming}, outgoing ${outgoing}, neighbor links ${neighbors}`, () => {
    assert.deepEqual(
      drawn("A.md", TRIANGLE, { depth, incoming, outgoing, neighbors }),
      { nodes: expected.nodes, edges: expected.edges },
    );
  });
}

test("each hop reaches one ring further, and a cycle is visited once", () => {
  const chain = {
    "A.md": ["B.md"],
    "B.md": ["C.md"],
    "C.md": ["D.md"],
    "D.md": ["A.md"],
    "E.md": [],
  };
  const reach = (depth: number) => drawn("A.md", chain, { depth }).nodes;
  assert.deepEqual(reach(1), ["A.md", "B.md", "D.md"]);
  assert.deepEqual(reach(2), ["A.md", "B.md", "C.md", "D.md"]);
  assert.deepEqual(reach(5), ["A.md", "B.md", "C.md", "D.md"]);
});

test("attachments are nodes only with Attachments on, and two notes reach each other through one only then", () => {
  const notes = { "A.md": ["img.png"], "B.md": ["img.png"] };
  assert.deepEqual(drawn("A.md", notes, { depth: 2 }).nodes, ["A.md"]);
  assert.deepEqual(drawn("A.md", notes, { depth: 2, attachments: true }), {
    nodes: ["A.md", "B.md", "img.png"],
    edges: ["A.md>img.png", "B.md>img.png"],
  });
});

test("unresolved links are leaf nodes unless Existing files only is on", () => {
  const notes = { "A.md": ["?Missing", "B.md"], "B.md": [] };
  assert.deepEqual(drawn("A.md", notes, {}).nodes, [
    unresolvedNodeId("Missing"),
    "A.md",
    "B.md",
  ]);
  assert.deepEqual(drawn("A.md", notes, { existingOnly: true }).nodes, [
    "A.md",
    "B.md",
  ]);
});

test("tags are leaf nodes with Tags on: notes sharing one are not reached through it", () => {
  const found = neighbourhood(
    "A.md",
    options({ depth: 3, tags: true }),
    lookup({ "A.md": [], "B.md": [] }, { "A.md": ["#x"], "B.md": ["#x"] }),
    100,
  );
  assert.deepEqual(
    found.nodes.map((node) => node.id),
    ["A.md", tagNodeId("#x")],
  );
  assert.deepEqual(found.edges, [
    { source: "A.md", target: tagNodeId("#x"), count: 1 },
  ]);
});

test("a self link is no edge, and a focus with no links is drawn alone", () => {
  assert.deepEqual(drawn("A.md", { "A.md": ["A.md"] }, {}), {
    nodes: ["A.md"],
    edges: [],
  });
});

test("a search that reaches more than the limit stops and says so", () => {
  const hub: Record<string, string[]> = { "Hub.md": [] };
  for (let index = 0; index < 50; index++) {
    hub["Hub.md"]!.push(`N${index}.md`);
  }
  const found = neighbourhood("Hub.md", options(), lookup(hub), 10);
  assert.equal(found.overflow, true);
  assert.deepEqual(found.nodes, []);
});
