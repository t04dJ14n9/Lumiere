import test from "node:test";
import assert from "node:assert/strict";
import "../../support/dedicated-worker";
import {
  tickBudget,
  type LayoutEdge,
  type LayoutPoint,
} from "../../../src/webview/graph/layout-worker";

function star(
  count: number,
  clumped: boolean,
): {
  points: LayoutPoint[];
  edges: LayoutEdge[];
} {
  const points: LayoutPoint[] = [{ id: "focus", x: 0, y: 0 }];
  const edges: LayoutEdge[] = [];
  for (let index = 0; index < count; index += 1) {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / count;
    const point = clumped
      ? { x: 0.08, y: 0.08 }
      : { x: Math.cos(angle), y: Math.sin(angle) };
    points.push({ id: `n${index}`, ...point });
    edges.push({ source: "focus", target: `n${index}` });
  }
  return { points, edges };
}

/** A hub's leaves start on a semicircle, the shape depth 2 used to keep. */
function fan(leaves: number): {
  points: LayoutPoint[];
  edges: LayoutEdge[];
} {
  const points: LayoutPoint[] = [
    { id: "focus", x: 0, y: 0 },
    { id: "hub", x: 1, y: 0 },
  ];
  const edges: LayoutEdge[] = [{ source: "focus", target: "hub" }];
  for (let index = 0; index < leaves; index += 1) {
    const angle = -Math.PI / 2 + (Math.PI * index) / (leaves - 1);
    points.push({
      id: `n${index}`,
      x: 1 + Math.cos(angle) * 14,
      y: Math.sin(angle) * 14,
    });
    edges.push({ source: "hub", target: `n${index}` });
  }
  return { points, edges };
}

