import assert from "node:assert/strict";
import test from "node:test";
import type { Selections } from "./api";
import { currentLine, lineStartOffset, parseLineInput } from "./go-to-line";

test("parseLineInput clamps digits to the document and rejects junk", () => {
  assert.equal(parseLineInput("7", 12), 7);
  assert.equal(parseLineInput(" 7 ", 12), 7);
  assert.equal(parseLineInput("0", 12), 1);
  assert.equal(parseLineInput("99", 12), 12);
  for (const text of ["", " ", "1.5", "a", "-1", "1e2"]) {
    assert.equal(parseLineInput(text, 12), undefined, text);
  }
  assert.equal(parseLineInput("1", 0), undefined);
});

test("lineStartOffset points at the start of a 1-based line", () => {
  const source = "one\ntwo\nthree";
  assert.equal(lineStartOffset(source, 1), 0);
  assert.equal(lineStartOffset(source, 2), 4);
  assert.equal(lineStartOffset(source, 3), 8);
  assert.equal(lineStartOffset(source, 99), 8);
  assert.equal(lineStartOffset(source, 0), 0);
  assert.equal(lineStartOffset("", 1), 0);
});

test("lineStartOffset respects CRLF source offsets", () => {
  const source = "one\r\ntwo\r\nthree";
  assert.equal(lineStartOffset(source, 1), 0);
  assert.equal(lineStartOffset(source, 2), 5);
  assert.equal(lineStartOffset(source, 3), 10);
});

function selectionsReturning(
  result: { startLine: number } | undefined | Error,
): { selections: Selections; calls: unknown[] } {
  const calls: unknown[] = [];
  const selections = {
    capture: async (_id: string, _token: unknown, options: unknown) => {
      calls.push(options);
      if (result instanceof Error) {
        throw result;
      }
      return result;
    },
  } as unknown as Selections;
  return { selections, calls };
}

test("the offered line is read from the editor's own selection, not a diagram's", async () => {
  const { selections, calls } = selectionsReturning({ startLine: 9 });
  assert.equal(await currentLine(selections, "panel"), 9);
  assert.deepEqual(calls, [{ project: false }]);
});

test("the offered line is 1 with no selection or when the webview cannot say", async () => {
  assert.equal(
    await currentLine(selectionsReturning(undefined).selections, "panel"),
    1,
  );
  assert.equal(
    await currentLine(
      selectionsReturning(new Error("not ready")).selections,
      "panel",
    ),
    1,
  );
});
