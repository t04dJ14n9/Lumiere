import assert from "node:assert/strict";
import { test } from "node:test";
import {
  foldText,
  rawRangeOf,
  readableText,
} from "../../src/shared/page-text-fold";

test("foldText lower-cases and collapses every whitespace run to one space", () => {
  const folded = foldText("  Hello \r\n\tWORLD  again \n");
  assert.equal(folded.text, "hello world again");
});

test("foldText drops characters that carry no text", () => {
  assert.equal(foldText("co­op​⁠﻿era￾tion").text, "cooperation");
  // Whitespace around an invisible character is still one run.
  assert.equal(foldText("a ­ b").text, "a b");
});

test("foldText maps each folded character to where it starts in the raw text", () => {
  const raw = "ab \r\n cd";
  const folded = foldText(raw);
  assert.equal(folded.text, "ab cd");
  // The space is where the whitespace run begins.
  assert.deepEqual(folded.rawIndex, [0, 1, 2, 6, 7]);
});

test("a character that lower-cases to several units is mapped to its start", () => {
  const folded = foldText("İx");
  assert.equal(folded.text.length, 3);
  assert.deepEqual(folded.rawIndex, [0, 0, 1]);
});

test("rawRangeOf ends the range after the last character's whole code point", () => {
  const folded = foldText("a \u{1f600} b");
  assert.equal(folded.text, "a \u{1f600} b");
  // Folded [0, 4) is "a" + " " + both units of the emoji.
  assert.deepEqual(rawRangeOf(folded, 0, 4), { start: 0, end: 4 });
  assert.deepEqual(rawRangeOf(folded, 5, 6), { start: 5, end: 6 });
});

test("readableText is the folded text with its case kept", () => {
  const raw = "  Scaled \r\n\tDot-Product  at\u00adten\u200btion \n";
  assert.equal(readableText(raw), "Scaled Dot-Product attention");
  assert.equal(readableText(raw).toLowerCase(), foldText(raw).text);
  assert.equal(readableText(" \n\u200b "), "");
});

test("foldText ignores whitespace between characters of unspaced scripts", () => {
  // A wrapped CJK line has no space in its sentence; a copied link may write one.
  for (const raw of ["注意\r\n力机制", "注意\n力机制", "注意 力机制"]) {
    assert.equal(foldText(raw).text, "注意力机制");
  }
  assert.equal(
    foldText("かな\nカナ，\n\u{20000}\n字").text,
    "かなカナ，\u{20000}字",
  );
  assert.deepEqual(foldText("意\r\n力").rawIndex, [0, 3]);
  // Korean separates words with spaces, and so does CJK beside Latin text.
  assert.equal(foldText("주의\n력").text, "주의 력");
  assert.equal(foldText("用\nBERT\n模型").text, "用 bert 模型");
});
