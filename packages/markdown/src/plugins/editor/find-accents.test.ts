import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { composedIn } from "../../shared/find-text";
import { findMatches } from "./find-count";

/** The note's text that each counted match covers. */
function found(doc: string, typed: string, matchCase = false): string[] {
  const state = EditorState.create({ doc });
  const query = { search: typed, replace: "", caseSensitive: matchCase };
  const { ranges } = findMatches(state, query);
  return ranges.map(({ from, to }) => state.sliceDoc(from, to));
}

/** Each row: what is typed, the note, and what is matched. */
function expect(rows: readonly [string, string, string[]][]): void {
  for (const [typed, doc, matched] of rows) {
    assert.deepEqual(
      found(doc, typed),
      matched,
      `${JSON.stringify(typed)} in ${JSON.stringify(doc)}`,
    );
  }
}

test("accents and capitals are ignored both ways, and between two accented forms", () => {
  const forms = "e é è ê ë ē ě ẹ ế E É È".split(" ");
  expect([
    ["e", forms.join(" "), forms],
    ["é", "e è E É ệ", ["e", "è", "E", "É", "ệ"]],
    ["É", "e é è", ["e", "é", "è"]],
    ["dong", "đồng", ["đồng"]],
    ["viet nam", "Việt Nam", ["Việt Nam"]],
    ["Việt", "viet", ["viet"]],
    ["o u", "ơ ư, ở ự", ["ơ ư", "ở ự"]],
    ["е", "ё Ё", ["ё", "Ё"]],
    ["ё", "е", ["е"]],
    ["αλφα", "ἄλφᾳ ΆΛΦΑ", ["ἄλφᾳ", "ΆΛΦΑ"]],
    ["ι", "ϊ ΐ", ["ϊ", "ΐ"]],
  ]);
});

test("no other letter is folded", () => {
  for (const [typed, doc] of [
    ["и", "й"],
    ["г", "ѓ ґ"],
    ["у", "ў"],
    ["і", "ї"],
    ["е", "ѐ"],
    ["t", "ŧ"],
    ["n", "ŋ"],
    ["z", "ƶ"],
    ["l", "ŀ"],
    ["ij", "ĳ"],
    ["fi", "ﬁ"],
    ["ff", "ﬀ"],
    ["o", "º"],
    ["a", "ª"],
    ["1", "¹"],
    ["oe", "ö"],
    ["ue", "ü"],
    ["αι", "ᾳ"],
  ] as const) {
    assert.deepEqual(found(doc, typed), [], `${typed} in ${doc}`);
  }
});

test("the special letters are plain letters, and a two-letter one matches only as a whole", () => {
  expect([
    ["o", "ø Ø ǿ Ǿ", ["ø", "Ø", "ǿ", "Ǿ"]],
    ["ø", "o", ["o"]],
    ["lddhhi", "łđðħħı", ["łđðħħı"]],
    ["ł", "l L", ["l", "L"]],
    ["i", "i I ı İ", ["i", "I", "ı", "İ"]],
    ["ss", "ß ẞ SS", ["ß", "ẞ", "SS"]],
    ["ß", "ss SS ẞ", ["ss", "SS", "ẞ"]],
    ["aether", "Æther", ["Æther"]],
    ["ae", "æ ǽ ǣ", ["æ", "ǽ", "ǣ"]],
    ["æ", "ae", ["ae"]],
    ["oe th", "œ þ, Œ Þ", ["œ þ", "Œ Þ"]],
    ["s", "ß", []],
    ["a", "æ", []],
    ["e", "æ", []],
    ["stras", "Straße", []],
    ["strass", "Straße", ["Straß"]],
    ["strasse", "Straße", ["Straße"]],
    ["rasse", "Straße", ["raße"]],
    ["ether", "æther", []],
    ["her", "æther", ["her"]],
    ["sss", "sss ßs sß", ["sss", "ßs", "sß"]],
  ]);
});

test("Greek sigmas and symbol variants, long s and the Kelvin sign equal their letters", () => {
  expect([
    ["σ", "σ ς Σ", ["σ", "ς", "Σ"]],
    ["οδοσ", "ΟΔΟΣ οδος", ["ΟΔΟΣ", "οδος"]],
    ["βθφμ", "ϐϑϕµ", ["ϐϑϕµ"]],
    ["s", "ſ", ["ſ"]],
    ["k", "\u212A", ["\u212A"]],
  ]);
});

