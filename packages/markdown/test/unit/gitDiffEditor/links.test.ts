import assert from "node:assert/strict";
import test from "node:test";
import { withDom } from "../../support/jsdom-globals";
import { fakeHost } from "../../support/vscode-fake";
import { bindDiffLinks } from "../../../src/webview/diff/links";
import { openDiffLink } from "../../../src/plugins/gitDiffEditor/links";

test("clicking text inside a diff link delegates the raw href and cancels native navigation", () => {
  withDom(
    '<main><div class="mw-diff-cell is-before"><a href="vscode://extension.id/path"><b>Open</b></a></div></main>',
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
      assert.deepEqual(
        calls,
        Array(2).fill(["left", "vscode://extension.id/path", false]),
      );
    },
  );
});

test("the diff host refuses file targets and honours a declined Restricted Mode prompt", async () => {
  const calls: string[] = [];
  const host = fakeHost({
    workspace: { isTrusted: () => false },
    navigation: {
      scheme: "vscode",
      external: async (href) => {
        calls.push(href);
        return true;
      },
      confirm: async () => {
        calls.push("confirm");
        return false;
      },
    },
  });
  const open = (href: string) =>
    openDiffLink(host, "file:///vault/source.md", { href, wiki: false });
  await assert.rejects(open("vscode://file/example.md"), /Unsafe/);
  await open("vscode://extension.id/path");
  await open("https://example.test/path");
  assert.deepEqual(calls, ["confirm", "https://example.test/path"]);
});
