import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { ChangeSet, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { withDom, type DomWindow } from "../../../test/support/jsdom-globals";
import {
  canReuseWidgetShell,
  moveWidgetOccurrences,
} from "../../webview/ui/widget-occurrence";
import { imageInclusionKey } from "./image-inclusion";

const source = "before ![[photo.png|120]]![[photo.png|120]]";

function editor(t: TestContext, window: DomWindow, doc = source) {
  const content = window.document.createElement("div");
  content.className = "cm-content";
  window.document.body.append(content);
  const view = {
    contentDOM: content,
    state: EditorState.create({ doc }),
    posAtDOM: (widget: HTMLElement) => Number(widget.dataset.at),
  } as unknown as EditorView;
  t.mock.method(EditorView, "findFromDOM", (dom: Element) =>
    dom === content ? view : null,
  );
  const show = (at: number, width: number, after = false) => {
    const widget = window.document.createElement("span");
    widget.className = `md-inline-render${after ? " md-image-after-source" : ""}`;
    widget.dataset.at = String(at);
    widget.innerHTML = `<span data-resource="photo.png"><img width="${width}"></span>`;
    content.append(widget);
    return widget.querySelector("img")!;
  };
  return { view, content, show };
}

test("duplicate inline images get independent keys; a remount or reveal preserves only its own", (t) => {
  withDom("", (window) => {
    const { view, show } = editor(t, window);
    const a = source.indexOf("!");
    const b = source.lastIndexOf("!");
    const first = show(a, 120);
    assert.equal(imageInclusionKey(first, false), undefined);
    const key = imageInclusionKey(first);
    assert.ok(key);
    assert.notEqual(imageInclusionKey(show(b, 120)), key);
    assert.equal(imageInclusionKey(show(a, 120), false), key);
    assert.equal(imageInclusionKey(show(b, 120, true)), key);
    assert.notEqual(imageInclusionKey(show(a, 400)), key);
    moveWidgetOccurrences(
      view,
      ChangeSet.of({ from: 0, insert: "xx" }, source.length),
    );
    assert.equal(imageInclusionKey(show(a + 2, 120), false), key);
    assert.equal(imageInclusionKey(show(a, 120), false), undefined);
  });
});

test("a restored block below its indented source pins its shell to the image, not the line start", (t) => {
  withDom("", (window) => {
    const doc = "- ![[photo.png]]  ";
    const { view, show } = editor(t, window, doc);
    const start = doc.indexOf("!");
    const key = imageInclusionKey(show(start, 120));
    const image = show(doc.length, 120);
    const shell = image.closest("span.md-inline-render")!;
    shell.className = "hybrid-block hybrid-embed";
    assert.ok(key);
    assert.equal(imageInclusionKey(image, false), key);
    assert.equal(canReuseWidgetShell(shell, view, start), true);
    assert.equal(canReuseWidgetShell(shell, view, 0), false);
    const replaced = ChangeSet.of(
      { from: 0, to: doc.length, insert: doc },
      doc.length,
    );
    moveWidgetOccurrences(view, replaced);
    assert.equal(canReuseWidgetShell(shell, view, start), false);
    assert.equal(imageInclusionKey(image, false), undefined);
  });
});

test("identical embeds at different positions within one cell, across cells, and inside repeated transclusions", (t) => {
  withDom("", (window) => {
    const { content } = editor(t, window);
    const note =
      '<span data-resource="Note"><span data-resource="photo.png"><img></span><img data-resource="photo.png"></span>';
    const markup = `<div data-at="0" class="hybrid-block"><table><tr>
      <td data-row="0" data-column="0">${note}${note}</td>
      <td data-row="0" data-column="1">${note}</td></tr></table></div>`;
    content.innerHTML = markup;
    const keys = () =>
      [...content.querySelectorAll("img")].map((image) =>
        imageInclusionKey(image),
      );
    const first = keys();
    assert.equal(new Set(first).size, 6);
    assert.ok(first.every(Boolean));
    content.innerHTML = markup;
    assert.deepEqual(keys(), first);
  });
});
