import assert from "node:assert/strict";
import test from "node:test";
import { clusterRows, flowRects } from "./selection-rows";

test("boxes that overlap vertically join into one row", () => {
  assert.deepEqual(
    clusterRows([
      { top: 10, bottom: 22 },
      { top: 12, bottom: 26 },
      { top: 40, bottom: 52 },
    ]),
    [
      { top: 10, bottom: 26 },
      { top: 40, bottom: 52 },
    ],
  );
});

test("rows come back top to bottom whatever the order of the boxes", () => {
  assert.deepEqual(
    clusterRows([
      { top: 40, bottom: 52 },
      { top: 10, bottom: 22 },
    ]),
    [
      { top: 10, bottom: 22 },
      { top: 40, bottom: 52 },
    ],
  );
});

test("measuring a line asks the range about no node inside it", () => {
  const globals = globalThis as unknown as Record<string, unknown>;
  const previous = { Node: globals.Node, Element: globals.Element };
  class FakeElement {
    nodeType = 1;
    classList = { contains: (name: string) => name === "cm-line" };
    parentElement = null;
    childNodes: FakeText[] = [];
    get firstChild() {
      return this.childNodes[0] ?? null;
    }
  }
  class FakeText {
    nodeType = 3;
    length = 1;
    nextSibling: FakeText | null = null;
    constructor(
      readonly parentNode: FakeElement,
      readonly index: number,
    ) {}
  }
  globals.Node = { TEXT_NODE: 3 };
  globals.Element = FakeElement;
  try {
    const line = new FakeElement();
    line.childNodes = [0, 1, 2, 3, 4].map((i) => new FakeText(line, i));
    line.childNodes.forEach((text, i) => {
      text.nextSibling = line.childNodes[i + 1] ?? null;
    });
    let asked = 0;
    let at = 0;
    const measured: number[] = [];
    const part = {
      setStart: (node: FakeText) => (at = node.index),
      setEnd() {},
      getClientRects: () => (measured.push(at), []),
    };
    Object.assign(line, { ownerDocument: { createRange: () => part } });
    // The range starts in the second text and ends before the fifth.
    const bounds = [
      [line.childNodes[1], 0, line, 4],
      [line, 1, line.childNodes[3], 1],
    ] as const;
    for (const [start, startOffset, end, endOffset] of bounds) {
      measured.length = 0;
      flowRects({
        commonAncestorContainer: line,
        startContainer: start,
        startOffset,
        endContainer: end,
        endOffset,
        intersectsNode: () => (asked++, true),
      } as unknown as Range);
      assert.deepEqual(measured, [1, 2, 3]);
    }
    // Each question costs as much as the node's place among its siblings.
    assert.equal(asked, 0);
  } finally {
    Object.assign(globals, previous);
  }
});
