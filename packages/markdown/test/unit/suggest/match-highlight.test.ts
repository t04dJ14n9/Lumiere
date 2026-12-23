import test from "node:test";
import assert from "node:assert/strict";
import { labelMatches } from "../../../src/plugins/suggest/rank";

test("a suggestion's label marks the characters the query matched", () => {
  assert.deepEqual(labelMatches("link", "li", "Linked note"), [0, 2]);
  assert.deepEqual(labelMatches("link", "ln", "Linked note"), [0, 1, 2, 3]);
  assert.deepEqual(labelMatches("tag", "#pro", "#Project"), [0, 4]);
  assert.deepEqual(labelMatches("heading", "计划", "年度计划"), [2, 4]);
  // A block matches its words in any order.
  assert.deepEqual(labelMatches("block", "two one", "one two"), [0, 3, 4, 7]);
  // A note found by its path or an empty query marks nothing.
  assert.deepEqual(labelMatches("link", "folder/", "Note"), []);
  assert.deepEqual(labelMatches("link", "", "Note"), []);
});
