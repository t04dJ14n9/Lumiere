import test from "node:test";
import assert from "node:assert/strict";
import { withDom } from "../../../test/support/jsdom-globals";
import { imageZoomKey, zoomKeyOf } from "./image-zoom-key";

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

test("the same relative link in two notes names two files, and two zooms", () => {
  withDom(
    `<span data-resource="plot.png"><img data-file="file:///vault/A/plot.png" width="120"></span>
     <span data-resource="plot.png"><img data-file="file:///vault/B/plot.png" width="120"></span>
     <span data-resource="../A/plot.png"><img data-file="file:///vault/A/plot.png" width="120"></span>`,
    (window) => {
      const [inA, inB, toA] = [...window.document.querySelectorAll("img")];
      assert.notEqual(imageZoomKey(inA!), imageZoomKey(inB!));
      assert.equal(
        imageZoomKey(toA!),
        imageZoomKey(inA!),
        "two links to one file",
      );
      assert.equal(
        imageZoomKey(inA!),
        zoomKeyOf("file:///vault/A/plot.png", "120", null),
        "the key a size key writes to can be named without a drawing",
      );
    },
  );
});
