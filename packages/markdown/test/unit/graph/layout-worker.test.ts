import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_STEPS,
  stepLayout,
  type LayoutEdge,
  type LayoutPoint,
} from "../../../src/webview/graph/layout-worker";

function settle(
  points: readonly LayoutPoint[],
  edges: readonly LayoutEdge[],
): LayoutPoint[] {
  const copy = points.map((point) => ({ ...point }));
  for (let step = 1; step <= MAX_STEPS; step += 1) {
    stepLayout(copy, edges, 1 - step / MAX_STEPS);
  }
  return copy;
}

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

test("a clumped star spreads and stays bounded within the step budget", () => {
  const { points, edges } = star(8, true);
  const laid = settle(points, edges);
  const gap = minGap(laid);
  const bound = maxAbs(laid);
  const focus = laid[0];
  assert.ok(focus);
  assert.ok(gap > 0.9, `closest nodes are ${gap}`);
  assert.ok(bound < 20, `furthest coordinate is ${bound}`);
  assert.ok(
    Math.hypot(focus.x, focus.y) < 0.3,
    `focus drifted to ${focus.x},${focus.y}`,
  );
  const spread = angleSpread(laid);
  assert.ok(spread < 1.5, `angular unevenness ${spread}`);
  const band = radiusBand(laid);
  assert.ok(band.low > 1, `leaves collapsed to ${band.low}`);
  assert.ok(band.high - band.low < 0.35, `radii ${band.low}..${band.high}`);
});

test("forces keep an even ring spread instead of collapsing it", () => {
  const { points, edges } = star(6, false);
  const laid = settle(points, edges);
  const gap = minGap(laid);
  assert.ok(gap > 0.9, `closest nodes are ${gap}`);
  assert.ok(maxAbs(laid) < 20);
  assert.ok(
    angleSpread(laid) < 1.25,
    `angular unevenness ${angleSpread(laid)}`,
  );
  const focus = laid[0];
  assert.ok(focus);
  assert.ok(Math.hypot(focus.x, focus.y) < 0.2);
  const band = radiusBand(laid);
  assert.ok(band.high - band.low < 0.2, `radii ${band.low}..${band.high}`);
});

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
