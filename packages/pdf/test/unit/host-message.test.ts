import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isHostMessageType,
  parseHostMessage,
} from "../../src/shared/host-message";
import type { HostMessage } from "../../src/shared/messages";
import { parseViewSettings } from "../../src/shared/view-settings";

const SHA = "b".repeat(64);
const position = {
  page: 3,
  top: 10,
  left: 0,
  zoom: "fitWidth",
  pageLayout: "single",
  scrollMode: "continuous",
  scrollDirection: "vertical",
};
const hit = {
  noteUri: "file:///vault/Note.md",
  notePath: "Note.md",
  linkOffset: 4,
  pdfKey: "papers/a.pdf",
  page: 2,
};

/**
 * One message of every type the extension sends, as it posts it. The type of
 * this table is a mapped type over `HostMessage["type"]`: a new message type
 * without a sample here, and so without a parser, fails the type check.
 */
const SENT: { [K in HostMessage["type"]]: Record<string, unknown> } = {
  load: {
    type: "load",
    load: 1,
    settings: parseViewSettings({}),
    sha256: SHA,
    data: new ArrayBuffer(4),
  },
  goTo: {
    type: "goTo",
    location: { page: 2, viewRect: { left: 1, top: 2, width: 3, height: 4 } },
    top: undefined,
    left: undefined,
    requestId: 5,
    expectedIntent: 0,
  },
  historyState: { type: "historyState", back: true, forward: false },
  historyCapture: { type: "historyCapture", token: 2 },
  historyCancel: { type: "historyCancel", token: 2 },
  historyRestore: {
    type: "historyRestore",
    token: 2,
    position,
    expectedIntent: 3,
  },
  action: { type: "action", action: { action: "goToPage", page: 4 } },
  toolbar: { type: "toolbar", toolbar: { mode: "chrome", dock: "bottom" } },
  lookUp: { type: "lookUp", enabled: true },
  lookUpRequest: { type: "lookUpRequest" },
  reportSelection: { type: "reportSelection" },
  zen: { type: "zen", on: true },
  refocused: { type: "refocused" },
  viewSettings: { type: "viewSettings", settings: parseViewSettings({}) },
  pageColors: { type: "pageColors", effective: "dark", setting: "follow" },
  annotationSaveResult: {
    type: "annotationSaveResult",
    load: 1,
    write: 1,
    ok: true,
    sha256: SHA,
  },
  annotationRetry: { type: "annotationRetry", load: 1 },
  annotationStoreChanged: {
    type: "annotationStoreChanged",
    load: 1,
    sha256: SHA,
    revision: 2,
    save: 1,
    text: "{}",
  },
  annotationStoreFailed: {
    type: "annotationStoreFailed",
    load: 1,
    sha256: SHA,
    save: 1,
  },
  annotationWrite: { type: "annotationWrite", load: 1, to: "pdf" },
  sidePanel: {
    type: "sidePanel",
    state: { open: true, width: 300, tab: "outline" },
  },
  bookmarks: { type: "bookmarks", items: [], problem: "unreadable" },
  pdfBacklinks: { type: "pdfBacklinks", load: 1, hits: [hit] },
};

test("every message the extension sends is accepted, as its own type", () => {
  for (const [type, message] of Object.entries(SENT)) {
    assert.equal(parseHostMessage(message)?.type, type, type);
    assert.equal(isHostMessageType(type), true, type);
  }
});

test("a save result that failed, with either reason, is accepted", () => {
  for (const reason of ["error", "conflict"]) {
    const failed = {
      type: "annotationSaveResult",
      load: 1,
      write: 2,
      ok: false,
      reason,
      message: "disk full",
    };
    assert.deepEqual(parseHostMessage(failed), failed);
  }
});

