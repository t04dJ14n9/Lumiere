import test from "node:test";
import assert from "node:assert/strict";
import { tagTree } from "../../../src/markdown/tags/tree";

const notes = [
  { id: "a", tags: ["Project/One", "project/Two", "Project"] },
  { id: "b", tags: ["PROJECT/one"] },
  { id: "c", tags: ["Other"] },
];
// Counted as Obsidian's Tags pane counts (measured): every use, a parent
// counting each use of its descendants, under the most used spelling.
test("tag hierarchy merges case variants and counts every use in parent totals", () => {
  const roots = tagTree(notes, true, false);
  assert.deepEqual(
    roots.map((node) => [node.tag, node.count]),
    [
      ["Other", 1],
      ["Project", 4],
    ],
  );
  assert.deepEqual(
    roots[1]!.children.map((node) => [node.key, node.count]),
    [
      ["project/one", 2],
      ["project/two", 1],
    ],
  );
});
test("flat tags retain full paths while frequency sorting orders each level", () => {
  const flat = tagTree(notes, false, true);
  assert.deepEqual(
    flat.map((node) => [node.label, node.count]),
    [
      ["Project", 4],
      ["Project/One", 2],
      ["Other", 1],
      ["project/Two", 1],
    ],
  );
  assert.ok(flat.every((node) => node.children.length === 0));
  assert.equal(tagTree(notes, true, true)[0]!.key, "project");
});
test("the four orders of Obsidian's Tags pane, each level on its own", () => {
  const uses = [
    { id: "a", tags: ["alpha", "alpha", "alpha", "beta", "beta", "Delta"] },
    { id: "b", tags: ["Delta", "gamma", "beta/x", "beta/y", "beta/y"] },
  ];
  const labels = (frequency: boolean, reverse: boolean, nested = false) =>
    tagTree(uses, nested, frequency, reverse).map((node) => node.label);
  assert.deepEqual(labels(true, false), [
    "beta",
    "alpha",
    "beta/y",
    "Delta",
    "beta/x",
    "gamma",
  ]);
  assert.deepEqual(labels(true, true), [
    "beta/x",
    "gamma",
    "beta/y",
    "Delta",
    "alpha",
    "beta",
  ]);
  assert.deepEqual(labels(false, false), [
    "alpha",
    "beta",
    "beta/x",
    "beta/y",
    "Delta",
    "gamma",
  ]);
  assert.deepEqual(labels(false, true), [
    "gamma",
    "Delta",
    "beta/y",
    "beta/x",
    "beta",
    "alpha",
  ]);
  const nested = tagTree(uses, true, true, true);
  assert.deepEqual(
    nested
      .find((node) => node.key === "beta")!
      .children.map((node) => node.label),
    ["x", "y"],
    "the children of a tag are in the order too",
  );
});
test("the flat list has a parent path written only inside a nested tag", () => {
  const flat = tagTree([{ id: "a", tags: ["nested/tag"] }], false, false);
  assert.deepEqual(
    flat.map((node) => [node.label, node.count]),
    [
      ["nested", 1],
      ["nested/tag", 1],
    ],
  );
});
test("case variants show under the most used spelling", () => {
  const roots = tagTree(
    [{ id: "a", tags: ["Project/one", "project/two", "project"] }],
    true,
    false,
  );
  assert.equal(roots[0]!.tag, "project");
});
