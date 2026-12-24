import test from "node:test";
import assert from "node:assert/strict";
import {
  SearchComparison,
  type SearchContext,
} from "../../../src/markdown/search/compare";
import { documentKind } from "../../../src/markdown/search/evaluate";
import { shownValue } from "../../../src/markdown/search/property-values";
const context: SearchContext = {
  text: () => ({ from: 0, text: "" }),
  sensitive: false,
  allowed: true,
  collect: true,
  mode: "property",
};

test("property comparison reads null as a word, compares numbers and finds parts", () => {
  const compare = new SearchComparison();
  const matches = (query: string, value: unknown) =>
    compare.find({ kind: "text", value: query }, value, context) !== undefined;
  assert.equal(matches("null", null), true);
  assert.equal(matches("null", "null"), true);
  assert.equal(matches("", null), false);
  for (const query of ["<4", "<=3", ">2", ">=3", "=3", "=3e0"]) {
    assert.equal(matches(query, 3), true);
  }
  assert.equal(matches("=3", "3"), false);
  assert.equal(matches(">3", 3), false);
  assert.equal(matches("TRUE", true), true);
  assert.equal(matches("tru", true), true);
  assert.equal(matches("EMPTY", null), true);
  assert.equal(matches("EMPTY", ""), false);
  assert.equal(matches("<2025", "2024-05-01"), true);
  assert.equal(matches("<=2025", "2024"), false);
});

test("a list that holds itself is read once", () => {
  const recursive: unknown[] = [];
  recursive.push(recursive, ["match"]);
  assert.deepEqual(shownValue(recursive), {
    text: "match",
    items: [{ value: "match", at: 0 }],
  });
});

test("search comparison reads no map and keeps regex sensitivity caches separate", () => {
  const compare = new SearchComparison();
  const matches = (...args: Parameters<typeof compare.find>) =>
    compare.find(...args) !== undefined;
  assert.equal(
    matches({ kind: "text", value: "match" }, { value: "match" }, context),
    false,
  );
  const expression = { kind: "regex", value: "^abc$", flags: "" } as const;
  assert.equal(matches(expression, "ABC", context), true);
  assert.equal(
    matches(expression, "ABC", { ...context, sensitive: true }),
    false,
  );
  assert.equal(matches(expression, "ABC", context), true);
  assert.equal(
    matches({ kind: "text", value: "#parent" }, "parent/child", {
      ...context,
      mode: "tag",
    }),
    true,
  );
});

test("search file kinds use case-insensitive final extensions", () => {
  for (const path of ["Note.md", "Folder/Note.MARKDOWN"]) {
    assert.equal(documentKind(path), "markdown");
  }
  assert.equal(documentKind("Board.CANVAS"), "canvas");
  assert.equal(documentKind("Tasks.base"), "base");
  assert.equal(documentKind("Note.md.backup"), "file");
  assert.equal(documentKind("Folder.md/image.png"), "file");
});
