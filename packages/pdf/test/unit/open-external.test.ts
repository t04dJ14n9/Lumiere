import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "./support/load-module";

// VS Code's opener re-encodes a Uri, which changes what an encoded `%2F`,
// `%23` or `%26` means; a string is opened as it is written.
test("a web link clicked in a PDF is opened as it is written", async () => {
  const opened: unknown[] = [];
  let host: { openExternal(url: string): Promise<void> } | undefined;
  const { PdfPanel } = loadModule(
    new URL("../../src/extension/plugins/pdf/panel.ts", import.meta.url),
    {
      vscode: {
        env: {
          openExternal: async (target: unknown) => opened.push(target),
        },
        Uri: {
          parse: (value: string) => ({ reencoded: decodeURIComponent(value) }),
          joinPath: () => ({}),
        },
      },
      "../../../host/viewer/panel": {
        PdfViewerPanel: class {
          constructor(_key: string, _port: unknown, panelHost: typeof host) {
            host = panelHost;
          }
        },
      },
    },
  ) as { PdfPanel: new (...args: unknown[]) => unknown };
  new PdfPanel(
    { toString: () => "file:///a.pdf" },
    { webview: { asWebviewUri: String, onDidReceiveMessage: () => null } },
    { extensionUri: {} },
  );
  const url = "https://example.com/group%2Fproject/C%23?q=a%2Bb%26c";
  await host!.openExternal(url);
  assert.deepEqual(opened, [url]);
});
