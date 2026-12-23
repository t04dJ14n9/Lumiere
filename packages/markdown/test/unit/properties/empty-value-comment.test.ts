import test from "node:test";
import assert from "node:assert/strict";
import {
  propertyChanges,
  type PropertyValue,
} from "../../../src/markdown/properties";

function set(source: string, value: PropertyValue): string {
  const changes = propertyChanges(source, { type: "set", key: "k", value });
  assert.ok(changes, `Rejected set on ${JSON.stringify(source)}`);
  for (const change of [...changes].sort((a, b) => b.from - a.from)) {
    source =
      source.slice(0, change.from) + change.insert + source.slice(change.to);
  }
  return source;
}

test("an empty property takes a value before its comment", () => {
  for (const eol of ["\n", "\r\n"]) {
    const note = (...lines: string[]) =>
      ["---", ...lines, "x: 1", "---", ""].join(eol);
    const empty = note("k: # 一行");
    assert.equal(set(empty, "hello"), note("k: hello # 一行"));
    assert.equal(set(empty, 5), note("k: 5 # 一行"));
    assert.equal(set(empty, true), note("k: true # 一行"));
    assert.equal(set(empty, ["a", "b"]), note("k: # 一行", "  - a", "  - b"));
    assert.equal(set(empty, []), empty);
    for (const marked of ["k: !!str # c", "k: &n # c"]) {
      assert.equal(set(note(marked), "hello"), note("k: hello # c"));
    }
  }
});

test("replacing a block value leaves the comment line after it alone", () => {
  for (const eol of ["\n", "\r\n"]) {
    const note = (...lines: string[]) =>
      ["---", ...lines, "# c", "x: 1", "---", ""].join(eol);
    assert.equal(set(note("k: |", "  x"), "y"), note("k: y"));
  }
});
