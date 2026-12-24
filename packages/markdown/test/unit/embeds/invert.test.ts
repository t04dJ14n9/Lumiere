import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRenderer } from "../../../src/markdown/html";
import { embedsImage } from "../../../src/markdown/images";
import { withWidth } from "../../../src/plugins/embeds/image-size";
import { missingEmbedText } from "../../../src/plugins/embeds/missing";

const { renderMarkdown } = createRenderer();
const inverts = (source: string) =>
  renderMarkdown(source).includes("data-invert");

test("an image written with #invert at the end of its target is marked", () => {
  for (const source of [
    "![[scan.png#invert]]",
    "![[scan.PNG#invert|300]]",
    "![[scan.png#invert|300x200]]",
    "![[scan.png#invert|caption|300]]",
    "![](scan.png#invert)",
    "![300](scan.svg#invert)",
    "![caption|300](my%20scan.png#invert)",
    "![](<my scan.webp#invert>)",
    "> ![[a.avif#invert]]",
    "| a |\n| - |\n| ![[a.gif#invert\\|40]] |",
  ]) {
    assert.ok(inverts(source), source);
  }
  for (const source of [
    "![[scan.png|#invert]]",
    "![[scan.png|300#invert]]",
    "![[scan.png#Invert]]",
    "![[scan.png#invert2]]",
    "![](https://a.b/x.png#invert)",
    "![](data:image/png;base64,AA==#invert)",
    "![[clip.mp4#invert]]",
    "![[paper.pdf#invert]]",
    "[[scan.png#invert]]",
    '<img src="scan.png#invert">',
  ]) {
    assert.ok(!inverts(source), source);
  }
});

test("#invert leaves an embed an image that resizes and is named without it", () => {
  for (const source of [
    "![](scan.png#invert)",
    "![cap|300](my%20scan.png#invert)",
    "![](<my scan.png#invert>)",
  ]) {
    assert.ok(embedsImage(source), source);
  }
  assert.equal(
    withWidth("![](scan.png#invert)", 300),
    "![300](scan.png#invert)",
  );
  assert.equal(
    withWidth("![[scan.png#invert|300]]", undefined),
    "![[scan.png#invert]]",
  );
  assert.equal(
    missingEmbedText("gone.png#invert"),
    "“gone.png” could not be found.",
  );
});

test("the inversion applies on dark themes only, not the high-contrast light one", () => {
  const css = readFileSync("src/plugins/embeds/embeds.css", "utf8");
  const rule = /([^{}]*data-invert[^{}]*)\{\s*filter: ([^;]+);/u.exec(css)!;
  assert.equal(rule[2], "invert(1) hue-rotate(180deg)");
  for (const selector of rule[1]!.replace(/\/\*.*?\*\//gsu, "").split(",")) {
    assert.match(
      selector.trim(),
      /^body\.vscode-(?:dark|high-contrast:not\(\.vscode-high-contrast-light\)) /u,
    );
  }
});
