import assert from "node:assert/strict";
import { test } from "node:test";
import { readExpectedPaste } from "../vscode/paste-readback";

const locator = "@docs/outline.pdf#page=3\n";
const quote = `${locator}\n> Synthetic page 3\n`;

test("a previous page locator and a partial quote are not the saved paste", async () => {
  const saves = [locator, `${locator}\n> Synthetic`, quote];
  let saved = "";
  const pasted = await readExpectedPaste(
    async () => {
      saved = saves.shift()!;
    },
    () => saved,
    quote,
  );
  assert.equal(pasted, quote);
});

test("the paste returned for evidence is the same read that matched", async () => {
  const reads = [quote, ""];
  const pasted = await readExpectedPaste(
    async () => {},
    () => reads.shift()!,
    quote,
  );
  assert.equal(pasted, quote);
  assert.deepEqual(reads, [""]);
});
