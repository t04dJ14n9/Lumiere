import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import { linksHost } from "../../../src/plugins/links/host";
import { protocol } from "../../../src/plugins/links/protocol";
import { provideHostServices, type PanelShell } from "../../../src/shared/host";
import { rpcPair } from "../../support/rpc-pair";
import { fakeHost } from "../../support/vscode-fake";

test("Create This Note makes a note at a path with folders, a click does not", async () => {
  const wanted: [string, boolean][] = [];
  const root = createRoot();
  const pair = rpcPair();
  root.provide("rpc", pair.host);
  root.provide("vault", {
    root: "file:///vault",
    onDidResolve: () => () => {},
    resolveLink: () => undefined,
  } as never);
  root.provide("resources", {} as never);
  provideHostServices(
    root,
    fakeHost({
      navigation: {
        resolve: (async ({
          path,
          create,
        }: {
          path: string;
          create: boolean;
        }) => {
          wanted.push([path, create]);
          return undefined;
        }) as never,
      },
    }),
  );
  root.plugin(linksHost, {
    panel: {
      document: { uri: "file:///vault/note.md" },
    } as unknown as PanelShell,
  });
  await root.settled();
  const open = (href: string, create?: true) =>
    pair.client.call(protocol, "open", {
      href,
      wiki: false,
      side: false,
      ...(create ? { create } : {}),
    });
  await open("Folder/New.md");
  await open("Folder/New.md", true);
  await open("./New", true);
  // Still nothing but a note.
  await open("Folder/gone.png", true);
  assert.deepEqual(wanted, [
    ["Folder/New.md", false],
    ["Folder/New.md", true],
    ["./New", true],
    ["Folder/gone.png", false],
  ]);
  await root.dispose();
  await pair.dispose();
});
