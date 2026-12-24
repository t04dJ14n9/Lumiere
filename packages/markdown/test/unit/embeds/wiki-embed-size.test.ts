import assert from "node:assert/strict";
import test from "node:test";
import { createRenderer } from "../../../src/markdown/html";

const render = (source: string) => createRenderer().renderInline(source);
const attributes = (source: string) =>
  Object.fromEntries(
    [...render(source).matchAll(/data-(width|height|alt)="([^"]*)"/g)].map(
      ([, name, value]) => [name, value],
    ),
  );

test("an embed's size is its last part, and the parts before it its alt text", () => {
  assert.deepEqual(attributes("![[a.png|cap|100]]"), {
    alt: "cap",
    width: "100",
  });
  assert.deepEqual(attributes("![[a.png|图 说|a|100x50]]"), {
    alt: "图 说|a",
    width: "100",
    height: "50",
  });
  assert.deepEqual(attributes("![[a.png\\|cap\\| 100 x 50 ]]"), {
    alt: "cap",
    width: "100",
    height: "50",
  });
  assert.deepEqual(attributes("![[a.png|100]]"), { width: "100" });
  assert.deepEqual(attributes("![[a.png|cap]]"), { alt: "cap" });
  assert.deepEqual(attributes("![[a.png|100|cap]]"), { alt: "100|cap" });
  assert.deepEqual(attributes("![[a.png]]"), {});
});

test("anything but whole numbers around a lowercase x is alt text", () => {
  const others = ["left", "100x", "x50", "1 00", "+100", "-1", "1.5", "100px"];
  for (const piece of [...others, "100X50", "1x2x3", "１００"]) {
    assert.deepEqual(attributes(`![[a.png|cap|${piece}]]`), {
      alt: `cap|${piece}`,
    });
  }
  assert.deepEqual(attributes("![[a.png|]]"), {});
  assert.deepEqual(attributes("![[a.png|100|]]"), { alt: "100|" });
});

test("a size-like part before the size is alt text, not a second size", () => {
  assert.deepEqual(attributes("![[a.png|10x20|200]]"), {
    alt: "10x20",
    width: "200",
  });
});

test("a link keeps every part of its alias", () => {
  assert.match(render("[[note|a|100]]"), />a\|100<\/a>/);
});
