import type { Disposer } from "@workshop/core";
import { contributionId } from "../../shared/setting-schema";
import { applyFileEdit } from "./file-edits";
import { openPropertyLink } from "./file-links";
import type { FilePropertiesPage } from "./file-page";
import { propertyEditOf, protocol } from "./file-protocol";
import { vaultPropertyNames } from "./property-names";

/** What the File Properties page may ask of the host. */
export function registerFileRequests(page: FilePropertiesPage): Disposer[] {
  const { endpoint, services } = page;
  return [
    endpoint.handle(protocol, "ready", () => page.ready()),
    endpoint.handle(protocol, "edit", (request) =>
      page.serially(() => applyEdit(page, request)),
    ),
    endpoint.handle(protocol, "names", async ({ token }) => {
      const uri = page.notes.get(token);
      if (!uri) {
        return [];
      }
      const { index } = await services.vaults.forDocument(uri);
      const types = await (await page.vaultTypes())?.read();
      return vaultPropertyNames(
        index.files().map((file) => index.metadata(file.path)?.frontmatter),
        types ?? {},
      )
        .filter((name) => name.length <= 255)
        .slice(0, 50_000);
    }),
    endpoint.handle(protocol, "setType", async ({ token, key, kind }) => {
      const types = page.shown?.token === token && (await page.vaultTypes());
      if (!types) {
        throw new Error("The note changed before its type was set");
      }
      return types.set(key, kind ?? null);
    }),
    endpoint.handle(protocol, "action", ({ token, action }) =>
      page.serially(() => runAction(page, token, action)),
    ),
    endpoint.handle(protocol, "focusNote", async () => {
      await services.hostCommands.execute(
        "workbench.action.focusActiveEditorGroup",
      );
      return true;
    }),
    endpoint.handle(protocol, "openLink", ({ token, ...link }) => {
      const uri = page.notes.get(token);
      return uri ? openPropertyLink(services, uri, link) : false;
    }),
    endpoint.handle(protocol, "copy", async ({ text }) => {
      await services.clipboard.write(text);
      return true;
    }),
    endpoint.handle(protocol, "readClipboard", () => services.clipboard.read()),
  ];
}

/**
 * One of the page's edits, to the note it names. That note may no longer be
 * in front: a draft committed as its tab closes still belongs to it.
 */
async function applyEdit(
  page: FilePropertiesPage,
  request: {
    token: number;
    expected: string;
    operation: Parameters<typeof propertyEditOf>[0];
    displayed: string[];
  },
): Promise<{ applied: boolean; header: string }> {
  const uri = page.notes.get(request.token);
  const operation = propertyEditOf(request.operation);
  if (!uri || !operation) {
    return { applied: false, header: request.expected };
  }
  const document = await page.services.hostDocuments.open(uri);
  return applyFileEdit({
    documents: page.services.hostDocuments,
    document,
    expected: request.expected,
    operation,
    displayed: request.displayed,
    beforeApply: (header) => page.expectHeader(request.token, header),
  });
}

/**
 * Save, undo or redo the note. A save is the document's own; undo and redo
 * run in the note's editor, which takes the focus to do it: VS Code's undo
 * acts on the focused editor, and with the view focused it would undo the
 * view's own input.
 */
async function runAction(
  page: FilePropertiesPage,
  token: number,
  action: "save" | "undo" | "redo",
): Promise<boolean> {
  const uri = page.notes.get(token);
  if (!uri || page.shown?.token !== token) {
    return false;
  }
  const { hostDocuments, hostCommands, editors } = page.services;
  if (action === "save") {
    page.savingFromPage = true;
    try {
      return await (await hostDocuments.open(uri)).save();
    } finally {
      page.savingFromPage = false;
    }
  }
  await hostCommands.execute("workbench.action.focusActiveEditorGroup");
  const lumiere = editors
    ?.all()
    .find((panel) => panel.document.uri === uri && panel.active());
  await hostCommands.execute(lumiere ? contributionId(action) : action);
  return true;
}
