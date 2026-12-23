import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "@workshop/core";
import { scratchHost } from "../../../src/plugins/scratch/host";
import { provideHostServices } from "../../../src/shared/host";
import { contributionId } from "../../../src/shared/setting-schema";
import { fakeHost } from "../../support/vscode-fake";

test("New Scratch Note reads the folder setting of the folder it writes to", async () => {
  const resources: (string | undefined)[] = [];
  const commands = new Map<string, (...args: unknown[]) => unknown>();
  const host = fakeHost({
    workspace: { folders: () => ["file:///one", "file:///two"] },
    settings: {
      get: <T>(key: string, fallback: T, resource?: string): T => {
        if (key === "scratch.folder") {
          resources.push(resource);
        }
        return fallback;
      },
    },
    hostCommands: {
      register: (id, run) => {
        commands.set(id, run);
        return () => void commands.delete(id);
      },
    },
    dialogs: { input: async () => "Idea" },
  });
  const root = createRoot();
  provideHostServices(root, host);
  root.plugin(scratchHost);
  await root.settled();
  await commands.get(contributionId("scratch.new"))!();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(resources, ["file:///one"]);
  await root.dispose();
});
