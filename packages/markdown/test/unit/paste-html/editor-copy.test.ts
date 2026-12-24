import test from "node:test";
import assert from "node:assert/strict";
import { clipboardHtml } from "../../../src/markdown/clipboard-html";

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

test("a copy of table cells, made here or in Obsidian, keeps its plain text", () => {
  const clipboard = (data: Record<string, string>) => ({
    types: Object.keys(data),
    getData: (type: string) => data[type] ?? "",
  });
  const html = "<table><tr><td>x</td></tr></table>";
  for (const data of [
    { "text/html": `<meta charset="utf-8"><!-- vscodian -->${html}` },
    { "text/html": html, "obsidian/table": '{"rows":[["x"]]}' },
  ] as Record<string, string>[]) {
    assert.equal(clipboardHtml(clipboard(data)), "");
  }
});
