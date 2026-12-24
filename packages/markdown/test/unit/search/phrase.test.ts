import test from "node:test";
import assert from "node:assert/strict";
import { compileSearch } from "../../support/compile-search";
import { parseSearch } from "../../../src/markdown/search/query";
import { searchVerdict } from "../../../src/workers/search-worker";

const matches = (query: string, text: string, path = "Note.md") =>
  compileSearch(query)({ path, text });

test("a quoted phrase starts and ends on a word boundary", () => {
  assert.ok(!matches('"cat"', "The category page"));
  assert.ok(!matches('"ategor"', "The category page"));
  assert.ok(!matches('"cat"', "bobcat and cat9"));
  assert.ok(matches('"cat"', "category, then a cat."));
  assert.ok(matches('"the cat"', "See the cat_"));
  assert.ok(matches("cat", "The category page"), "a plain word does not");
});

test("Chinese, Japanese and Korean text has no boundaries to keep", () => {
  assert.ok(matches('"天气"', "今天天气很好"));
  assert.ok(matches('"コー"', "コーヒー"));
  assert.ok(matches('"cat"', "这是cat吗"));
  assert.ok(matches('"(cat)"', "a(cat)s"), "punctuation ends need none");
});

test("boundaries hold in lines, blocks, sections and tasks, not in names", () => {
  for (const scope of ["content", "line", "block", "section", "match-case"]) {
    assert.ok(!matches(`${scope}:"cat"`, "category\r\n"), scope);
    assert.ok(matches(`${scope}:"cat"`, "a cat\r\n"), scope);
  }
  assert.ok(!matches('task:"cat"', "> - [ ] category"));
  assert.ok(matches('file:"cat"', "", "category.md"));
  assert.ok(matches('path:"cat"', "", "category/Note.md"));
  assert.ok(matches('"cat"', "", "category.md"));
});

test("match rows mark the whole word a quoted phrase found", () => {
  const text = "category\nbobcat, cat";
  assert.deepEqual(
    searchVerdict(parseSearch('"cat"'), { path: "Note.md", text }).details
      ?.rows,
    [{ text: "bobcat, cat", offset: 17, marks: [{ from: 8, to: 11 }] }],
  );
});