test("combining marks after a letter are ignored and belong to the match", () => {
  const resume = "re\u0301sume\u0301";
  const short = "и\u0306";
  expect([
    ["resume", `${resume}.`, [resume]],
    ["e", "e\u0301\u0302x", ["e\u0301\u0302"]],
    ["sa", "ß\u0301 sa\u0301", ["sa\u0301"]],
    // Also after a letter whose precomposed form is not folded.
    ["и", `${short} й`, [short]],
    ["й", `${short} й`, ["й"]],
    ["α", "α\u0345", ["α\u0345"]],
    ["ο", "ο\u0345", ["ο"]],
    // Not after a digit or punctuation.
    ["1", "1\u0301", ["1"]],
    ["12", "1\u03012", []],
    ["-", "-\u0301", ["-"]],
  ]);
});

test("decomposed text typed in the field folds as its letter does", () => {
  expect([
    ["e\u0301", "e é è", ["e", "é", "è"]],
    ["и\u0306", "и и\u0306 й", ["и", "и\u0306"]],
    ["أ".normalize("NFD"), `${"أ".normalize("NFD")} أ`, ["أ".normalize("NFD")]],
    ["\u0301", "e\u0301", ["\u0301"]],
    ["\u0301x", "e\u0301x", ["\u0301x"]],
  ]);
});

test("other scripts are not folded", () => {
  const nfd = (text: string) => text.normalize("NFD");
  expect([
    ["か", "が", []],
    ["が", "か", []],
    ["か", nfd("が"), ["か"]],
    ["は", "ぱ", []],
    ["ア", "ｱ あ", []],
    ["a1", "ａ１", []],
    ["ａ１", "a1", []],
    ["가", "각", []],
    ["ا", "أ", []],
    ["ا", nfd("أ"), ["ا"]],
    ["كتب", "كَتَبَ", []],
    ["كَتَبَ", "كتب", []],
    ["שלום", "שָׁלוֹם", []],
    ["א", "אָ", ["א"]],
    ["ก", "กิ", ["ก"]],
    ["กา", "ก่า", []],
    ["क", "कि", ["क"]],
    ["कल", "काल", []],
  ]);
});

test("decomposed kana and Hangul match their precomposed forms", () => {
  const nfd = (text: string) => text.normalize("NFD");
  expect([
    ["が", nfd("が"), [nfd("が")]],
    [nfd("が"), "が", ["が"]],
    ["가", nfd("가"), [nfd("가")]],
    ["한글", nfd("한글"), [nfd("한글")]],
    [nfd("한"), "한", ["한"]],
  ]);
});

test("punctuation, spaces and invisible characters are not equivalent", () => {
  for (const [typed, doc] of [
    ['"a"', "“a”"],
    ["a-b", "a–b"],
    ["a b", "a\u00A0b"],
    ["ab", "a\u00ADb"],
    ["ab", "a\u200Bb"],
  ] as const) {
    assert.deepEqual(found(doc, typed), [], `${typed} in ${doc}`);
  }
});

test("typed text is literal and finds itself: emoji, Chinese, symbols, spaces", () => {
  for (const text of [
    "🎉",
    "é🎉ß",
    "中文笔记",
    "𝒳\u0301",
    "a.*(b)[\\",
    "  two  spaces ",
    "Ｆｕｌｌ ﬁ が 가 각",
  ]) {
    assert.deepEqual(found(`x ${text} y`, text), [text], text);
  }
  assert.deepEqual(found("🎉 é 🎉", "e"), ["é"]);
});

test("Match case keeps accents ignored and makes only case count", () => {
  for (const [typed, doc, matched] of [
    ["é", "e è E É", ["e", "è"]],
    ["E", "É é", ["É"]],
    ["ss", "ß ẞ SS", ["ß"]],
    ["SS", "ẞ ß", ["ẞ"]],
    ["ß", "ß ss ẞ SS", ["ß", "ss"]],
    ["AE", "Æ æ", ["Æ"]],
    ["Ae", "Æ", []],
    ["Th", "þ Þ", []],
    ["σ", "σ ς Σ", ["σ"]],
  ] as const) {
    assert.deepEqual(found(doc, typed, true), matched, `${typed} in ${doc}`);
  }
});

test("matches are counted left to right without overlap, at both ends of the note", () => {
  assert.equal(found("aaaa", "aa").length, 2);
  assert.deepEqual(found("é ... É", "e"), ["é", "É"]);
});

test("only the kana and Hangul a match could contain are decomposed", () => {
  const nfd = (text: string) => text.normalize("NFD");
  assert.equal(composedIn("fox é"), "");
  assert.equal(composedIn(nfd("でした")), "で");
  assert.equal([...composedIn(nfd("한글"))].sort().join(""), "그글하한");
  // A word stored half precomposed and half decomposed is still one match.
  expect([
    ["한글", `한${nfd("글")}`, [`한${nfd("글")}`]],
    ["がぎ", `${nfd("が")}ぎ`, [`${nfd("が")}ぎ`]],
    ["하", "한", []],
  ]);
});
