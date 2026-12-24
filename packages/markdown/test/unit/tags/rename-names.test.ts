import test from "node:test";
import assert from "node:assert/strict";
import {
  movedTag,
  renamedTag,
  tagCollisions,
  tagNameProblem,
  typedTagName,
} from "../../../src/markdown/tags/rename";

test("a rename takes the tag and everything below it, by whole segments, ignoring case", () => {
  assert.equal(renamedTag("a", "a", "z"), "z");
  assert.equal(renamedTag("a/x/y", "a", "z"), "z/x/y");
  assert.equal(renamedTag("ab", "a", "z"), undefined);
  assert.equal(renamedTag("x/a", "a", "z"), undefined);
  // The typed spelling replaces the old one; segments below keep theirs.
  assert.equal(renamedTag("FOO/Sub", "foo", "Bar"), "Bar/Sub");
  assert.equal(renamedTag("A/b", "a/B", "c"), "c");
  assert.equal(renamedTag("中文/😀/x", "中文/😀", "新"), "新/x");
  assert.equal(renamedTag("a/", "a", "z"), "z/");
});

test("typed text is trimmed, loses one #, and replaces the last segment in the nested view", () => {
  assert.equal(typedTagName("a/b", "  c ", true), "a/c");
  assert.equal(typedTagName("a/b", "#c/d", true), "a/c/d");
  assert.equal(typedTagName("a/b", "c", false), "c");
  assert.equal(typedTagName("a", "##c", true), "#c");
  assert.equal(typedTagName("a/b", "#", true), "a/");
  assert.equal(typedTagName("a/b", "123", true), "a/123");
  assert.equal(typedTagName("a", "   ", true), undefined);
});

test("a new name must be a whole tag with no empty segment, and not below the old one", () => {
  const invalid = [
    "",
    "a b",
    "a\u3000b",
    "a\u00a0b",
    "a.b",
    "a,b",
    "a(b)",
    "a\\b",
    "a`b",
    "a'b",
    'a"b',
    "a–b",
    "a…",
    "a\u200db",
    "a⸀",
    "/a",
    "a/",
    "a//b",
    "123",
    "#a",
  ];
  for (const name of invalid) {
    assert.equal(tagNameProblem("old", name), "invalid", JSON.stringify(name));
  }
  const valid = [
    "y2024",
    "2024/05",
    "1/2",
    "_",
    "-",
    "１２３",
    "中文，标点",
    "🙂",
    "a/123",
  ];
  for (const name of valid) {
    assert.equal(tagNameProblem("old", name), undefined, name);
  }
  assert.equal(tagNameProblem("a", "a/b"), "inside");
  assert.equal(tagNameProblem("a", "A/b"), "inside");
  assert.equal(tagNameProblem("a", "A"), undefined);
  assert.equal(tagNameProblem("a", "ab"), undefined);
});

test("a rename collides with tags outside the renamed ones, parents included", () => {
  const tags = ["old", "old/x", "old/y", "New", "New/x", "other", "ab/c", "ab"];
  assert.deepEqual(tagCollisions(tags, "old", "new"), {
    self: "New",
    nested: [["old/x", "New/x"]],
  });
  assert.equal(tagCollisions(tags, "old", "fresh"), undefined);
  // A change of case only is not a merge.
  assert.equal(tagCollisions(tags, "old", "OLD"), undefined);
  // `a` exists only as the parent of `a/b`, and still counts.
  assert.deepEqual(tagCollisions(["a", "a/b"], "a/b", "a"), {
    self: "a",
    nested: [],
  });
});

test("a move keeps the last segment, and does nothing into itself or where it is", () => {
  assert.equal(movedTag("a/b", "c"), "c/b");
  assert.equal(movedTag("a/b", ""), "b");
  assert.equal(movedTag("b", "c/d"), "c/d/b");
  assert.equal(movedTag("a/b", "A"), undefined);
  assert.equal(movedTag("a/b", "a/B"), undefined);
  assert.equal(movedTag("a/b", "a/b/c"), undefined);
  assert.equal(movedTag("b", ""), undefined);
  assert.equal(movedTag("a", "ab"), "ab/a");
});
