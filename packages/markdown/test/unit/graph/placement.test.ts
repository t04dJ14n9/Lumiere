import test from "node:test";
import assert from "node:assert/strict";
import {
  LINK_DISTANCE,
  place,
  placeForLayout,
} from "../../../src/webview/graph/placement";
import type { PlacementNode } from "../../../src/webview/graph/placement";

function laid(
  nodes: readonly PlacementNode[],
  edges: readonly { source: string; target: string }[],
  saved?: ReadonlyMap<string, { x: number; y: number }>,
) {
  const positions = new Map<string, { x: number; y: number }>();
  place(nodes, edges, saved ?? new Map(), positions);
  return positions;
}

function star(count: number): {
  nodes: PlacementNode[];
  edges: { source: string; target: string }[];
} {
  const nodes: PlacementNode[] = [{ id: "focus", focus: true }];
  const edges: { source: string; target: string }[] = [];
  for (let index = 0; index < count; index += 1) {
    const id = `n${index}`;
    nodes.push({ id });
    edges.push({ source: "focus", target: id });
  }
  return { nodes, edges };
}

function minGap(
  positions: ReadonlyMap<string, { x: number; y: number }>,
): number {
  const points = [...positions.values()];
  let best = Infinity;
  for (let left = 0; left < points.length; left += 1) {
    for (let right = left + 1; right < points.length; right += 1) {
      const a = points[left];
      const b = points[right];
      if (!a || !b) {
        continue;
      }
      best = Math.min(best, Math.hypot(a.x - b.x, a.y - b.y));
    }
  }
  return best;
}

test("the focus note is seeded at the origin", () => {
  const { nodes, edges } = star(4);
  const positions = laid(nodes, edges);
  assert.deepEqual(positions.get("focus"), { x: 0, y: 0 });
});

test("neighbours of the focus sit on distinct angles of one ring", () => {
  const { nodes, edges } = star(4);
  const positions = laid(nodes, edges);
  const leaves = ["n0", "n1", "n2", "n3"].map((id) => positions.get(id));
  for (const leaf of leaves) {
    assert.ok(leaf);
    assert.ok(Math.abs(Math.hypot(leaf.x, leaf.y) - 1) < 1e-9);
  }
  const angles = leaves.map((leaf) => Math.atan2(leaf?.y ?? 0, leaf?.x ?? 0));
  angles.sort((left, right) => left - right);
  for (let index = 0; index < angles.length; index += 1) {
    const current = angles[index] ?? 0;
    const next = angles[(index + 1) % angles.length] ?? 0;
    const gap =
      index === angles.length - 1
        ? next + Math.PI * 2 - current
        : next - current;
    assert.ok(Math.abs(gap - Math.PI / 2) < 1e-9, `gap ${gap}`);
  }
});

test("a hub's further neighbours fill a disk around it, not a fan", () => {
  const nodes: PlacementNode[] = [{ id: "focus", focus: true }, { id: "hub" }];
  const edges: { source: string; target: string }[] = [
    { source: "focus", target: "hub" },
  ];
  for (let index = 0; index < 24; index += 1) {
    const id = `n${index}`;
    nodes.push({ id });
    edges.push({ source: "hub", target: id });
  }
  const positions = laid(nodes, edges);
  const hub = positions.get("hub");
  assert.ok(hub);
  const outward = { x: hub.x, y: hub.y };
  let behind = 0;
  let furthest = 0;
  for (let index = 0; index < 24; index += 1) {
    const point = positions.get(`n${index}`);
    assert.ok(point);
    const dx = point.x - hub.x;
    const dy = point.y - hub.y;
    furthest = Math.max(furthest, Math.hypot(dx, dy));
    if (dx * outward.x + dy * outward.y < 0) {
      behind += 1;
    }
  }
  assert.ok(behind > 4, `only ${behind} notes sit behind the hub`);
  assert.ok(furthest < 8, `disk radius ${furthest}`);
});

test("a further neighbour is seeded outward of the note that links it", () => {
  const positions = laid(
    [{ id: "focus", focus: true }, { id: "near" }, { id: "far" }],
    [
      { source: "focus", target: "near" },
      { source: "near", target: "far" },
    ],
  );
  const near = positions.get("near");
  const far = positions.get("far");
  assert.ok(near && far);
  const nearRadius = Math.hypot(near.x, near.y);
  const farRadius = Math.hypot(far.x, far.y);
  assert.ok(farRadius > nearRadius + 0.5, `${farRadius} vs ${nearRadius}`);
});