test("a goTo drops what it does not carry and keeps the location", () => {
  assert.deepEqual(parseHostMessage(SENT.goTo), {
    type: "goTo",
    location: { page: 2, viewRect: { left: 1, top: 2, width: 3, height: 4 } },
    requestId: 5,
    expectedIntent: 0,
  });
  assert.deepEqual(
    parseHostMessage({
      type: "goTo",
      location: { page: 2, viewRect: "nonsense" },
      top: 12,
      left: Number.NaN,
    }),
    { type: "goTo", location: { page: 2 }, top: 12 },
  );
  // A link's passage reaches the viewer; a malformed one is dropped, not the page.
  const textFragment = { textStart: "dot-product", textEnd: "all keys" };
  assert.deepEqual(
    parseHostMessage({ type: "goTo", location: { page: 2, textFragment } }),
    { type: "goTo", location: { page: 2, textFragment } },
  );
  assert.deepEqual(
    parseHostMessage({
      type: "goTo",
      location: { page: 2, textFragment: { textStart: 7 } },
    }),
    { type: "goTo", location: { page: 2 } },
  );
});

test("a message with an unusable required field is refused whole", () => {
  const broken: Record<string, unknown>[] = [
    { type: "goTo", location: { page: 0 } },
    { type: "goTo", location: "page=2" },
    { type: "goTo", location: { page: 2 }, requestId: -1 },
    { type: "goTo", location: { page: 2 }, expectedIntent: "1" },
    { type: "historyState", back: "yes", forward: false },
    { type: "historyState", back: true },
    { type: "historyCapture", token: 0 },
    { type: "historyCancel", token: "2" },
    { type: "historyRestore", token: 1, position: {}, expectedIntent: 0 },
    { type: "historyRestore", token: 1, position, expectedIntent: -1 },
    { type: "action", action: { action: "launchRockets" } },
    { type: "action" },
    { type: "toolbar", toolbar: "chrome" },
    { type: "lookUp", enabled: 1 },
    { type: "zen" },
    { type: "viewSettings" },
    { type: "pageColors", effective: "sepia" },
    { type: "annotationSaveResult", load: 1, ok: true, sha256: SHA },
    { type: "annotationSaveResult", load: 1, write: 1, ok: true, sha256: "x" },
    { type: "annotationSaveResult", load: 1, write: 1, ok: false },
    { type: "annotationRetry", load: "1" },
    { type: "annotationStoreChanged", load: 1, sha256: "x", revision: 1 },
    { type: "annotationStoreFailed", load: 1, sha256: SHA },
    { type: "annotationWrite", load: 1, to: "elsewhere" },
    { type: "sidePanel", state: { width: 300 } },
    { type: "bookmarks", items: "none" },
    { type: "pdfBacklinks", load: 1, hits: {} },
  ];
  for (const message of broken) {
    assert.equal(parseHostMessage(message), undefined, JSON.stringify(message));
  }
});

test("a field the viewer reads with a default keeps that default", () => {
  assert.deepEqual(
    parseHostMessage({ type: "toolbar", toolbar: { mode: "bogus" } }),
    { type: "toolbar", toolbar: { mode: "chrome", dock: "bottom" } },
  );
  assert.deepEqual(
    parseHostMessage({
      type: "pageColors",
      effective: "dark",
      setting: "bogus",
    }),
    { type: "pageColors", effective: "dark", setting: "follow" },
  );
  assert.deepEqual(
    parseHostMessage({
      type: "bookmarks",
      items: [{ nonsense: true }],
      problem: 4,
    }),
    { type: "bookmarks", items: [] },
  );
  assert.deepEqual(
    parseHostMessage({ type: "pdfBacklinks", load: 0, hits: [{}, hit] }),
    { type: "pdfBacklinks", load: 0, hits: [hit] },
  );
  assert.deepEqual(
    parseHostMessage({
      type: "sidePanel",
      state: { open: false, width: "wide", tab: "nowhere" },
    }),
    {
      type: "sidePanel",
      state: { open: false, width: 240, tab: "outline" },
    },
  );
});

test("what is not a message of this conversation is not one", () => {
  for (const value of [
    undefined,
    null,
    "load",
    7,
    [],
    {},
    { type: 3 },
    { type: "unheardOf" },
    { type: "toString" },
    { type: "__proto__" },
  ]) {
    assert.equal(parseHostMessage(value), undefined, String(value));
  }
  assert.equal(isHostMessageType("toString"), false);
  assert.equal(isHostMessageType(undefined), false);
});
