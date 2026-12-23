import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { attachmentsHost } from "../../../src/plugins/attachments/host";
import { provideHostServices } from "../../../src/shared/host";
import { fakeHost } from "../../support/vscode-fake";
import { memoryVaults } from "../views/fakes";

const ROOT = "file:///vault";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);

type Handler = (params: {
  url: string;
}) => Promise<{ ok: boolean; embed?: string }>;

async function notePage() {
  const handlers = new Map<string, Handler>();
  const errors: string[] = [];
  const root = createRoot();
  provideHostServices(
    root,
    fakeHost({
      dialogs: { error: (message) => errors.push(message) },
      // Enough to copy a file: a PNG to read, and somewhere to write it.
      workspace: {
        read: async () => PNG,
        files: {
          list: async () => [],
          mkdir: async () => {},
          createBytes: async () => true,
          isSymbolicLink: async () => false,
        } as never,
      },
    }),
  );
  const panel = {
    id: "panel-1",
    document: { uri: `${ROOT}/A.md` },
    rpc: {
      handle(_protocol: unknown, method: string, run: Handler) {
        handlers.set(method, run);
        return () => handlers.delete(method);
      },
      on: () => () => {},
    },
  };
  const files = {
    "A.md": "",
    "sub/My Note.md": "",
    "attachments/diagram.png": "",
    "paper.pdf": "",
    "C# notes.md": "",
    "[draft].md": "",
    "a|b.png": "",
    "talk #1.mp3": "",
    "x#2.png": "",
  };
  root.provide("vaults", memoryVaults(files, ROOT).vaults);
  root.provide("editors", {
    all: () => [panel],
    active: () => panel,
  } as never);
  root.plugin(attachmentsHost);
  await root.settled();
  return {
    drop: (url: string) => handlers.get("importUrl")!({ url }),
    errors,
    dispose: () => root.dispose(),
  };
}

test("a file already in the vault is linked, not copied", async () => {
  const page = await notePage();
  for (const [url, embed] of [
    [`${ROOT}/attachments/diagram.png`, "![[diagram.png]]"],
    [`${ROOT}/sub/My%20Note.md`, "[[My Note]]"],
    [`${ROOT}/paper.pdf`, "![[paper.pdf]]"],
    // A remote window's drag names the same files by its own scheme.
    ["vscode-remote://ssh-remote%2Bhost/vault/sub/My%20Note.md", "[[My Note]]"],
  ] as const) {
    const result = await page.drop(url);
    assert.equal(result.embed, embed, url);
  }
  assert.deepEqual(page.errors, []);
  await page.dispose();
});

test("a name a wikilink cannot hold is linked in Markdown", async () => {
  const page = await notePage();
  for (const [name, embed] of [
    ["C%23%20notes.md", "[C# notes](C%23%20notes.md)"],
    ["%5Bdraft%5D.md", "[\\[draft\\]](%5Bdraft%5D.md)"],
    ["a%7Cb.png", "![](a%7Cb.png)"],
    ["talk%20%231.mp3", "![](talk%20%231.mp3)"],
  ] as const) {
    assert.equal((await page.drop(`${ROOT}/${name}`)).embed, embed, name);
  }
  await page.dispose();
});

test("an image with # in its path is copied under a name that renders", async () => {
  const page = await notePage();
  const result = await page.drop(`${ROOT}/x%232.png`);
  assert.match(result.embed ?? "", /^!\[\[[\d .-]+\.png\]\]$/u);
  await page.dispose();
});
