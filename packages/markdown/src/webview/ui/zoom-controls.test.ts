import test from "node:test";
import assert from "node:assert/strict";
import { withDom } from "../../../test/support/jsdom-globals";
import { createZoomControls, zoomActionOf } from "./zoom-controls";

const buttons = (group: Element) => [...group.querySelectorAll("button")];

test("zoom controls are a labelled group of out, the zoom, in and Fit, all plain buttons", () => {
  withDom("", (window) => {
    const { element } = createZoomControls(window.document, 100);
    assert.equal(element.getAttribute("role"), "group");
    assert.equal(element.getAttribute("aria-label"), "Zoom");
    assert.deepEqual(
      buttons(element).map((button) => button.dataset.zoom),
      ["out", "reset", "in", "fit"],
    );
    assert.deepEqual(
      buttons(element).map((button) => button.type),
      ["button", "button", "button", "button"],
    );
  });
});

test("every button is named for assistive technology and has a tooltip", () => {
  withDom("", (window) => {
    const { element } = createZoomControls(window.document, 100);
    const names = buttons(element).map((button) => [
      button.getAttribute("aria-label"),
      button.getAttribute("title"),
    ]);
    assert.deepEqual(names, [
      ["Zoom out", "Zoom out"],
      ["Reset zoom (now 100%)", "Reset zoom (now 100%)"],
      ["Zoom in", "Zoom in"],
      ["Fit to the note's width", "Fit to the note's width"],
    ]);
  });
});

test("the buttons display their labels without adding them to the note's text", () => {
  withDom("", (window) => {
    const { element, show } = createZoomControls(window.document, 100);
    const cell = window.document.createElement("td");
    cell.append(element, "Alpha");
    assert.deepEqual(
      buttons(element).map((button) => button.dataset.zoomLabel),
      ["−", "100%", "+", "Fit"],
    );
    assert.equal(cell.textContent, "Alpha");
    show(46.66);
    const reset = buttons(element)[1]!;
    assert.equal(reset.dataset.zoomLabel, "47%");
    assert.equal(reset.getAttribute("aria-label"), "Reset zoom (now 47%)");
    assert.equal(cell.textContent, "Alpha");
  });
});

test("zoom out stops at the smallest zoom and zoom in at the largest", () => {
  withDom("", (window) => {
    const { element, show } = createZoomControls(window.document, 25);
    const [out, , zoomIn] = buttons(element);
    assert.equal(out!.disabled, true);
    assert.equal(zoomIn!.disabled, false);
    show(400);
    assert.equal(out!.disabled, false);
    assert.equal(zoomIn!.disabled, true);
    show(100);
    assert.equal(out!.disabled, false);
    assert.equal(zoomIn!.disabled, false);
  });
});

test("zoomActionOf names the button an event came from, and nothing for anything else", () => {
  withDom("<div class='other'></div>", (window) => {
    const { element } = createZoomControls(window.document, 100);
    window.document.body.append(element);
    const click = (target: Element) => {
      let action: unknown = "unset";
      element.addEventListener("click", (event) => {
        action = zoomActionOf(event);
      });
      target.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
      return action;
    };
    assert.equal(click(buttons(element)[2]!), "in");
    assert.equal(click(element), undefined);
  });
});
