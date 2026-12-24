import test from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "@workshop/core";
import type { Navigation } from "../../../src/shared/host";
import { provideHostServices } from "../../../src/shared/host";
import { outgoingLinksHost } from "../../../src/plugins/outgoingLinks/host";
import { CREATE_COMMAND } from "../../../src/plugins/outgoingLinks/tree";
import type { Vaults } from "../../../src/plugins/vault/api";
import { fakeHost } from "../../support/vscode-fake";

test("creating from Outgoing Links opens a note the listing finds, not a namesake", async () => {
  const commands = new Map<string, (...args: unknown[]) => unknown>();
  const opened: string[] = [];
  let created = 0;
  let isListed = false;
  const root = createRoot();
  const base = fakeHost({
    navigation: {
      resolve: async () => `file:///vault/new-${++created}.md`,
    } as unknown as Navigation,
  });
  provideHostServices(root, {
    ...base,
    hostCommands: {
      ...base.hostCommands,
      register: (id, run) => {
        commands.set(id, run);
        return () => {};
      },
    },
  });
  const vault = {
    index: {
      root: "file:///vault",
      resolveLink: () =>
        isListed ? { uri: "file:///vault/projects/Roadmap.md" } : undefined,
    },
    listed: async () => void (isListed = true),
  };
  root.provide("vaults", {
    locate: async () => ({ vault, path: "a.md" }),
    open: async (uri: string) => void opened.push(uri),
  } as unknown as Vaults);
  root.plugin(outgoingLinksHost);
  await root.settled();

  await commands.get(CREATE_COMMAND)!("file:///vault/a.md", "Roadmap");

  assert.equal(created, 0);
  assert.deepEqual(opened, ["file:///vault/projects/Roadmap.md"]);
});
