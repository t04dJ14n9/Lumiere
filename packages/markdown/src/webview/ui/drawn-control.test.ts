import test from "node:test";
import assert from "node:assert/strict";
import { withDom } from "../../../test/support/jsdom-globals";
import { isDrawnControl } from "./drawn-control";

test("what takes the focus in content drawn in a line is a control of it", () => {
  withDom(
    `<div class="cm-content" tabindex="0"><div class="cm-line"><input class="task" type="checkbox"><span class="md-inline-render"><a href="x">a</a><details><summary><b>s</b></summary></details><input><select></select><textarea></textarea><audio controls></audio><video controls></video><audio class="bare"></audio><video class="bare" autoplay></video><span tabindex="0">t</span><a>no address</a><em>text</em></span></div></div>`,
    (window) => {
      const drawn = window.document.querySelector(".md-inline-render")!;
      for (const selector of [
        "a[href]",
        "summary",
        "summary b",
        "input",
        "select",
        "textarea",
        "audio",
        "video",
        "[tabindex]",
      ]) {
        assert.equal(
          isDrawnControl(drawn.querySelector(selector)),
          true,
          selector,
        );
      }
      // A player without controls takes no focus, so it takes no keys or clicks.
      for (const selector of [
        "a:not([href])",
        "em",
        "details",
        "audio.bare",
        "video.bare",
      ]) {
        assert.equal(
          isDrawnControl(drawn.querySelector(selector)),
          false,
          selector,
        );
      }
      // The note's own task checkbox is not part of drawn content.
      assert.equal(
        isDrawnControl(window.document.querySelector(".task")),
        false,
      );
      assert.equal(isDrawnControl(null), false);
    },
  );
});
