import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { linkPaste } from "../../../src/plugins/formatting/paste-link";

// "‹" and "›" are the selection's start and end.
function links(marked: string): boolean {
  const state = EditorState.create({
    doc: marked.replace(/[‹›]/gu, ""),
    selection: EditorSelection.range(
      marked.indexOf("‹"),
      marked.indexOf("›") - 1,
    ),
    extensions: markdownLanguageSupport(),
  });
  return linkPaste(state, "https://new.example.com/b") !== undefined;
}

test("a URL pasted into code, frontmatter, math or a link's address stays a URL", () => {
  for (const marked of [
    "[docs](‹https://old.example.com/a›)",
    "[docs](https://‹old›.example.com/a)",
    "[docs](‹notes/a.md›)",
    "![alt](‹pic.png›)",
    "see ‹https://old.example.com›",
    "<‹https://old.example.com›>",
    "‹<https://old.example.com>›",
    "```sh\ncurl ‹HOST›\n```",
    "> ```\n> ‹HOST›\n> ```",
    "- item\n\n      curl ‹HOST›",
    "a `curl ‹HOST›` b",
    "a `‹curl HOST›` b",
    "a `‹curl› HOST` b",
    "---\nurl: ‹old›\n---\n",
    "$a ‹b› c$",
    "$$\n‹x›\n$$",
    "[[‹old›]]",
    "![[‹old.png›]]",
    // Only one end is inside.
    "x‹ `co›de`",
    "`co‹de` x›",
    "see ‹https://old›.example.com",
    '<a href="‹x›">y</a>',
    'a <a href="‹x›">y</a>',
    "<div>\n‹x›\n</div>",
  ]) {
    assert.equal(links(marked), false, marked);
  }
});

test("a URL pasted over text, or a whole span, still links it", () => {
  for (const marked of [
    "‹word›",
    "‹`curl`›",
    "see ‹`curl` here›",
    "‹$x$›",
    "‹[docs](a.md)›",
    "[‹docs›](a.md)",
    "‹see https://old.example.com now›",
    "‹[[Note]]›",
    "‹<b>bold</b>›",
    "```\ncode\n```\n‹after›",
  ]) {
    assert.equal(links(marked), true, marked);
  }
});
