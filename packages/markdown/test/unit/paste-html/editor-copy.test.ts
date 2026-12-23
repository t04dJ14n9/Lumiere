import test from "node:test";
import assert from "node:assert/strict";
import { clipboardHtml } from "../../../src/plugins/pasteHtml/webview";

test("a copy from a VS Code editor is pasted as its plain text, not its highlighted HTML", () => {
  const clipboard = (data: Record<string, string>) => ({
    types: Object.keys(data),
    getData: (type: string) => data[type] ?? "",
  });
  const html = "<div><div><span>my_page</span></div></div>";
  assert.equal(
    clipboardHtml(
      clipboard({ "text/html": html, "vscode-editor-data": '{"mode":"py"}' }),
    ),
    "",
  );
  assert.equal(clipboardHtml(clipboard({ "text/html": html })), html);
  assert.equal(clipboardHtml(null), "");
});
