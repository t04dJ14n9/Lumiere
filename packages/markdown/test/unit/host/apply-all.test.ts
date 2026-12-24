import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as DocumentsService from "../../../src/host/services/documents";
import type { HostDocument } from "../../../src/shared/host";
import { forgetModules } from "../../support/module-cache";

// The VS Code adapter's edit over several documents, against a stand-in
// WorkspaceEdit that records its replacements.

type Replacement = [string, number, number, string];

function load(applied: Replacement[][]) {
  const vscode = {
    Range: class {
      constructor(
        readonly start: number,
        readonly end: number,
      ) {}
    },
    WorkspaceEdit: class {
      readonly replacements: Replacement[] = [];
      replace(
        uri: string,
        range: { start: number; end: number },
        text: string,
      ) {
        this.replacements.push([uri, range.start, range.end, text]);
      }
    },
    workspace: {
      applyEdit: async (edit: { replacements: Replacement[] }) => {
        applied.push(edit.replacements);
        return true;
      },
    },
  };
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  forgetModules(require, "/src/host/", "/src/shared/");
  try {
    return require("../../../src/host/services/documents.ts") as typeof DocumentsService;
  } finally {
    loader._load = originalLoad;
  }
}

test("several documents change in one workspace edit, at each one's own offsets", async () => {
  const applied: Replacement[][] = [];
  const document = (uri: string, eol: "\n" | "\r\n") =>
    ({ uri, eol, getText: () => ["#a", "#a"].join(eol) }) as HostDocument;
  const natives = {
    native: (given: HostDocument) => ({
      uri: given.uri,
      positionAt: (offset: number) => offset,
    }),
  };
  const documents = load(applied).createHostDocuments(natives as never);
  // Offsets count a line break once; the CRLF file's own count it twice.
  const edits = [{ from: 4, to: 5, insert: "z" }];
  await documents.applyAll([
    { document: document("lf", "\n"), edits },
    { document: document("crlf", "\r\n"), edits },
  ]);
  assert.deepEqual(applied, [
    [
      ["lf", 4, 5, "z"],
      ["crlf", 5, 6, "z"],
    ],
  ]);
});
