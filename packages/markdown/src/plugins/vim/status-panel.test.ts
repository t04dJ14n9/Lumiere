import test from "node:test";
import assert from "node:assert/strict";
import { hasPrompt } from "./status-panel";

test("a prompt or message is a <div>; the mode line is <span>s", () => {
  const panel = (...tags: string[]) => ({
    children: tags.map((tagName) => ({ tagName })) as unknown as HTMLCollection,
  });
  assert.equal(hasPrompt(panel()), false);
  assert.equal(hasPrompt(panel("SPAN", "SPAN", "SPAN")), false);
  assert.equal(hasPrompt(panel("DIV", "SPAN")), true);
});