function minGap(points: readonly LayoutPoint[]): number {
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

function maxAbs(points: readonly LayoutPoint[]): number {
  let bound = 0;
  for (const point of points) {
    assert.equal(Number.isFinite(point.x), true);
    assert.equal(Number.isFinite(point.y), true);
    bound = Math.max(bound, Math.abs(point.x), Math.abs(point.y));
  }
  return bound;
}

function angleSpread(points: readonly LayoutPoint[]): number {
  const focus = points[0];
  assert.ok(focus);
  const angles = points
    .slice(1)
    .map((point) => Math.atan2(point.y - focus.y, point.x - focus.x));
  angles.sort((left, right) => left - right);
  let widest = 0;
  let narrowest = Infinity;
  for (let index = 0; index < angles.length; index += 1) {
    const current = angles[index] ?? 0;
    const next = angles[(index + 1) % angles.length] ?? 0;
    const gap =
      index === angles.length - 1
        ? next + Math.PI * 2 - current
        : next - current;
    widest = Math.max(widest, gap);
    narrowest = Math.min(narrowest, gap);
  }
  return widest / narrowest;
}

function radiusBand(points: readonly LayoutPoint[]): {
  low: number;
  high: number;
} {
  const focus = points[0];
  assert.ok(focus);
  let low = Infinity;
  let high = 0;
  for (const point of points.slice(1)) {
    const radius = Math.hypot(point.x - focus.x, point.y - focus.y);
    low = Math.min(low, radius);
    high = Math.max(high, radius);
  }
  return { low, high };
}

function centroid(points: readonly LayoutPoint[]): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

function maxAngularGap(points: readonly LayoutPoint[]): number {
  const center = centroid(points);
  const angles = points
    .map((point) => Math.atan2(point.y - center.y, point.x - center.x))
    .sort((left, right) => left - right);
  let widest = 0;
  for (let index = 0; index < angles.length; index += 1) {
    const current = angles[index] ?? 0;
    const next = angles[(index + 1) % angles.length] ?? 0;
    const gap =
      index === angles.length - 1
        ? next + Math.PI * 2 - current
        : next - current;
    widest = Math.max(widest, gap);
  }
  return widest;
}

/** Run the worker over a drawing and give the last positions it posts. */
function settle(
  nodes: readonly LayoutPoint[],
  edges: readonly { source: string; target: string }[],
): Promise<LayoutPoint[]> {
  const worker = globalThis as unknown as {
    onmessage(event: { data: unknown }): void;
    postMessage(reply: { type: string; positions?: Float32Array }): void;
  };
  const place = new Map(nodes.map((node, index) => [node.id, index]));
  return new Promise((resolve) => {
    let laid: LayoutPoint[] = [];
    worker.postMessage = (reply) => {
      if (reply.type === "done") {
        resolve(laid);
      } else {
        const at = reply.positions!;
        laid = nodes.map(({ id }, index) => ({
          id,
          x: at[2 * index]!,
          y: at[2 * index + 1]!,
        }));
      }
    };
    worker.onmessage({
      data: {
        type: "start",
        positions: Float32Array.from(nodes.flatMap(({ x, y }) => [x, y])),
        edges: Uint32Array.from(
          edges.flatMap(({ source, target }) => [
            place.get(source)!,
            place.get(target)!,
          ]),
        ),
      },
    });
  });
}

test("a clumped star spreads into a ring around the focus", async () => {
  const { points, edges } = star(8, true);
  const laid = await settle(points, edges);
  const gap = minGap(laid);
  const focus = laid[0];
  assert.ok(focus);
  assert.ok(gap > 12, `closest nodes are ${gap}`);
  assert.ok(maxAbs(laid) < 80, `furthest coordinate is ${maxAbs(laid)}`);
  assert.ok(Math.hypot(focus.x, focus.y) < 1e-6, "focus left the origin");
  const spread = angleSpread(laid);
  assert.ok(spread < 1.35, `angular unevenness ${spread}`);
  const band = radiusBand(laid);
  assert.ok(band.low > 15, `leaves collapsed to ${band.low}`);
  assert.ok(
    band.high - band.low < band.low * 0.25,
    `radii ${band.low}..${band.high}`,
  );
});

test("forces keep an even ring spread instead of collapsing it", async () => {
  const { points, edges } = star(6, false);
  const laid = await settle(points, edges);
  const gap = minGap(laid);
  assert.ok(gap > 12, `closest nodes are ${gap}`);
  assert.ok(maxAbs(laid) < 80);
  assert.ok(
    angleSpread(laid) < 1.25,
    `angular unevenness ${angleSpread(laid)}`,
  );
  const focus = laid[0];
  assert.ok(focus);
  assert.ok(Math.hypot(focus.x, focus.y) < 1e-6);
  const band = radiusBand(laid);
  assert.ok(
    band.high - band.low < band.low * 0.2,
    `radii ${band.low}..${band.high}`,
  );
});

test("a semicircle of leaves settles into one round cloud", async () => {
  const { points, edges } = fan(48);
  const laid = await settle(points, edges);
  const gap = maxAngularGap(laid);
  assert.ok(gap < Math.PI / 3, `largest empty angle ${gap}`);
  assert.ok(minGap(laid) > 12, `closest nodes are ${minGap(laid)}`);
  const center = centroid(laid);
  const hub = laid.find((point) => point.id === "hub");
  const focus = laid.find((point) => point.id === "focus");
  assert.ok(hub && focus);
  const hubRadius = Math.hypot(hub.x - center.x, hub.y - center.y);
  const leafRadii = laid
    .filter((point) => point.id.startsWith("n"))
    .map((point) => Math.hypot(point.x - center.x, point.y - center.y));
  const meanLeaf =
    leafRadii.reduce((sum, radius) => sum + radius, 0) / leafRadii.length;
  assert.ok(hubRadius < meanLeaf * 0.7, `hub ${hubRadius} leaf ${meanLeaf}`);
  assert.ok(Math.hypot(focus.x, focus.y) < 1e-6);
  assert.deepEqual(await settle(points, edges), laid);
});

test("the tick budget grows with the neighbourhood and then stops", () => {
  assert.ok(tickBudget(8) < tickBudget(200));
  assert.equal(tickBudget(8), 90);
  assert.equal(tickBudget(5000), tickBudget(9000));
  assert.ok(tickBudget(5000) <= 340);
});

test("a large drawing gets fewer ticks, each of which costs more", () => {
  assert.ok(tickBudget(10_000) < tickBudget(1_000));
  assert.ok(tickBudget(10_000) >= 80);
});
