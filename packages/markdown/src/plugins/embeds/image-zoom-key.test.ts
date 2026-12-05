import test from "node:test";
import assert from "node:assert/strict";
import { withDom } from "../../../test/support/jsdom-globals";
import { imageZoomKey } from "./image-zoom-key";

test("an image's zoom key is its link and written size, wherever it is drawn", () => {
  withDom(
    `<div class="cm-content">
      <span class="md-inline-render"><span data-resource="photo.png"><img width="120"></span></span>
      <div class="hybrid-block"><table><tr><td data-row="3"><span data-resource="photo.png"><img width="120"></span></td></tr></table></div>
      <span class="md-inline-render"><span data-resource="photo.png"><img width="400"></span></span>
      <span class="md-inline-render"><img data-resource="photo.png" width="120"></span>
      <span class="md-inline-render"><span data-resource="other.png"><img width="120"></span></span>
    </div>`,
    (window) => {
      const [inline, cell, wider, markdown, other] = [
        ...window.document.querySelectorAll("img"),
      ];
      const key = imageZoomKey(inline!);
      assert.equal(imageZoomKey(cell!), key, "the same link in a table cell");
      assert.equal(imageZoomKey(markdown!), key, "a Markdown image of it");
      assert.notEqual(imageZoomKey(wider!), key, "another written width");
      assert.notEqual(imageZoomKey(other!), key, "another file");
      // Detached (a widget scrolled away, or reused elsewhere): same key.
      inline!.closest(".md-inline-render")!.remove();
      assert.equal(imageZoomKey(inline!), key);
    },
  );
});
