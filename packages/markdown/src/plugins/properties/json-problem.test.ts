import test from "node:test";
import assert from "node:assert/strict";
import { jsonProblem } from "./json-problem";

test("valid JSON has no problem", () => {
  assert.equal(jsonProblem('{"a": [1, true, null, "x: y"]}'), undefined);
});

test("a problem is placed at the stray word, or where the parser stopped", () => {
  const word = jsonProblem('{\n  "a": bad\n}')!;
  assert.deepEqual([word.line, word.column], [2, 8]);
  const comma = jsonProblem('{\n  "a": 1\n  "b": 2\n}')!;
  assert.deepEqual([comma.line, comma.column], [3, 3]);
  const unfinished = jsonProblem('{"a": 1')!;
  assert.deepEqual([unfinished.line, unfinished.column], [1, 8]);
});

test("the detail leaves out the position and the source, which are shown apart", () => {
  for (const text of ['{\n  "a": bad\n}', '{"a": 1,}', "[1 2]", ""]) {
    const { detail } = jsonProblem(text)!;
    assert.doesNotMatch(detail, /at position|is not valid JSON/, detail);
    assert.ok(detail.length > 0);
  }
});
