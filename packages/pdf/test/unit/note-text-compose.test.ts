import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageRef } from "@embedpdf/engine";
import {
  composeNoteText,
  type NoteSelected,
  type NoteTextTools,
} from "../../src/webview/note-text";

const ref = { objectNumber: 7 } as unknown as PageRef;
const request = {
  type: "noteText",
  requestId: 1,
  path: "a.pdf",
  format: "link",
  page: 2,
} as const;
const selected: NoteSelected = {
  selection: {
    kind: "text",
    text: "words",
    pages: [{ page: 3, rects: [[0, 0, 1, 1]] }],
  },
  passages: [],
  ranges: [{ page: 3, ref, range: { start: 4, end: 9 } }],
};
const tools: NoteTextTools = {
  numbers: async () => [1, 0, 1, 5],
  cropOf: () => ({ left: 0, top: 100 }),
  regionsEnabled: false,
};

test("the link carries the numbers of each page's characters", async () => {
  const asked: unknown[] = [];
  const text = await composeNoteText(request, selected, {
    ...tools,
    numbers: async (page, range) => {
      asked.push([page, range]);
      return [1, 0, 1, 5];
    },
  });
  assert.equal(text, "[p. 3](/a.pdf#page=3&selection=1,0,1,5)\n");
  assert.deepEqual(asked, [[ref, { start: 4, end: 9 }]]);
});

test("numbers that fail, or take over a second, are left out", async (t) => {
  const plain = "[p. 3](/a.pdf#page=3)\n";
  assert.equal(
    await composeNoteText(request, selected, {
      ...tools,
      numbers: () => Promise.reject(new Error("no PDF.js")),
    }),
    plain,
  );
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const slow = composeNoteText(request, selected, {
    ...tools,
    numbers: () => new Promise(() => undefined),
  });
  t.mock.timers.tick(1_000);
  assert.equal(await slow, plain);
});

test("nothing selected is the reading page's link, and no page is nothing", async () => {
  assert.equal(
    await composeNoteText(request, undefined, tools),
    "[p. 2](/a.pdf#page=2)\n",
  );
  assert.equal(
    await composeNoteText(
      { ...request, page: undefined } as never,
      undefined,
      tools,
    ),
    undefined,
  );
});

test("with regions on, a dragged region is the embed of its box", async () => {
  const region: NoteSelected = {
    selection: { kind: "region", page: 2, rect: [10, 20, 30, 40] },
    passages: [],
    ranges: [],
  };
  assert.equal(
    await composeNoteText(request, region, { ...tools, regionsEnabled: true }),
    "![p. 2](/a.pdf#page=2&rect=10,60,30,80)\n",
  );
});
