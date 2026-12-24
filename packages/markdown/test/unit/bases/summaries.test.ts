import test from "node:test";
import assert from "node:assert/strict";
import type { BaseNoteEntry } from "../../../src/markdown/bases";
import { DUNE_ENTRY, view } from "./vault";

/** One row per value of property `v`; `undefined` is a note without it. */
function rows(values: unknown[]): BaseNoteEntry[] {
  return values.map((v, index) => ({
    ...DUNE_ENTRY,
    path: `n${index}.md`,
    basename: `n${index}`,
    frontmatter: v === undefined ? {} : { v },
  }));
}

/** The footer of column `v` under summary `name`. */
function summary(
  name: string,
  values: unknown[],
  summaries: Record<string, string> = {},
): string {
  return view(
    { summaries },
    { order: ["v"], summaries: { v: name } },
    rows(values),
  ).summaries["note.v"]!;
}

const COLUMN = [10, undefined, 5, 2.25, undefined];

test("summaries of the sample column", () => {
  const expected: [string, string][] = [
    ["Average", "3.45"],
    ["Sum", "17.25"],
    ["Min", "2.25"],
    ["Max", "10"],
    ["Range", "7.75"],
    ["Median", "5"],
    ["Stddev", "3.21"],
    ["Empty", "2"],
    ["Filled", "3"],
    ["Unique", "4"],
  ];
  assert.deepEqual(
    expected.map(([name]) => [name, summary(name, COLUMN)]),
    expected,
  );
});

test("which numbers, dates and checkboxes each summary counts", () => {
  assert.equal(summary("Average", [10, undefined]), "5");
  assert.equal(summary("Average", [5, "7", true]), "1.67");
  assert.equal(summary("Range", [0.1, 0.3]), "0.19999999999999998");
  assert.equal(summary("Median", [1, 2, 3, 10]), "2.5");
  assert.equal(summary("Stddev", [2, 4, 4, 4, 5, 5, 7, 9]), "2");
  const dates = ["2024-01-15", undefined, "[[2025-03-01]]", "x"];
  assert.equal(summary("Earliest", dates), "2024-01-15T00:00:00");
  assert.equal(summary("Latest", dates), "2025-03-01T00:00:00");
  assert.equal(summary("Range", dates), "a year");
  assert.equal(summary("Range", ["2024-01-15"]), "a few seconds");
  const boxes = [true, 1, "1", [true], "true", false, 0, "", "0", [false], []];
  assert.equal(summary("Checked", boxes), "4");
  assert.equal(summary("Unchecked", [...boxes, undefined, "false"]), "5");
  assert.equal(summary("Unique", [true, false, undefined, true]), "3");
  assert.equal(summary("Filled", ["", [], undefined]), "2");
});

test("a summary with no result shows Empty", () => {
  assert.equal(summary("Empty", [undefined, undefined]), "Empty");
  assert.equal(summary("Sum", ["a", 1]), "Empty");
  assert.equal(summary("Checked", [1, 1]), "Empty");
  assert.equal(summary("Nope", [1]), "Empty");
  assert.equal(summary("Filled", ["a", 1]), "2");
});

test("a custom summary is a formula over values, which replaces a built-in", () => {
  const custom = {
    Rounded: "values.mean().round(3)",
    Count: "values.length",
    All: "values",
    Sum: '"mine"',
    Bad: "values.nope()",
    Broken: "values.",
    Row: "price",
  };
  const run = (name: string) => summary(name, [1, undefined, 2], custom);
  assert.equal(run("Rounded"), "1");
  assert.equal(run("Count"), "3");
  assert.equal(run("All"), "1, null, 2");
  assert.equal(run("Sum"), "mine");
  assert.equal(run("Bad"), 'Error: Cannot find function "nope" on type List');
  assert.equal(run("Broken"), "Empty");
  assert.equal(run("Row"), "Empty");
});

test("a formula's failure is a value: filled, and no number", () => {
  const run = (name: string) =>
    view(
      { formulas: { f: "v.nope()" } },
      { order: ["formula.f"], summaries: { "formula.f": name } },
      rows([1, 2]),
    ).summaries["formula.f"];
  assert.equal(run("Filled"), "2");
  assert.equal(run("Sum"), "Empty");
});

test("each group has its own summary row, the footer covers all rows", () => {
  const entries = rows([1, 2, 3]).map((entry, index) => ({
    ...entry,
    frontmatter: { v: index + 1, g: index === 0 ? "a" : "b" },
  }));
  const shown = view(
    {},
    {
      order: ["v"],
      groupBy: { property: "g", direction: "DESC" },
      summaries: { v: "Sum" },
    },
    entries,
  );
  assert.deepEqual(
    shown.groups.map((group) => group.summaries),
    [{ "note.v": "5" }, { "note.v": "1" }],
  );
  assert.deepEqual(shown.summaries, { "note.v": "6" });
  // The footer covers the rows shown, after the limit.
  const limited = view(
    {},
    { order: ["v"], limit: 2, summaries: { v: "Sum" } },
    entries,
  );
  assert.deepEqual(limited.summaries, { "note.v": "3" });
});
