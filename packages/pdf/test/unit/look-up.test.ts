import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coreWord,
  isLookUpWord,
  isMacClient,
  lookUpEnabled,
  lookUpUrl,
} from "../../src/shared/look-up";

test("punctuation around a word is dropped, inside it stays", () => {
  assert.equal(coreWord("“Attention,”"), "Attention");
  assert.equal(coreWord("(don’t)"), "don’t");
  assert.equal(coreWord("state-of-the-art."), "state-of-the-art");
  assert.equal(coreWord("naïve"), "naïve");
  assert.equal(coreWord("注意力,"), "注意力");
  assert.equal(coreWord("3.14"), "3.14");
  assert.equal(coreWord("—"), "");
  assert.equal(coreWord("x".repeat(101)), "");
});

test("only a single plain word is accepted from the viewer", () => {
  assert.ok(isLookUpWord("attention"));
  assert.ok(!isLookUpWord(""));
  assert.ok(!isLookUpWord("two\nlines"));
  assert.ok(!isLookUpWord("x".repeat(101)));
  assert.ok(!isLookUpWord(42));
});

test("the Dictionary URL escapes the word", () => {
  assert.equal(lookUpUrl("attention"), "dict://attention");
  assert.equal(lookUpUrl("a b/c?d"), "dict://a%20b%2Fc%3Fd");
});

test("a viewer is on macOS when Chromium's userAgentData or the older platform says so", () => {
  assert.ok(isMacClient({ userAgentData: { platform: "macOS" } }));
  assert.ok(isMacClient({ platform: "MacIntel" }));
  assert.ok(
    isMacClient({ userAgentData: { platform: "macOS" }, platform: "MacIntel" }),
  );
  // One of the two is enough: userAgentData is Chromium's, platform is not everywhere.
  assert.ok(
    isMacClient({ userAgentData: { platform: "" }, platform: "MacARM" }),
  );
});

test("Windows, Linux, phones and a page that says nothing are not macOS", () => {
  assert.ok(!isMacClient({ platform: "Win32" }));
  assert.ok(!isMacClient({ platform: "Linux x86_64" }));
  assert.ok(!isMacClient({ platform: "iPhone" }));
  assert.ok(
    !isMacClient({ userAgentData: { platform: "Windows" }, platform: "Win32" }),
  );
  assert.ok(!isMacClient({ userAgentData: {} }));
  assert.ok(!isMacClient({}));
});

test("Look Up needs the setting on, and macOS where the viewer is", () => {
  // A remote window: Linux extension host, the viewer on the reader's Mac.
  for (const hostPlatform of ["linux", "win32", ""]) {
    assert.ok(
      lookUpEnabled({ hostPlatform, clientIsMac: true, setting: true }),
      hostPlatform,
    );
    assert.ok(
      !lookUpEnabled({ hostPlatform, clientIsMac: true, setting: false }),
      hostPlatform,
    );
    assert.ok(
      !lookUpEnabled({ hostPlatform, clientIsMac: false, setting: true }),
      hostPlatform,
    );
  }
});

test("a Mac host does not depend on the viewer's report", () => {
  assert.ok(
    lookUpEnabled({
      hostPlatform: "darwin",
      clientIsMac: false,
      setting: true,
    }),
  );
  assert.ok(
    lookUpEnabled({ hostPlatform: "darwin", clientIsMac: true, setting: true }),
  );
  assert.ok(
    !lookUpEnabled({
      hostPlatform: "darwin",
      clientIsMac: true,
      setting: false,
    }),
  );
});
