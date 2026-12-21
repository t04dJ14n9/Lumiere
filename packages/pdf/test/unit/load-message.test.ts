import assert from "node:assert/strict";
import { test } from "node:test";
import { parseLoadMessage } from "../../src/shared/load-message";
import { parseViewSettings } from "../../src/shared/view-settings";

const SHA = "a".repeat(64);
const settings = parseViewSettings({});

function load(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "load",
    load: 1,
    settings,
    sha256: SHA,
    data: new Uint8Array([37, 80, 68, 70]).buffer,
    ...extra,
  };
}

test("a load with its bytes in the message is accepted with its fields as sent", () => {
  const sent = load();
  const parsed = parseLoadMessage(sent);
  assert.ok(parsed);
  assert.equal(parsed.load, 1);
  assert.equal(parsed.sha256, SHA);
  assert.equal(parsed.settings, settings);
  assert.ok("data" in parsed && parsed.data === sent.data);
  assert.equal(parsed.annotations, undefined);
  assert.equal(parsed.position, undefined);
  assert.equal(parsed.sidePanel, undefined);
});

test("a typed array of bytes is accepted, as Node and VS Code send it", () => {
  assert.ok(parseLoadMessage(load({ data: new Uint8Array(4) })));
});

test("a load delivered at a URL is accepted", () => {
  assert.ok(
    parseLoadMessage({
      type: "load",
      load: 2,
      settings,
      sha256: SHA,
      url: "/vscodian/pdf/bytes?panel=p&load=2",
    }),
  );
});

test("optional annotations, position and side panel are kept when well-formed", () => {
  const parsed = parseLoadMessage(
    load({
      annotations: "{}",
      position: {
        page: 3,
        top: 10,
        left: 0,
        zoom: "fitWidth",
        pageLayout: "single",
        scrollMode: "continuous",
        scrollDirection: "vertical",
      },
      sidePanel: { open: false, width: 300, tab: "outline" },
    }),
  );
  assert.equal(parsed?.annotations, "{}");
  assert.equal(parsed?.position?.page, 3);
  assert.deepEqual(parsed?.sidePanel, {
    open: false,
    width: 300,
    tab: "outline",
  });
});

test("a load without a load number, or with one that is no number of the host's, is refused", () => {
  assert.equal(parseLoadMessage(load({ load: undefined })), undefined);
  assert.equal(parseLoadMessage(load({ load: 0 })), undefined);
  assert.equal(parseLoadMessage(load({ load: 1.5 })), undefined);
  assert.equal(parseLoadMessage(load({ load: "2" })), undefined);
});

test("a load whose hash is missing or not a SHA-256 hex digest is refused", () => {
  assert.equal(parseLoadMessage(load({ sha256: undefined })), undefined);
  assert.equal(parseLoadMessage(load({ sha256: "abc" })), undefined);
  assert.equal(parseLoadMessage(load({ sha256: "G".repeat(64) })), undefined);
});

test("a load without settings is refused", () => {
  assert.equal(parseLoadMessage(load({ settings: undefined })), undefined);
  assert.equal(parseLoadMessage(load({ settings: null })), undefined);
});

test("malformed optional fields are dropped and the PDF still loads, as before", () => {
  const parsed = parseLoadMessage(
    load({
      annotations: 7,
      position: { page: 0 },
      sidePanel: { open: "yes" },
    }),
  );
  assert.ok(parsed);
  assert.equal(parsed.annotations, undefined);
  assert.equal(parsed.position, undefined);
  assert.equal(parsed.sidePanel, undefined);
});

test("a load with no bytes and no URL, or with data that is not bytes, is refused", () => {
  assert.equal(parseLoadMessage(load({ data: undefined })), undefined);
  assert.equal(parseLoadMessage(load({ data: "%PDF" })), undefined);
  assert.equal(
    parseLoadMessage({ type: "load", load: 1, settings, sha256: SHA, url: "" }),
    undefined,
  );
});

test("anything that is not a load message is refused", () => {
  assert.equal(parseLoadMessage(undefined), undefined);
  assert.equal(parseLoadMessage("load"), undefined);
  assert.equal(parseLoadMessage(load({ type: "goTo" })), undefined);
});
