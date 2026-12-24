/**
 * Attachments host half: each note page asks to save bytes (or import a URL)
 * into the vault attachment folder; this side writes the file and returns the
 * embed string. Remote / file:// loads happen here — webview CSP has no https.
 *
 * Explorer drops without Shift never reach the webview (VS Code disables
 * pointer events on the iframe unless Shift). Those drops open a pinned tab
 * (EditorDropTarget sets pinned:true); the VS Code adapter reclaim hook
 * (`customEditors.registerExplorerAttachmentReclaim`) converts matching
 * pinned media tabs back into timestamp attachments. Preview (single-click)
 * opens are left alone.
 */
import type { Context, Plugin, PluginHandle } from "@workshop/core";
import {
  decodeBase64,
  insertEmbed,
  linkToFile,
  loadAttachmentSource,
  saveAttachment,
} from "../../attachments";
import type { EditorPanel } from "../editor/api";
import type {} from "../vault/api";
import { mediaKind } from "../../shared/media-kinds";
import { extensionOf, lookupKey } from "../../shared/vault-path";
import { relativeFilePath } from "../../shared/workspace-path";
import { registerDeleteUnlinked } from "./delete-unlinked";
import {
  noVaultMessage,
  registerDownloadAttachments,
} from "./download-command";
import { hostFetch } from "./host-fetch";
import { containedReader } from "./local-source";
import { MAX_ATTACHMENT_BYTES, protocol } from "./protocol";
import { attachmentTarget } from "./target";
import { t } from "@workshop/l10n";

type SaveResult = {
  ok: boolean;
  embed?: string;
};

export const attachmentsHost: Plugin = {
  name: "attachments",
  inject: {
    required: [
      "editors",
      "vaults",
      "workspace",
      "settings",
      "dialogs",
      "hostDocuments",
      "hostCommands",
      "customEditors",
    ],
  },
  apply(ctx) {
    answerNotePages(ctx);
    reclaimExplorerOpens(ctx);
    registerDownloadAttachments(ctx);
    registerDeleteUnlinked(ctx);
  },
};

function answerNotePages(ctx: Context): void {
  const pages = new Map<string, PluginHandle>();
  const bind = (panel: EditorPanel) => {
    const fiber = ctx.plugin({
      name: `attachments:${panel.id}`,
      apply(owned) {
        owned.effect(() =>
          panel.rpc.handle(protocol, "save", (params) =>
            saveForPanel(ctx, panel, params),
          ),
        );
        owned.effect(() =>
          panel.rpc.handle(protocol, "importUrl", (params) =>
            importUrlForPage(ctx, panel, params.url),
          ),
        );
        owned.effect(() =>
          panel.rpc.on(protocol, "refused", ({ name, reason }) =>
            ctx.dialogs.error(refusalMessage(name, reason)),
          ),
        );
      },
    });
    pages.set(panel.id, fiber);
  };
  ctx.on("editor/opened", (opened) => {
    const panel = ctx.editors.all().find((item) => item.id === opened.id);
    if (panel) {
      bind(panel);
    }
  });
  ctx.on("editor/closed", (closed) => {
    void pages.get(closed.id)?.dispose();
    pages.delete(closed.id);
  });
  for (const panel of ctx.editors.all()) {
    bind(panel);
  }
}

/**
 * Explorer drop reclaim: convert matching pinned media tabs into attachments
 * on the prior VSCodian note.
 */
function reclaimExplorerOpens(ctx: Context): void {
  ctx.effect(() =>
    ctx.customEditors.registerExplorerAttachmentReclaim({
      isLinked: async (noteUri, fileUri) => {
        const note = await ctx.vaults.locate(noteUri);
        const file = await ctx.vaults.locate(fileUri);
        return (
          note !== undefined &&
          file?.vault === note.vault &&
          note.vault.index.resolvedLinks(note.path).has(file.path)
        );
      },
      reclaim: async ({ resourceUri, column, vscodianUri }) => {
        const panel = ctx.editors
          .all()
          .find(
            (item) =>
              item.document.uri === vscodianUri && item.column === column,
          );
        if (!panel) {
          return;
        }
        panel.reveal();
        const saved = await importUrlForPanel(ctx, panel, resourceUri);
        if (!saved.ok || !saved.embed) {
          return;
        }
        const snapshot = await ctx.editors
          .capture(panel.id)
          .catch(() => undefined);
        const edit = insertEmbed(
          panel.document.getText(),
          snapshot?.state.head,
          saved.embed,
        );
        await ctx.hostDocuments.apply(panel.document, [edit]);
      },
    }),
  );
}

