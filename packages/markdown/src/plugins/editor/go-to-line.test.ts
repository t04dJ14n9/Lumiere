import assert from "node:assert/strict";
import test from "node:test";
import type { Selections } from "./api";
import { SourceCoordinates } from "../../shared/document/coordinates";
import { contributionId } from "../../shared/setting-schema";
import {
  currentLine,
  lineStartOffset,
  parseLineInput,
  registerGoToLine,
} from "./go-to-line";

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
  const at = (source: string, line: number) =>
    lineStartOffset(new SourceCoordinates(source), line);
  const source = "one\ntwo\nthree";
  assert.equal(at(source, 1), 0);
  assert.equal(at(source, 2), 4);
  assert.equal(at(source, 3), 8);
  assert.equal(at(source, 99), 8);
  assert.equal(at(source, 0), 0);
  assert.equal(at("", 1), 0);
});

test("lineStartOffset respects CRLF source offsets", () => {
  const coordinates = new SourceCoordinates("one\r\ntwo\r\nthree");
  assert.equal(lineStartOffset(coordinates, 1), 0);
  assert.equal(lineStartOffset(coordinates, 2), 5);
  assert.equal(lineStartOffset(coordinates, 3), 10);
});

test("Go to Line opens the note at the start of the typed line, in a CRLF note too", async () => {
  const opened: { offset: number }[] = [];
  const commands = new Map<string, (line?: unknown) => Promise<void>>();
  const ctx = {
    effect: (run: () => unknown) => run(),
    hostCommands: {
      register: (id: string, run: (line?: unknown) => Promise<void>) => {
        commands.set(id, run);
        return { dispose: () => undefined };
      },
    },
    vaults: {
      open: async (_uri: unknown, options: { offset: number }) => {
        opened.push(options);
      },
    },
  };
  const panel = {
    id: "panel",
    document: {
      uri: "file:///vault/note.md",
      version: 1,
      getText: () => "one\r\ntwo\r\nthree",
    },
  };
  registerGoToLine(ctx as never, { active: () => panel } as never);
  await commands.get(contributionId("goToLine"))?.(3);
  assert.deepEqual(opened, [{ offset: 10 }]);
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
