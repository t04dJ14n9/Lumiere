import assert from "node:assert/strict";
import test from "node:test";
import MarkdownIt from "markdown-it";
import { callouts } from "../../../src/markdown/html/callouts";
import {
  pdfCalloutCss,
  pdfColorTuple,
} from "../../../src/plugins/callouts/pdf-colors";
import { calloutIcon } from "../../../src/webview/ui/icons";

test("[!PDF|red] is titled PDF, with a highlighter", () => {
  const md = new MarkdownIt();
  callouts(md, calloutIcon);
  const html = md.render("> [!PDF|red]\n> text");
  assert.match(html, /data-callout="pdf" data-callout-metadata="red"/u);
  assert.match(html, />PDF<\/span>/u);
  assert.match(calloutIcon("pdf"), /callout-icon/u);
  assert.notEqual(calloutIcon("pdf"), calloutIcon("note"));
});

test("the palette colours PDF callouts by name, any case", () => {
  const css = pdfCalloutCss({
    Red: "#ea5252",
    重点: "#000000",
    bad: "x",
    'a"]{': "#ffffff",
  });
  assert.match(
    css,
    /\.callout\[data-callout="pdf"\]\[data-callout-metadata="red" i\]\{--callout-color:234, 82, 82\}/u,
  );
  assert.match(css, /="重点" i\]\{--callout-color:0, 0, 0\}/u);
  assert.doesNotMatch(css, /bad/u);
  assert.match(css, /="a\\"\]\{" i\]/u);
  // No setting: PDF++'s four.
  assert.match(pdfCalloutCss(undefined), /="important" i\]/u);
});

test("r,g,b metadata is its own colour", () => {
  assert.equal(pdfColorTuple("255, 208,0"), "255, 208, 0");
  assert.equal(pdfColorTuple("300,0,0"), undefined);
  assert.equal(pdfColorTuple("red"), undefined);
  assert.equal(pdfColorTuple(undefined), undefined);
});