async function saveForPanel(
  ctx: Context,
  panel: EditorPanel,
  params: { bytesBase64: string; ext: string },
): Promise<SaveResult> {
  const bytes = decodeBase64(params.bytesBase64);
  if (!bytes) {
    return fail(ctx, t("Could not read the image data."));
  }
  return writeAttachment(ctx, panel, bytes, params.ext);
}

/**
 * A note page's import: an image from the web is downloaded only in a
 * trusted workspace, as other plugins reach the network only there; a
 * `file:` image inside the workspace is still copied.
 */
async function importUrlForPage(
  ctx: Context,
  panel: EditorPanel,
  url: string,
): Promise<SaveResult> {
  if (/^https?:/i.test(url) && !ctx.workspace.isTrusted()) {
    return fail(
      ctx,
      t("Images from the web are downloaded only in a trusted workspace."),
    );
  }
  return importUrlForPanel(ctx, panel, url, { imagesOnly: true });
}

async function importUrlForPanel(
  ctx: Context,
  panel: EditorPanel,
  url: string,
  { imagesOnly = false } = {},
): Promise<SaveResult> {
  const linked = await linkInVault(ctx, panel, url);
  if (linked) {
    return linked;
  }
  const loaded = await loadAttachmentSource(url, {
    imagesOnly,
    fetch: hostFetch,
    // A URL the page named is read only from inside the workspace; one the
    // reader opened in VS Code (Add to Note) may be anywhere.
    readFile: imagesOnly
      ? containedReader(ctx, panel.document.uri)
      : async (uri) => {
          try {
            return await ctx.workspace.read(uri);
          } catch {
            return undefined;
          }
        },
  });
  if (!loaded) {
    return fail(ctx, t("Could not download or read that image."));
  }
  return writeAttachment(ctx, panel, loaded.bytes, loaded.ext);
}

/**
 * The link to `url` when it names a file of the note's vault, which is then
 * not copied. Nothing is read, so the untrusted page may name any of them.
 */
async function linkInVault(
  ctx: Context,
  panel: EditorPanel,
  url: string,
): Promise<SaveResult | undefined> {
  const target = await attachmentTarget(ctx, panel);
  if (!target) {
    return undefined;
  }
  // A remote window's drag names the host's files `vscode-remote:`.
  const file = /^vscode-remote:/i.test(url)
    ? `file://${new URL(url).pathname}`
    : url;
  const path = relativeFilePath(file, target.root);
  const paths = target.vaultPaths ?? [];
  if (path === undefined || !paths.includes(path)) {
    return undefined;
  }
  // An image with `#` in its path is not rendered as one: copy it instead.
  if (path.includes("#") && mediaKind(extensionOf(path)) === "image") {
    return undefined;
  }
  const isNameUnique = !paths.some(
    (other) => other !== path && lookupKey(other) === lookupKey(path),
  );
  return { ok: true, embed: linkToFile({ ...target, path, isNameUnique }) };
}

async function writeAttachment(
  ctx: Context,
  panel: EditorPanel,
  bytes: Uint8Array,
  ext: string,
): Promise<SaveResult> {
  const target = await attachmentTarget(ctx, panel);
  if (!target) {
    return fail(ctx, noVaultMessage());
  }
  try {
    const saved = await saveAttachment({ ...target, ext, bytes });
    if (!saved) {
      return fail(ctx, t("Could not save the attachment."));
    }
    return { ok: true, embed: saved.embed };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : t("Could not save the attachment.");
    return fail(ctx, message);
  }
}

/** Why a page did not send a dropped or pasted file, in the reader's words. */
export function refusalMessage(
  name: string,
  reason: "tooLarge" | "unreadable",
): string {
  const megabytes = MAX_ATTACHMENT_BYTES / 1_000_000;
  return reason === "tooLarge"
    ? t(
        "“{0}” is larger than {1} MB, so it was not added to the note.",
        name,
        megabytes,
      )
    : t("“{0}” could not be read, so it was not added to the note.", name);
}

function fail(ctx: Context, error: string): SaveResult {
  ctx.dialogs.error(error);
  return { ok: false };
}
