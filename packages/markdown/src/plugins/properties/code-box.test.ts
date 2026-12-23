import test from "node:test";
import assert from "node:assert/strict";
import { highlightData, type CodeKind } from "./code-box";

/** The coloured pieces, as "type text". */
function tokens(text: string, kind: CodeKind): string[] {
  return [
    ...highlightData(text, kind).matchAll(
      /<span class="token (\w+)">([^<]*)<\/span>/g,
    ),
  ].map(([, type, piece]) => `${type} ${piece!.replaceAll("&quot;", '"')}`);
}

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

test("JSON takes the colours a code block gives it", () => {
  assert.deepEqual(
    tokens('{"a": "b:1", "n": [-2.5, true, null]}', "json").filter(
      (token) => !token.startsWith("punctuation"),
    ),
    [
      'property "a"',
      'string "b:1"',
      'property "n"',
      "number -2.5",
      "boolean true",
      "constant null",
    ],
  );
});

test("YAML keys, values and comments are told apart", () => {
  assert.deepEqual(
    tokens('id: a#1 # first\nat: "x: y"\nn: 3', "yaml").filter(
      (token) => !token.startsWith("punctuation"),
    ),
    [
      "property id",
      "string a#1",
      "comment  # first",
      "property at",
      'string "x: y"',
      "property n",
      "number 3",
    ],
  );
});

test("colouring never changes the text, so the field above it lines up", () => {
  for (const [text, kind] of [
    ['{\n  "k": "<b>&",\n  "broken": tru', "json"],
    ["- 中文: 值\n  s: |\n    a: b\n", "yaml"],
    ["\t[1,\r2]", "json"],
    ["a: x\u2028y\u2029z", "yaml"],
  ] as const) {
    assert.equal(plain(highlightData(text, kind)).trimEnd(), text.trimEnd());
  }
});

test("a final empty line keeps the height the textarea gives it", () => {
  assert.equal(plain(highlightData("a: 1\n", "yaml")), "a: 1\n ");
  assert.equal(highlightData("", "json"), " ");
});

test("a very long value stays plain", () => {
  assert.deepEqual(tokens(`[${"1,".repeat(20_000)}1]`, "json"), []);
});
