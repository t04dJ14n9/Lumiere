import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { configureL10n } from "@workshop/l10n";
import {
  searchHost,
  SEARCH_REFRESH_DELAY_MS,
} from "../../../src/plugins/search/host";
import { protocol } from "../../../src/plugins/search/protocol";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import { provideHostServices, type PanelShell } from "../../../src/shared/host";
import { fakeHost } from "../../support/vscode-fake";
import { rpcPair } from "../../support/rpc-pair";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test("query blocks are told to search again once the index stops resolving, not after every typing pause", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const pair = rpcPair();
  const root = createRoot();
  try {
    const vault = new MemoryVaultIndex({
      root: "file:///vault",
      folderNote: "",
      linkFormat: "shortest",
    });
    root.provide("rpc", pair.host);
    root.provide("vault", vault);
    root.provide("vaults", {} as never);
    provideHostServices(root, fakeHost());
    root.plugin(searchHost, { panel: {} as PanelShell });
    await root.settled();
    let changed = 0;
    pair.client.on(protocol, "changed", () => {
      changed++;
    });
    // Typing in an open note: the index resolves after each pause.
    for (let pause = 0; pause < 5; pause++) {
      vault.notifyResolved();
      mock.timers.tick(SEARCH_REFRESH_DELAY_MS / 2);
    }
    await tick();
    assert.equal(changed, 0);
    mock.timers.tick(SEARCH_REFRESH_DELAY_MS);
    await tick();
    assert.equal(changed, 1);
  } finally {
    mock.timers.reset();
    await root.dispose();
    await pair.dispose();
  }
});

test("a query that does not parse fails in the display language", async () => {
  const pair = rpcPair();
  const root = createRoot();
  configureL10n(
    {
      "Unclosed group": "分组未闭合",
      "{0} at character {1}.": "{0}（第 {1} 个字符）。",
    },
    "zh-cn",
  );
  try {
    root.provide("rpc", pair.host);
    root.provide(
      "vault",
      new MemoryVaultIndex({
        root: "file:///vault",
        folderNote: "",
        linkFormat: "shortest",
      }),
    );
    root.provide("vaults", {} as never);
    provideHostServices(root, fakeHost());
    root.plugin(searchHost, { panel: {} as PanelShell });
    await root.settled();
    await assert.rejects(
      pair.client.call(protocol, "query", {
        query: "(abc",
        source: "file:///vault/Note.md",
      }),
      /分组未闭合（第 5 个字符）。/,
    );
  } finally {
    configureL10n(undefined);
    await root.dispose();
    await pair.dispose();
  }
});

test("opening a property row puts the place at the property's line", async () => {
  const pair = rpcPair();
  const root = createRoot();
  const opened: unknown[] = [];
  try {
    const vault = new MemoryVaultIndex({
      root: "file:///vault",
      folderNote: "",
      linkFormat: "shortest",
    });
    vault.upsertFile({
      uri: "file:///vault/Note.md",
      path: "Note.md",
      mtime: 0,
      size: 1,
    });
    root.provide("rpc", pair.host);
    root.provide("vault", vault);
    root.provide("vaults", {
      text: async () => "---\na: 1\nstatus: done\n---\n",
      open: async (uri: string, options: unknown) => {
        opened.push([uri, options]);
      },
    } as never);
    provideHostServices(root, fakeHost());
    root.plugin(searchHost, { panel: {} as PanelShell });
    await root.settled();
    await pair.client.call(protocol, "open", {
      path: "Note.md",
      property: "status",
      tab: true,
    });
    assert.deepEqual(opened, [
      ["file:///vault/Note.md", { tab: true, offset: 9 }],
    ]);
  } finally {
    await root.dispose();
    await pair.dispose();
  }
});
