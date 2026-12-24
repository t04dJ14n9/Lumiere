import assert from "node:assert/strict";
import test from "node:test";
import { propertyChanges } from "../../../src/markdown/properties/edits";

function cleared(source: string): string {
  const changes = propertyChanges(source, {
    type: "set",
    key: "due",
    value: null,
  })!;
  return changes.reduceRight(
    (text, { from, to, insert }) =>
      text.slice(0, from) + insert + text.slice(to),
    source,
  );
}

test("a cleared property is written with no value", () => {
  for (const [before, after] of [
    ["---\ndue: 2024-05-02\n---\n", "---\ndue:\n---\n"],
    [
      "---\r\ndue: 2024-05-02\r\nb: 1\r\n---\r\n",
      "---\r\ndue:\r\nb: 1\r\n---\r\n",
    ],
    ['---\ndue: "2024-05-02"  # soon\n---\n', "---\ndue:  # soon\n---\n"],
    // Inside a flow mapping an empty value is spelled out.
    ["---\n{due: 1, b: 2}\n---\n", "---\n{due: null, b: 2}\n---\n"],
  ]) {
    assert.equal(cleared(before!), after);
  }
});
