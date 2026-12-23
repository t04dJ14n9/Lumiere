import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";
import { wrapSelection } from "../../../src/plugins/formatting/inline";

// "‹" and "›" are the selection's start and end.
function wrap(marked: string, marker: string, presses = 1): string {
  const anchor = marked.indexOf("‹");
  const head = marked.indexOf("›") - 1;
  let state = EditorState.create({
    doc: marked.replace(/[‹›]/gu, ""),
    selection: EditorSelection.range(anchor, head),
    extensions: markdownLanguageSupport(),
  });
  const view = {
    get state() {
      return state;
    },
    dispatch(spec: Parameters<EditorView["dispatch"]>[0]) {
      state = state.update(spec).state;
    },
  } as unknown as EditorView;
  for (let press = 0; press < presses; press++) {
    wrapSelection(marker)(view);
  }
  return state.doc.toString();
}

test("italics on bold text adds italics and keeps the bold", () => {
  assert.equal(wrap("a **‹word›** b", "*"), "a ***word*** b");
  assert.equal(wrap("a ‹**word**› b", "*"), "a ***word*** b");
  assert.equal(wrap("‹**a**\n**b**›", "*"), "***a***\n***b***");
  assert.equal(wrap("> - **‹中文›**", "*"), "> - ***中文***");
});

test("italics still come off bold italics and italics", () => {
  assert.equal(wrap("***‹word›***", "*"), "**word**");
  assert.equal(wrap("‹***word***›", "*"), "**word**");
  assert.equal(wrap("*‹**word**›*", "*"), "**word**");
  assert.equal(wrap("*‹word›*", "*"), "word");
  assert.equal(wrap("‹***a***\n***b***›", "*"), "**a**\n**b**");
  assert.equal(wrap("*‹›*", "*"), "");
});

test("a selection that opens one span and closes another merges them", () => {
  const cases: [marker: string, marked: string, expected: string][] = [
    ["**", "‹**Alpha** and **Beta**›", "**Alpha and Beta**"],
    ["**", "- ‹**Name**: value of **x**›", "- **Name: value of x**"],
    ["**", "**‹a** and **b›**", "**a and b**"],
    ["**", "‹***a*** and ***b***›", "***a* and *b***"],
    ["*", "‹*a* and *b*›", "*a and b*"],
    ["`", "‹`a` or `b`›", "`a or b`"],
    ["==", "‹==a== x ==b==›", "==a x b=="],
    ["==", "‹==🔵a== x ==b==›", "==a x b=="],
    ["~~", "‹~~甲~~ 和 ~~乙~~›", "~~甲 和 乙~~"],
    ["**", "‹**a** x **b**\n**c** y **d**›", "**a x b**\n**c y d**"],
    ["**", "‹**a**\nb›", "**a**\n**b**"],
  ];
  for (const [marker, marked, expected] of cases) {
    assert.equal(wrap(marked, marker), expected, marked);
  }
});

test("one span selected with its markers, or just inside them, still unwraps", () => {
  assert.equal(wrap("‹***a***›", "**"), "*a*");
  assert.equal(wrap("**‹a *b* c›**", "**"), "a *b* c");
  assert.equal(wrap("‹** spaced **›", "**"), " spaced ");
});

test("toggling italics twice over bold spans gives the line back", () => {
  for (const marked of [
    "‹**a** and **b**›",
    "‹**a** **b**›",
    "‹**x** = **y**›",
    "‹**a** and **b**\n**c** and **d**›",
  ]) {
    assert.equal(wrap(marked, "*", 2), marked.replace(/[‹›]/gu, ""), marked);
  }
});
