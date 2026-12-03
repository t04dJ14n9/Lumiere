import test from "node:test";
import assert from "node:assert/strict";
import { Text } from "@codemirror/state";
import { prepareFootnotes } from "./preprocess";
import { referenceText } from "./reference-widget";

test("rendered-block footnotes resolve definitions and inline numbering in the owning note", () => {
  const line = "Text [^n] and ^[inline].";
  const document = Text.of(["# Heading", line, "", "[^n]: named"]);
  const result = prepareFootnotes(line, document, 1, "nonce");
  assert.equal(
    result.displaySource,
    'Text <sup data-mw-footnote="fn-nonce-0"></sup> and <sup data-mw-footnote="fn-nonce-1"></sup>.',
  );
  assert.deepEqual(
    result.replacements.map(({ note }) => [note.text, note.number]),
    [
      ["named", 1],
      ["inline", 2],
    ],
  );
  assert.equal(
    result.replacements[1]!.note.from,
    document.line(2).from + line.indexOf("^["),
  );
});

test("footnote preprocessing leaves missing references intact and reuses repeated definitions", () => {
  const source = "[^missing] [^a] [^a]";
  const document = Text.of([source, "", "[^a]: definition"]);
  const result = prepareFootnotes(source, document, 0, "test");
  assert.ok(result.displaySource.startsWith("[^missing] "));
  assert.equal(result.replacements.length, 2);
  assert.equal(result.replacements[0]!.note, result.replacements[1]!.note);
  assert.deepEqual(
    result.replacements.map((item) => item.id),
    ["fn-test-0", "fn-test-1"],
  );
});

test("a reference directly after another is marked to follow it", () => {
  const line = "Claim[^a][^b] and later[^c].";
  const document = Text.of([line, "", "[^a]: one", "[^b]: two", "[^c]: three"]);
  const result = prepareFootnotes(line, document, 0, "nonce");
  assert.deepEqual(
    result.replacements.map(({ note, follows }) => [note.label, follows]),
    [
      ["a", false],
      ["b", true],
      ["c", false],
    ],
  );
});

test("rendered-block references read their source labels, adjacent ones after a comma (#969)", () => {
  const line = "see[^30][^31] and[^1] and[^note]";
  const document = Text.of([
    line,
    "",
    "[^1]: one",
    "[^30]: thirty",
    "[^31]: thirty-one",
    "[^note]: named",
  ]);
  const result = prepareFootnotes(line, document, 0, "nonce");
  assert.deepEqual(
    result.replacements.map(({ note, follows }) => [
      referenceText(note),
      follows,
    ]),
    [
      ["30", false],
      ["31", true],
      ["1", false],
      ["note", false],
    ],
  );
});
