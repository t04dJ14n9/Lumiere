import test from "node:test";
import assert from "node:assert/strict";
import { withDom, type DomWindow } from "../../../test/support/jsdom-globals";
import { isOwnClick, selectOnSingleClick } from "./html-click";

const DRAWN = `<span class="md-html-object">some <em>words</em> <img><a href="x">web</a><details><summary>S <a href="y">in summary</a></summary></details><label><a href="z">lab</a></label><a><button>b</button></a><video controls></video><video class="bare" loop></video></span>`;

test("a link's click shows the source wherever the link is; other controls keep theirs", () => {
  withDom(DRAWN, (window) => {
    const node = window.document.querySelector(".md-html-object")!;
    const own = (selector: string) =>
      isOwnClick(node, node.querySelector(selector));
    assert.equal(own("summary a"), false);
    assert.equal(own("label a"), false);
    assert.equal(own("summary"), true);
    assert.equal(own("label"), true);
    assert.equal(own("button"), true);
    assert.equal(own("video[controls]"), true);
    assert.equal(own("video.bare"), false);
    assert.equal(own("em"), false);
  });
});

/** The drawn element, and how often its source was selected. */
function clicked(window: DomWindow) {
  const node = window.document.querySelector<HTMLElement>(".md-html-object")!;
  const seen = { selected: 0 };
  selectOnSingleClick(node, () => (seen.selected += 1));
  const at = (selector: string) => node.querySelector(selector)!;
  const mouse = (target: Element, type: string, init: MouseEventInit = {}) =>
    target.dispatchEvent(
      new window.MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        detail: 1,
        ...init,
      }),
    );
  return { node, seen, at, mouse };
}

test("a single click selects the source once no second one has come", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  withDom(DRAWN, (window) => {
    const { seen, at, mouse } = clicked(window);
    mouse(at("em"), "mousedown");
    mouse(at("em"), "click");
    t.mock.timers.tick(219);
    assert.equal(seen.selected, 0);
    t.mock.timers.tick(1);
    assert.equal(seen.selected, 1);
    // A double click selects the drawn text instead.
    mouse(at("em"), "click");
    mouse(at("em"), "mousedown", { detail: 2 });
    mouse(at("em"), "click", { detail: 2 });
    t.mock.timers.tick(220);
    assert.equal(seen.selected, 1);
    // A picture waits as long: one guard for every target.
    mouse(at("img"), "click");
    t.mock.timers.tick(219);
    assert.equal(seen.selected, 1);
    t.mock.timers.tick(1);
    assert.equal(seen.selected, 2);
  });
});

test("a drag over the text, Shift and a control leave the source hidden", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  withDom(DRAWN, (window) => {
    const { seen, at, mouse } = clicked(window);
    mouse(at("em"), "click", { shiftKey: true });
    mouse(at("summary"), "click");
    mouse(at("em"), "click", { detail: 0 });
    // A drag that could select nothing, from the edge of the element.
    mouse(at("em"), "mousedown");
    mouse(at("em"), "click", { clientX: 40 });
    mouse(at("em"), "mousedown");
    window.getSelection()!.selectAllChildren(at("em"));
    mouse(at("em"), "click");
    t.mock.timers.tick(220);
    assert.equal(seen.selected, 0);
  });
});

test("the browser gets a press only where it can select the element's text", () => {
  withDom(DRAWN, (window) => {
    const { at, mouse } = clicked(window);
    const caretIn = (container: Node) => {
      window.document.caretRangeFromPoint = () =>
        ({ startContainer: container }) as unknown as Range;
    };
    caretIn(at("em"));
    assert.equal(mouse(at("em"), "mousedown"), true);
    // A link or picture would be dragged away.
    assert.equal(mouse(at("img"), "mousedown"), false);
    assert.equal(mouse(at("a"), "mousedown"), false);
    // With a modifier the press is the editor's, to extend its selection.
    assert.equal(mouse(at("a"), "mousedown", { shiftKey: true }), true);
    // At an edge the caret would land in the note's text.
    caretIn(window.document.body);
    assert.equal(mouse(at("em"), "mousedown"), false);
  });
});
