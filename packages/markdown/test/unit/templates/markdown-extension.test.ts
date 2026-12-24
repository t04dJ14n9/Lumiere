import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { createRoot } from "@workshop/core";
import { provideHostServices } from "../../../src/shared/host";
import { templatesHost } from "../../../src/plugins/templates/host";
import type * as HostNavigation from "../../../src/host/navigation";
import { fakeHost } from "../../support/vscode-fake";
import { forgetModules } from "../../support/module-cache";

test("Insert Template titles a .markdown note without its extension", async () => {
  let run: () => unknown = () => {};
  const inserted: string[] = [];
  const root = createRoot();
  const base = fakeHost();
  provideHostServices(root, {
    ...base,
    settings: {
      ...base.settings,
      effective: {
        prepare: async () => {},
        get: (key: string, fallback: string) =>
          key === "templates.folder" ? "T" : fallback,
      } as never,
    },
    hostCommands: {
      ...base.hostCommands,
      register: (id, command) => {
        if (id.endsWith("templates.insert")) {
          run = command as () => unknown;
        }
        return () => {};
      },
    },
    hostDocuments: {
      ...base.hostDocuments,
      apply: async (_document, edits) => {
        inserted.push(...edits.map((edit) => edit.insert));
        return true;
      },
    },
    dialogs: {
      ...base.dialogs,
      pick: async (): Promise<never> =>
        ({
          query: "",
          item: { label: "T", value: { uri: "t", path: "T/T.md" } },
        }) as never,
    },
  });
  root.provide("vaults", {
    locate: async () => ({
      vault: {
        index: {
          root: "file:///v",
          files: () => [{ path: "T/T.md", extension: "md", uri: "t" }],
        },
      },
    }),
    text: async () => "# {{title}}",
  } as never);
  root.provide("editors", {
    active: () => ({
      id: "1",
      document: {
        uri: "file:///v/Plan.markdown",
        eol: "\n",
        getText: () => "",
      },
      session: {
        version: 1,
        withAction: (action: () => unknown) => action(),
        flush: async () => {},
      },
      rpc: {
        call: async () => ({ from: 0, to: 0, head: 0, version: 1 }),
      },
    }),
  } as never);
  root.plugin(templatesHost);
  await root.settled();
  await run();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(inserted, ["# Plan"]);
});

test("a link to a missing .markdown note creates that file", async () => {
  const uri = (path: string): object => ({
    scheme: "memory",
    authority: "",
    path,
    fsPath: path,
    toString: () => `memory://${path}`,
    with: (change: { path: string }) => uri(change.path),
  });
  class FileSystemError extends Error {
    code = "FileNotFound";
  }
  const created: string[] = [];
  const vscode = {
    Uri: {
      parse: (raw: string) => uri(new URL(raw).pathname),
      joinPath: (from: { path: string }, ...parts: string[]) =>
        uri([from.path, ...parts].join("/").replace(/\/+/g, "/")),
    },
    FileSystemError,
    FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
    WorkspaceEdit: class {
      createFile(target: { path: string }) {
        created.push(target.path);
      }
    },
    workspace: {
      fs: {
        stat: async () => {
          throw new FileSystemError();
        },
      },
      applyEdit: async () => true,
    },
    env: { uriScheme: "vscode" },
  };
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  forgetModules(require, "/src/host/", "/src/shared/");
  let host: typeof HostNavigation;
  try {
    host = require("../../../src/host/navigation.ts") as typeof HostNavigation;
  } finally {
    loader._load = originalLoad;
  }
  const navigation = host.createNavigation(() => [], {
    prepare: async () => {},
    get: () => undefined,
  } as never);
  await navigation.resolve({
    root: "memory:///v",
    source: "memory:///v/A.md",
    path: "Plan.markdown",
    create: true,
    newNoteFolder: "",
    folderNote: "",
  });
  assert.deepEqual(created, ["/v/Plan.markdown"]);
});
