import assert from "node:assert/strict";
import test from "node:test";
import { withDom } from "../../support/jsdom-globals";
import { fakeHost } from "../../support/vscode-fake";
import { bindDiffLinks } from "../../../src/webview/diff/links";
import { openDiffLink } from "../../../src/plugins/gitDiffEditor/links";

test("clicking text inside a diff link delegates the raw href and cancels native navigation", () => {
  withDom(
    '<main><div class="mw-diff-cell is-before"><a href="notes/today.md"><b>Open</b></a></div></main>',
    (win) => {
      const calls: unknown[] = [];
      bindDiffLinks(document.querySelector("main")!, (...args) =>
        calls.push(args),
      );
      for (const type of ["click", "auxclick"]) {
        const click = new win.MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: type === "click" ? 0 : 1,
        });
        assert.equal(document.querySelector("b")!.dispatchEvent(click), false);
      }
      assert.deepEqual(calls, Array(2).fill(["left", "notes/today.md", false]));
    },
  );
});

test("HTTPS clicks reach the native webview opener, including middle clicks", () => {
  withDom(
    '<main><a href="https://example.test/"><b>Open</b></a></main>',
    (win) => {
      const app = document.querySelector("main")!;
      const nativeClicks: string[] = [];
      const calls: unknown[] = [];
      bindDiffLinks(app, (...args) => calls.push(args));
      for (const [type, button] of [
        ["click", 0],
        ["auxclick", 1],
      ] as const) {
        document.addEventListener(type, () => nativeClicks.push(type), {
          once: true,
        });
        const click = new win.MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button,
        });
        assert.equal(app.querySelector("b")!.dispatchEvent(click), true);
      }
      assert.deepEqual(calls, []);
      assert.deepEqual(nativeClicks, ["click", "auxclick"]);
    },
  );
});

test("the diff message handler only resolves internal links from the clicked side", async () => {
  const resolved: unknown[] = [];
  const opened: unknown[] = [];
  const host = fakeHost({
    workspace: { folders: () => ["file:///vault"] },
    git: {
      sourceOf: () => ({ source: "file:///vault/sub/source.md", ref: "HEAD" }),
    },
    navigation: {
      external: async () =>
        assert.fail("external links belong to the native opener"),
      resolve: async (request) => {
        resolved.push(request);
        return "file:///vault/sub/note.md";
      },
      open: async (...args) => {
        opened.push(args);
      },
    },
  });
  for (const href of [
    "https://example.test/path",
    "//example.test/path",
    "note.md#part",
  ]) {
    await openDiffLink(host, "git:/vault/sub/source.md", { href, wiki: false });
  }
  assert.deepEqual(resolved, [
    {
      root: "file:///vault",
      source: "file:///vault/sub/source.md",
      path: "note.md",
      create: false,
      folderNote: "",
    },
  ]);
  assert.deepEqual(opened, [
    ["file:///vault", "file:///vault/sub/note.md", "part", "tab"],
  ]);
});
