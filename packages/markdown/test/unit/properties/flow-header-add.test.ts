import test from "node:test";
import assert from "node:assert/strict";
import {
  frontmatter,
  propertyChanges,
  type PropertyEdit,
} from "../../../src/markdown/properties";

function edit(source: string, operation: PropertyEdit): string {
  const changes = propertyChanges(source, operation);
  assert.ok(changes, `Rejected ${operation.type} on ${JSON.stringify(source)}`);
  for (const change of [...changes].sort((a, b) => b.from - a.from)) {
    source =
      source.slice(0, change.from) + change.insert + source.slice(change.to);
  }
  return source;
}

const note = (header: string) => `---\n${header}\n---\nbody\n`;
const add = (header: string, key = "new") =>
  edit(note(header), { type: "add", key });

test("a property added to a JSON header has an explicit empty value", () => {
  assert.equal(
    add('{ "tags": [ "a" ], "publish": false }'),
    note('{ "tags": [ "a" ], "publish": false, "new": null }'),
  );
  assert.equal(
    add('{\n  "tags": [ "a" ],\n  "publish": false\n}'),
    note('{\n  "tags": [ "a" ],\n  "publish": false,\n  "new": null\n}'),
  );
  assert.equal(add('{\n  "a": 1,\n}'), note('{\n  "a": 1,\n  "new": null\n}'));
  assert.equal(
    add('{\n  "a": 1, # 一\n  "b": 2 # 二\n}'),
    note('{\n  "a": 1, # 一\n  "b": 2, # 二\n  "new": null\n}'),
  );
  assert.equal(
    edit('---\r\n{\r\n  "a": 1\r\n}\r\n---\r\n', { type: "add", key: "键" }),
    '---\r\n{\r\n  "a": 1,\r\n  "键": null\r\n}\r\n---\r\n',
  );
});

test("a property added to a flow header keeps the header's own style", () => {
  assert.equal(add("{title: x}"), note("{title: x, new: null}"));
  assert.equal(add("{}"), note("{new: null}"));
  assert.equal(add("{a: 1}", "b, c"), note('{a: 1, "b, c": null}'));
});

test("the new property of a flow header can be given a value", () => {
  for (const value of ["val", "a, b: c", 5, true, ["x", "y, z"]]) {
    for (const header of ['{ "a": 1 }', "{a: 1}"]) {
      const next = edit(add(header), { type: "set", key: "new", value });
      assert.deepEqual(frontmatter(next)?.values, { a: 1, new: value });
    }
  }
  assert.equal(
    edit(add('{ "a": 1 }'), { type: "set", key: "new", value: "v" }),
    note('{ "a": 1, "new": "v" }'),
  );
});

test("a list in a JSON header stays a flow list when it is edited", () => {
  assert.equal(
    edit(note('{ "tags": [ "a" ], "n": 1 }'), {
      type: "set",
      key: "tags",
      value: ["a", "b"],
    }),
    note('{ "tags": ["a", "b"], "n": 1 }'),
  );
});

test("a comment line above a flow header leaves it a flow header", () => {
  for (const [header, next] of [
    ["{tags: [a]}", "{tags: [a, b]}"],
    ['{"tags": ["a"]}', '{"tags": ["a", "b"]}'],
  ]) {
    assert.equal(
      edit(note(`# top\n\n# more\n${header}`), {
        type: "set",
        key: "tags",
        value: ["a", "b"],
      }),
      note(`# top\n\n# more\n${next}`),
    );
  }
});
