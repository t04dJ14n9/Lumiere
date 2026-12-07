import test from "node:test";
import assert from "node:assert/strict";
import {
  propertyEditedText,
  textReplacement,
} from "../../../src/markdown/properties/edited-text";

const NOTE = "---\nb: 1\na: 2\n---\nbody\n";

test("an edit applies to the text whose frontmatter it was made for, and to no other", () => {
  assert.equal(
    propertyEditedText({
      source: NOTE,
      expected: "---\nb: 1\na: 2\n---\n",
      operation: { type: "set", key: "a", value: 3 },
      displayed: ["b", "a"],
    }),
    "---\nb: 1\na: 3\n---\nbody\n",
  );
  assert.equal(
    propertyEditedText({
      source: NOTE,
      expected: "---\nb: 1\n---\n",
      operation: { type: "set", key: "a", value: 3 },
      displayed: [],
    }),
    undefined,
  );
});

test("a sorted display is written with the edit, as the inline sheet writes it", () => {
  assert.equal(
    propertyEditedText({
      source: NOTE,
      expected: "---\nb: 1\na: 2\n---\n",
      operation: { type: "set", key: "a", value: 3 },
      displayed: ["a", "b"],
    }),
    "---\na: 3\nb: 1\n---\nbody\n",
  );
});

test("the replacement spans only what changed", () => {
  assert.deepEqual(
    textReplacement("---\na: 1\n---\nbody", "---\na: 22\n---\nbody"),
    {
      from: 7,
      to: 8,
      insert: "22",
    },
  );
  assert.equal(textReplacement("same", "same"), undefined);
});
