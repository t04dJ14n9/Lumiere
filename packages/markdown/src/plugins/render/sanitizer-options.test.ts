import test from "node:test";
import assert from "node:assert/strict";
import createDOMPurify from "dompurify";
import { withDom } from "../../../test/support/jsdom-globals";
import { insertRenderedHtml } from "./security";
import { sanitizerOptions } from "./sanitizer-options";

// Inert marker values. Inspect the resulting DOM without running any note code.
const corpus = [
  [
    "<script>marker</script><object></object><embed><form></form>",
    "script,object,embed,form",
  ],
  [
    '<img src="local.png" onerror="marker"><svg onload="marker"></svg>',
    "[onerror],[onload]",
  ],
  [
    '<a href="JaVaScRiPt:marker">a</a><a href="data:text/html,marker">b</a>',
    "a[href]",
  ],
  ['<svg><a xlink:href="javascript:marker">link</a></svg>', "[*|href]"],
  ['<iframe src="https://example.test" srcdoc="marker"></iframe>', "[srcdoc]"],
] as const;

for (const trusted of [true, false]) {
  test(`the rendered DOM strips active content while preserving allowed links (trusted=${trusted})`, () => {
    withDom("<main></main>", () => {
      const purifier = createDOMPurify(window);
      purifier.setConfig(sanitizerOptions(trusted));
      const box = document.querySelector("main")!;
      for (const [html, forbidden] of corpus) {
        insertRenderedHtml(box, purifier.sanitize(html), trusted);
        assert.equal(box.querySelector(forbidden), null, html);
      }
      assert.equal(Boolean(box.querySelector("iframe[sandbox]")), trusted);
      for (const href of [
        "zotero://select/item",
        "vscode://extension.id/path",
        "note.md#part",
      ]) {
        insertRenderedHtml(
          box,
          purifier.sanitize(`<a href="${href}">link</a>`),
          trusted,
        );
        assert.equal(box.querySelector("a")?.getAttribute("href"), href);
      }
    });
  });
}
