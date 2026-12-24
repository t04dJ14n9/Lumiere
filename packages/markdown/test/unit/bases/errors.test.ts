import test from "node:test";
import assert from "node:assert/strict";
import { parseBaseYaml } from "../../../src/markdown/bases";
import { show, view } from "./vault";

test("syntax messages say where", () => {
  const at = (position: number) =>
    `Syntax: Unable to parse formula. (position ${position})`;
  const rows: [string, string][] = [
    ["1 +", at(0)],
    ["(1", at(0)],
    ['"abc', at(0)],
    ["[1,]", at(0)],
    ["a b", at(1)],
    ["a = 1", at(1)],
    ["1e3", at(1)],
    // Where the first whole expression ends, in characters.
    ["price price", at(5)],
    ["file.name  file", at(9)],
    ["(1)) ", at(3)],
    ["+1", at(0)],
    ['"a"()', "Syntax: Invalid function name"],
    [
      '"\\q"',
      "Syntax: Bad escaped character in JSON at position 2 (line 1 column 3)",
    ],
    ["/a/x", "Syntax: Invalid flags supplied to RegExp constructor 'x'"],
  ];
  assert.deepEqual(
    rows.map(([source]) => [source, show(source)]),
    rows,
  );
});

test("where an error shows", () => {
  const shown = view(
    {
      formulas: {
        unknown: "nope()",
        again: "formula.unknown",
        syntax: "1 +",
        reads: "formula.syntax",
        missing: "nothing",
      },
      filters: { not: ["2 +"] },
    },
    {
      order: [
        "formula.unknown",
        "formula.again",
        "formula.syntax",
        "formula.reads",
        "formula.missing",
      ],
    },
  );
  const error = { kind: "error", message: 'Cannot find function "nope"' };
  const empty = { kind: "null" };
  assert.deepEqual(Object.values(shown.rows[0]!.cells), [
    error,
    error,
    empty,
    empty,
    empty,
  ]);
  assert.deepEqual(shown.problems, [
    'Invalid formula "syntax": Unable to parse formula. (position 0)',
    'Invalid filter "2 +": Unable to parse formula. (position 0)',
  ]);
});

test("a filter that fails leaves the file out and says why once", () => {
  const shown = view({ filters: "nope()" });
  assert.equal(shown.rows.length, 0);
  assert.deepEqual(shown.problems, [
    'Failed to evaluate a filter: Cannot find function "nope"',
  ]);
});

test("a base that cannot be read says what is wrong", () => {
  const rows: [string, string][] = [
    [
      "filters:\n  and: []\n  or: []",
      '"filters" may only have one of an "and", "or", or "not" keys.',
    ],
    ["filters:\n  and: true", '"and" filter must be an array'],
    ["filters: 3", '"filters" must be a string or an object'],
    ["views: {}", "Views must be an array"],
    ["formulas: 3", '"formulas" must be an object'],
    [
      "formulas:\n  a: 3",
      "Formula values must be strings. Value for property a is not.",
    ],
    ["views:\n  - type: table", 'Missing or invalid "name" in view 1'],
    ["views:\n  - name: A", '"type" is required in view "A"'],
    ["- a", "Query is an invalid format. It should be a YAML object."],
    [
      "views:\n  - type: table\n    name: A\n    filters: 3",
      'Unable to parse filters in view "A": "filters" must be a string or an object',
    ],
    [
      "views:\n  - x",
      '"view" items must be a YAML object, however item 1 is not',
    ],
    ["properties:\n  a: b", "Invalid properties configuration."],
  ];
  for (const [source, message] of rows) {
    assert.throws(() => parseBaseYaml(source), { message }, source);
  }
  assert.equal(parseBaseYaml("").views[0]!.name, "View");
});
