import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import type { GraphSnapshot } from "../../../src/plugins/graph/snapshot";
import { mountChrome } from "../../../src/webview/graph/chrome";
import { defaultView } from "../../../src/webview/graph/persist";

const snapshot = (tags: string[]) =>
  ({
    scopeName: "vault",
    mode: "global",
    depth: 1,
    colorBy: "type",
    accepted: true,
    completeness: "ready",
    legend: [],
    facets: { types: [], tags, folders: [] },
  }) as unknown as GraphSnapshot;

test("a new snapshot with the same tags keeps the list and its ticks", (t) => {
  const { window } = new JSDOM("<header></header>");
  const before = globalThis.document;
  globalThis.document = window.document;
  t.after(() => {
    globalThis.document = before;
  });
  const bar = window.document.querySelector("header")!;
  const chrome = mountChrome(bar, defaultView());
  const tagList = () => bar.querySelector('[data-facet="tag"]')!;
  const boxes = () => [...tagList().querySelectorAll("input")];

  chrome.show(snapshot(["a", "b"]), false);
  const list = tagList();
  boxes()[1]!.focus();
  boxes()[1]!.click();
  chrome.view();
  chrome.show(snapshot(["a", "b"]), false);
  assert.equal(tagList(), list, "the list is not rebuilt");
  assert.equal(window.document.activeElement, boxes()[1]);
  assert.deepEqual(chrome.view().filters.tags, ["b"]);

  chrome.show(snapshot(["a", "b", "c"]), false);
  assert.deepEqual(
    boxes().map((box) => [box.value, box.checked]),
    [
      ["a", false],
      ["b", true],
      ["c", false],
    ],
  );
});
