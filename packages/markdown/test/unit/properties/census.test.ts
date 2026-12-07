import test from "node:test";
import assert from "node:assert/strict";
import {
  PropertyCensus,
  type PropertyRow,
} from "../../../src/markdown/properties/census";

const summary = (rows: PropertyRow[]) =>
  rows.map(
    (row) => `${row.name} ${row.count} ${row.kind}${row.isInferred ? "?" : ""}`,
  );

test("each note counts once per property, whatever its letter case, under the spelling most notes use", () => {
  const census = new PropertyCensus();
  census.set("a.md", { Status: "x", status: "y" });
  census.set("b.md", { status: "z" });
  census.set("c.md", { status: "w", Status: "v" });
  assert.deepEqual(summary(census.rows({}, "frequency")), ["status 3 text?"]);
});

test("a changed or forgotten note moves only its own counts", () => {
  const census = new PropertyCensus();
  census.set("a.md", { due: "2026-01-01", done: true });
  census.set("b.md", { due: "2026-02-01" });
  census.set("a.md", { done: false });
  assert.deepEqual(summary(census.rows({}, "name")), [
    "done 1 checkbox?",
    "due 1 date?",
  ]);
  census.forget("b.md");
  census.set("c.md", undefined);
  assert.deepEqual(summary(census.rows({}, "name")), ["done 1 checkbox?"]);
});

test("a chosen type wins, built-ins keep theirs, empty values suggest none, and disagreeing values are mixed", () => {
  const census = new PropertyCensus();
  census.set("a.md", { rating: 3, tags: ["x"], when: null, mixed: 1 });
  census.set("b.md", { rating: "", when: "2026-01-01", mixed: "a" });
  assert.deepEqual(summary(census.rows({ rating: "text" }, "name")), [
    "mixed 2 mixed?",
    "rating 2 text",
    "tags 1 tags",
    "when 2 date?",
  ]);
});

test("the four orders: most notes first and fewest first, ties by name, and by name both ways", () => {
  const census = new PropertyCensus();
  census.set("a.md", { b: 1, a: 1, c: 1 });
  census.set("b.md", { c: 1 });
  const names = (sort: Parameters<PropertyCensus["rows"]>[1]) =>
    census.rows({}, sort).map((row) => row.name);
  assert.deepEqual(names("frequency"), ["c", "a", "b"]);
  assert.deepEqual(names("frequencyReverse"), ["a", "b", "c"]);
  assert.deepEqual(names("name"), ["a", "b", "c"]);
  assert.deepEqual(names("nameReverse"), ["c", "b", "a"]);
});
