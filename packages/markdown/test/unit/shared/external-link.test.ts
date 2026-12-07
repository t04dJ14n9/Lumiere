import test from "node:test";
import assert from "node:assert/strict";
import { openExternal } from "../../../src/shared/external-link";
import type { Navigation } from "../../../src/shared/host";

function fakeNavigation(agrees: boolean) {
  const opened: string[] = [];
  const asked: string[] = [];
  const navigation = {
    scheme: "vscode",
    external: async (href: string) => {
      opened.push(href);
      return true;
    },
    confirm: async (message: string) => {
      asked.push(message);
      return agrees;
    },
  } as unknown as Navigation;
  return { navigation, opened, asked };
}

test("web, mail and the editor's own links open without asking", async () => {
  const { navigation, opened, asked } = fakeNavigation(false);
  for (const [scheme, href] of [
    ["https", "https://example.com"],
    ["mailto", "mailto:a@example.com"],
    ["vscode", "vscode://settings"],
  ] as const) {
    assert.equal(await openExternal(navigation, scheme, href), true);
  }
  assert.deepEqual(opened, [
    "https://example.com",
    "mailto:a@example.com",
    "vscode://settings",
  ]);
  assert.deepEqual(asked, []);
});

test("another application's link opens only after the reader agrees", async () => {
  const refused = fakeNavigation(false);
  assert.equal(
    await openExternal(refused.navigation, "zotero", "zotero://select/x"),
    false,
  );
  assert.deepEqual(refused.opened, []);
  assert.equal(refused.asked.length, 1);
  const agreed = fakeNavigation(true);
  assert.equal(
    await openExternal(agreed.navigation, "zotero", "zotero://select/x"),
    true,
  );
  assert.deepEqual(agreed.opened, ["zotero://select/x"]);
});

test("links that run code or reach local files are refused", async () => {
  const { navigation, opened } = fakeNavigation(true);
  for (const scheme of ["javascript", "data", "command", "file"]) {
    await assert.rejects(
      openExternal(navigation, scheme, `${scheme}:x`),
      /Unsafe link scheme/,
    );
  }
  assert.deepEqual(opened, []);
});