test("the same graph seeds the same positions", () => {
  const nodes: PlacementNode[] = [
    { id: "focus", focus: true },
    { id: "a" },
    { id: "b" },
    { id: "solo" },
  ];
  const edges = [
    { source: "focus", target: "a" },
    { source: "a", target: "b" },
  ];
  const saved = new Map([["a", { x: 1.5, y: -0.25 }]]);
  assert.deepEqual(
    [...laid(nodes, edges, saved)],
    [...laid(nodes, edges, saved)],
  );
});

test("saved positions are kept, including a saved focus", () => {
  const saved = new Map([
    ["focus", { x: 5, y: -2 }],
    ["kept", { x: -4, y: 8 }],
  ]);
  const positions = laid(
    [{ id: "focus", focus: true }, { id: "kept" }, { id: "fresh" }],
    [
      { source: "focus", target: "kept" },
      { source: "focus", target: "fresh" },
    ],
    saved,
  );
  assert.deepEqual(positions.get("focus"), { x: 5, y: -2 });
  assert.deepEqual(positions.get("kept"), { x: -4, y: 8 });
  const fresh = positions.get("fresh");
  assert.ok(fresh);
  const offset = Math.hypot(fresh.x - 5, fresh.y + 2);
  assert.ok(offset > 0.5, `fresh landed ${offset} from the focus`);
});

test("no two seeded nodes share a position", () => {
  const nodes: PlacementNode[] = [
    { id: "note", focus: true },
    { id: "solo" },
    { id: "other" },
  ];
  const edges: { source: string; target: string }[] = [];
  for (let index = 0; index < 12; index += 1) {
    const id = `n${index}`;
    nodes.push({ id });
    edges.push({ source: "note", target: id });
  }
  nodes.push({ id: "deeper" });
  edges.push({ source: "n0", target: "deeper" });
  edges.push({ source: "other", target: "solo" });
  const positions = laid(nodes, edges);
  assert.equal(positions.size, nodes.length);
  assert.ok(minGap(positions) > 0.6, `closest ${minGap(positions)}`);
  assert.deepEqual(positions.get("note"), { x: 0, y: 0 });
});

test("neighbours of an already placed note take distinct angles around it", () => {
  const saved = new Map([["hub", { x: 2, y: 3 }]]);
  const positions = laid(
    [{ id: "hub" }, { id: "a" }, { id: "b" }, { id: "c" }],
    [
      { source: "hub", target: "a" },
      { source: "hub", target: "b" },
      { source: "hub", target: "c" },
    ],
    saved,
  );
  assert.deepEqual(positions.get("hub"), { x: 2, y: 3 });
  const leaves = ["a", "b", "c"].map((id) => {
    const point = positions.get(id);
    assert.ok(point);
    return point;
  });
  for (const leaf of leaves) {
    const radius = Math.hypot(leaf.x - 2, leaf.y - 3);
    assert.ok(Math.abs(radius - 1) < 1e-9, `radius ${radius}`);
  }
  assert.ok(minGap(positions) > 0.6);
});

test("seeding drops positions for notes that left the graph", () => {
  const positions = new Map([["gone", { x: 1, y: 1 }]]);
  place([{ id: "focus", focus: true }], [], new Map(), positions);
  assert.equal(positions.has("gone"), false);
  assert.deepEqual(positions.get("focus"), { x: 0, y: 0 });
});

test("saved positions survive when they are the same map as the output", () => {
  const { nodes, edges } = star(3);
  const positions = new Map([["n1", { x: 7, y: -3 }]]);
  place(nodes, edges, positions, positions);
  assert.deepEqual(positions.get("n1"), { x: 7, y: -3 });
  assert.equal(positions.size, nodes.length);
});

