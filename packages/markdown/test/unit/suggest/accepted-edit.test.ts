import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { linkTrigger } from "../../../src/markdown/link-trigger";
import { acceptedEdit } from "../../../src/plugins/suggest/completion";

/** Accepts `insert` at the "|" of `marked`; "|" is the caret after. */
function accept(
  marked: string,
  insert: string,
  options: { tab?: boolean; replaceLink?: boolean } = {},
): string {
  const caret = marked.indexOf("¦");
  const doc = marked.replace("¦", "");
  const state = EditorState.create({ doc });
  const trigger = linkTrigger(doc.slice(0, caret))!;
  const next = state.update(
    acceptedEdit(state, {
      range: { from: trigger.from, to: caret },
      item: {
        insert,
        ...(options.replaceLink && { replaceLink: true }),
        // The row for a display text that matches no alias.
        ...(!insert && { keepTyped: true }),
      },
      trigger,
      tab: options.tab === true,
    }),
  ).state;
  const head = next.selection.main.head;
  const text = next.doc.toString();
  return `${text.slice(0, head)}¦${text.slice(head)}`;
}

test("Tab takes a Markdown link over the whole wiki token, as Enter does", () => {
  for (const tab of [true, false]) {
    assert.equal(
      accept("see [[No¦]] tail", "[Note](Note.md)", {
        tab,
        replaceLink: true,
      }),
      "see [Note](Note.md)¦ tail",
    );
  }
});

test("picking a link inside an existing wikilink replaces the rest of its target", () => {
  const cases: [marked: string, insert: string, expected: string][] = [
    ["[[Al¦pha]] tail", "Alps", "[[Alps]]¦ tail"],
    ["[[Al¦pha|my alias]]", "Alps", "[[Alps|my alias]]¦"],
    ["[[Al¦pha|my alias]]", "Alps|Goal", "[[Alps|my alias]]¦"],
    ["| [[Al¦pha\\|别名]] |", "Alps", "| [[Alps\\|别名]]¦ |"],
    ["[[Al¦pha#Old]]", "Alps", "[[Alps]]¦"],
    ["[[Al¦|x]]", "Alps", "[[Alps|x]]¦"],
    ["> - ![[Al¦pha]]", "Alps", "> - ![[Alps]]¦"],
    ["[[Note#Int¦ro]]", "Introduction", "[[Note#Introduction]]¦"],
    ["[[Al¦ and [[Bob]]", "Alps", "[[Alps]]¦ and [[Bob]]"],
    ["[[Al¦ and a[0]]", "Alps", "[[Alps]]¦ and a[0]]"],
    ["[[Al¦ tail", "Alps", "[[Alps]]¦ tail"],
  ];
  for (const [marked, insert, expected] of cases) {
    assert.equal(accept(marked, insert), expected, marked);
  }
});

test("Tab replaces the old target too and leaves the caret inside the link", () => {
  assert.equal(accept("[[Al¦pha]]", "Alps", { tab: true }), "[[Alps¦]]");
  assert.equal(accept("[[Al¦pha|x]]", "Alps", { tab: true }), "[[Alps¦|x]]");
});

test("a Markdown link picked inside a wikilink replaces it; its alias fills only empty text", () => {
  const options = { replaceLink: true };
  assert.equal(
    accept("[[Al¦pha]] tail", "[Alps](Alps.md)", options),
    "[Alps](Alps.md)¦ tail",
  );
  assert.equal(
    accept("[[Al¦pha|my alias]]", "[Alps](Alps.md)", options),
    "[Alps](Alps.md)¦",
  );
  // A block's link has no text of its own.
  assert.equal(
    accept("[[Al¦pha|my [1] alias]]", "[](Alps.md#^a1)", options),
    "[my \\[1\\] alias](Alps.md#^a1)¦",
  );
  assert.equal(
    accept("[[Al¦pha]]", "[](Alps.md#^a1)", options),
    "[¦](Alps.md#^a1)",
  );
});

test("finishing an alias from inside it keeps the rest of the alias", () => {
  assert.equal(accept("[[Other|al¦ias]] tail", ""), "[[Other|alias]]¦ tail");
  assert.equal(
    accept("[[Other|al¦ias]]", "", { tab: true }),
    "[[Other|al¦ias]]",
  );
});
