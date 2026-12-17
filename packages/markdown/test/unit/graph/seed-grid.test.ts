import assert from "node:assert/strict";
import test from "node:test";
import { SeedGrid } from "../../../src/webview/graph/seed-grid";

test("the grid finds a crowding point across a cell border", () => {
  const grid = new SeedGrid(1);
  grid.set("a", { x: 0.95, y: 0.95 });
  assert.equal(grid.crowded({ x: 1.05, y: 1.05 }, 0.5), true);
  assert.equal(grid.crowded({ x: 2.5, y: 2.5 }, 0.5), false);
});

test("moving a point leaves no copy at its old place", () => {
  const grid = new SeedGrid(1);
  grid.set("a", { x: 0, y: 0 });
  grid.set("a", { x: 5, y: 5 });
  assert.equal(grid.crowded({ x: 0, y: 0 }, 0.5), false);
  assert.equal(grid.crowded({ x: 5.1, y: 5 }, 0.5), true);
  assert.equal(grid.size, 1);
});