test("a new note starts a link's length from its neighbour, in the layout's units", () => {
  const positions = new Map<string, { x: number; y: number }>();
  const saved = new Map([["hub", { x: 700, y: -300 }]]);
  placeForLayout(
    [{ id: "hub" }, { id: "new" }],
    [{ source: "new", target: "hub" }],
    saved,
    positions,
  );
  assert.deepEqual(positions.get("hub"), { x: 700, y: -300 });
  const added = positions.get("new")!;
  assert.ok(
    Math.abs(Math.hypot(added.x - 700, added.y + 300) - LINK_DISTANCE) < 1e-6,
  );
});

test("a large new drawing is seeded apart, with linked notes near each other", () => {
  const nodes = Array.from({ length: 6000 }, (_, i) => ({ id: `n${i}` }));
  // Chains of ten, scattered through the list: n0, n600, n1200, …
  const edges = nodes.flatMap((node, i) =>
    i < 5400 ? [{ source: node.id, target: `n${i + 600}` }] : [],
  );
  const positions = new Map<string, { x: number; y: number }>();
  placeForLayout(nodes, edges, new Map(), positions);
  assert.equal(positions.size, nodes.length);
  const spots = new Set(
    [...positions.values()].map((p) => `${Math.round(p.x)},${Math.round(p.y)}`),
  );
  assert.equal(spots.size, nodes.length);
  const lengths = edges
    .map(({ source, target }) => {
      const a = positions.get(source)!;
      const b = positions.get(target)!;
      return Math.hypot(a.x - b.x, a.y - b.y);
    })
    .sort((a, b) => a - b);
  // The drawing is some 3,000 units across.
  assert.ok(lengths[lengths.length >> 1]! < 3 * LINK_DISTANCE);
});

/** A drawing of 400 linked dots on a disk of radius 600, as a layout leaves it. */
function cloud() {
  const nodes = Array.from({ length: 400 }, (_, i) => ({ id: `n${i}` }));
  const saved = new Map(
    nodes.map((node, i) => {
      const radius = 600 * Math.sqrt((i + 1) / 400);
      const angle = i * 2.4;
      return [
        node.id,
        { x: radius * Math.cos(angle), y: radius * Math.sin(angle) },
      ];
    }),
  );
  const edges = nodes
    .slice(1)
    .map((node) => ({ source: node.id, target: "n0" }));
  return { nodes, edges, saved };
}

const distance = (a: { x: number; y: number }, b = { x: 0, y: 0 }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

test("a new note with no links appears just outside the drawing", () => {
  const { nodes, edges, saved } = cloud();
  const positions = new Map<string, { x: number; y: number }>();
  const lone = ["new", "another", "third"].map((id) => ({ id }));
  placeForLayout([...nodes, ...lone], edges, saved, positions);
  for (const { id } of lone) {
    const radius = distance(positions.get(id)!);
    assert.ok(radius > 600 && radius < 600 + 3 * LINK_DISTANCE, `${radius}`);
  }
});

test("new notes that only link each other appear together, outside", () => {
  const { nodes, edges, saved } = cloud();
  const positions = new Map<string, { x: number; y: number }>();
  placeForLayout(
    [...nodes, { id: "new" }, { id: "gone" }],
    [...edges, { source: "new", target: "gone" }],
    saved,
    positions,
  );
  assert.ok(distance(positions.get("new")!) > 600);
  assert.ok(
    distance(positions.get("gone")!, positions.get("new")) <=
      1.5 * LINK_DISTANCE,
  );
});

test("thousands of new notes start by their kept neighbours, the rest outside", () => {
  const { nodes, edges, saved } = cloud();
  const added = Array.from({ length: 3000 }, (_, i) => ({ id: `m${i}` }));
  // A third hang from kept notes, a third from those, a third from nothing.
  const links = added.slice(0, 2000).map((node, i) => ({
    source: node.id,
    target: i < 1000 ? `n${i % 400}` : `m${i - 1000}`,
  }));
  const positions = new Map<string, { x: number; y: number }>();
  placeForLayout([...nodes, ...added], [...edges, ...links], saved, positions);
  assert.equal(positions.size, 3400);
  for (const { source, target } of links) {
    const length = distance(positions.get(source)!, positions.get(target));
    assert.ok(length <= 3 * LINK_DISTANCE, `${source} ${length}`);
  }
  for (const { id } of added.slice(2000)) {
    assert.ok(distance(positions.get(id)!) > 600, id);
  }
});
