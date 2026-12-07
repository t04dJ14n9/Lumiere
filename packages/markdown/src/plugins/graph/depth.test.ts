import test from "node:test";
import assert from "node:assert/strict";
import { clampDepth } from "./depth";
import { readGraphSettings } from "./settings";

test("depth runs from 1 to 5 hops and starts at 1, as Obsidian's slider", () => {
  assert.equal(clampDepth(0), 1);
  assert.equal(clampDepth(4.7), 4);
  assert.equal(clampDepth(9), 5);
  assert.equal(clampDepth(Number.NaN), 1);
  assert.equal(clampDepth("3"), 1);
  assert.equal(
    readGraphSettings({ get: (_key, fallback) => fallback }).depth,
    1,
  );
  assert.equal(readGraphSettings({ get: () => 5 }).depth, 5);
});
