import type { Cancellation } from "../../shared/rpc/lifecycle";
import { registerNavigation } from "./navigation-host";
import type { Context, Infer, Plugin } from "@workshop/core";
import type {
  NavigationIntent,
  OpenPlace,
  PanelShell,
} from "../../shared/host";
import type { VaultIndex } from "../vault/api";
import type {} from "./api";
import type {} from "../resources/api";
import {
  MAX_UNRESOLVED,
  protocol,
  type request as requestSchema,
} from "./protocol";
import { copiedLink } from "./copied-link";
import {
  externalScheme,
  knownNoteKeys,
  linkParts,
  markdownFallback,
  mayCreateNote,
  namesNote,
  openedVaultTarget,
} from "./target";
import { openExternal } from "../../shared/link-policy";
import { t } from "@workshop/l10n";
export const linksHost: Plugin<{ panel: PanelShell }> = {
  name: "links",
  inject: {
    required: [
      "rpc",
      "dialogs",
      "settings",
      "navigation",
      "vault",
      "resources",
      "workspace",
      "clipboard",
    ],
    optional: ["vaults"],
  },
  apply(ctx, { panel }) {
    registerNavigation(ctx, panel);
    registerUnresolvedLinks(ctx, panel);
    registerKnownNotes(ctx);
    registerCopy(ctx, panel);
    ctx.effect(() =>
      ctx.rpc.handle(protocol, "open", (request, token) =>
        openLink(ctx, panel, request, token),
      ),
    );
  },
};

/**
 * Keep the webview's set of unresolved link paths current: it asks once when
 * it starts, then hears about each change after the vault re-resolves links.
 */
function registerUnresolvedLinks(ctx: Context, panel: PanelShell): void {
  let sent = "";
  const forUri = (uri: string): string[] => {
    try {
      if (!uri.startsWith(ctx.vault.root)) {
        return [];
      }
      return unresolvedPaths(ctx.vault, notePath(ctx.vault.root, uri));
    } catch {
      return [];
    }
  };
  const current = (params: { source?: string } = {}) => {
    const uri = params.source ?? panel.document.uri;
    const paths = forUri(uri);
    if (!params.source) {
      sent = paths.join("\n");
    }
    return paths;
  };
  ctx.effect(() => ctx.rpc.handle(protocol, "unresolved", current));
  ctx.effect(() =>
    ctx.vault.onDidResolve(() => {
      const previous = sent;
      const paths = current({});
      if (sent !== previous) {
        ctx.rpc.notify(protocol, "unresolvedChanged", paths, {
          coalesce: true,
        });
      }
    }),
  );
}

/** The note's unresolved link paths, lower-cased, sorted and de-duplicated. */
function unresolvedPaths(vault: VaultIndex, source: string): string[] {
  const keys = new Set(
    [...vault.unresolvedLinks(source).keys()].map((path) => path.toLowerCase()),
  );
  return [...keys].sort().slice(0, MAX_UNRESOLVED);
}

/**
 * Push vault note lookup keys so the webview can dim brand-new missing links
 * before the open-note overlay re-index lands (Obsidian is near-instant).
 */
function registerKnownNotes(ctx: Context): void {
  let sent: readonly string[] = [];
  const current = () => {
    const keys = knownNoteKeys(ctx.vault);
    sent = keys;
    return keys;
  };
  ctx.effect(() => ctx.rpc.handle(protocol, "knownNotes", current));
  ctx.effect(() =>
    ctx.vault.onDidResolve(() => {
      const previous = sent;
      const keys = current();
      // The same array: the vault's names did not change since it was made.
      if (keys !== previous && !sameKeys(keys, previous)) {
        ctx.rpc.notify(protocol, "knownNotesChanged", keys, { coalesce: true });
      }
    }),
  );
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return (
    a.length === b.length && a.every((key, position) => key === b[position])
  );
}

/**
 * Copy Link writes a new link for the note in view; Copy URL the address as it
 * is. Only the vault index is read, so an embedded note needs no permission.
 */
function registerCopy(ctx: Context, panel: PanelShell): void {
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "copy", async (link) => {
      const note = panel.document;
      const text = link.external
        ? link.href
        : copiedLink(ctx.vault, link, {
            holder: notePath(ctx.vault.root, link.source ?? note.uri),
            note: notePath(ctx.vault.root, note.uri),
            useWikilinks:
              ctx.settings.forNote(note).features?.links?.config
                .useWikilinks !== false,
          });
      await ctx.clipboard.write(text);
      ctx.dialogs.inform(
        link.external
          ? t("URL copied to your clipboard")
          : t("Copied to your clipboard"),
      );
      return true;
    }),
  );
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "copyText", async ({ text }) => {
      await ctx.clipboard.write(text);
      return true;
    }),
  );
}

/** A note's path inside the vault, from its URI. */
function notePath(root: string, uri: string): string {
  const rootPath = decodeURIComponent(new URL(root).pathname).replace(
    /\/$/,
    "",
  );
  return decodeURIComponent(new URL(uri).pathname).slice(rootPath.length + 1);
}

async function openLink(
  ctx: Context,
  panel: PanelShell,
  request: Infer<typeof requestSchema>,
  token: Cancellation,
): Promise<boolean> {
  const navigation = ctx.navigation;
  const intent = navigation.begin();
  const stop = token.onCancel(() => intent.token.cancel());
  try {
    const sourceUri = request.source ?? panel.document.uri;
    if (sourceUri !== panel.document.uri) {
      if (!ctx.resources.authorize) {
        throw new Error("Resource authorization unavailable");
      }
      await ctx.resources.authorize(sourceUri);
    }
    if (intent.token.cancelled || !ctx.isLive) {
      return false;
    }
    const claimed = ctx.bail("links/open", {
      ...request,
      source: sourceUri,
    });
    if (claimed) {
      return claimed;
    }
    // A wikilink is a vault path or alias: a colon is not a URI scheme.
    const scheme = request.wiki ? undefined : externalScheme(request.href);
    if (scheme) {
      const link = {
        scheme,
        href: request.href,
        workspace: ctx.workspace,
      };
      return await openExternal(navigation, link, intent);
    }
    return await openInternal(
      ctx,
      panel,
      { ...request, source: sourceUri },
      intent,
    );
  } finally {
    void stop();
  }
}

async function openInternal(
  ctx: Context,
  panel: PanelShell,
  request: Infer<typeof requestSchema> & { source: string },
  intent: NavigationIntent,
): Promise<boolean> {
  const navigation = ctx.navigation;
  const sourceUri = request.source;
  const { path, fragment } = linkParts(request.href, request.wiki);
  const root = ctx.vault.root;
  const source = notePath(root, sourceUri);
  const { create, isIndexing } = await creation(ctx, request, source);
  let uri = openedVaultTarget(ctx.vault, path, source, request.wiki);
  if (!uri) {
    uri = await navigation.resolve({
      ...markdownFallback(ctx.vault, path, source, request.wiki),
      root,
      intent,
      source: sourceUri,
      path,
      create,
      newNoteFolder: String(
        ctx.settings.forNote(panel.document).features?.links?.config
          .newNoteFolder ?? "",
      ),
      folderNote: String(
        ctx.settings.forNote(panel.document).features?.links?.config
          .folderNote ?? "index.md",
      ),
    });
  }
  if (!uri && isIndexing && liveIntent(ctx, intent)) {
    ctx.dialogs.inform(
      t(
        "VSCodian is still indexing this vault, so it did not create {0}. Try again in a moment.",
        path,
      ),
    );
  }
  if (!uri || !liveIntent(ctx, intent)) {
    return false;
  }
  const place = placeOf(request);
  await navigation.open(root, uri, fragment, place, request.at, intent, {
    preserveFocus: keepsFocus(ctx, panel, place),
    fromLink: true,
    ...(request.text ? { asText: true } : {}),
  });
  return true;
}

/** How long a click waits for the vault's listing before it gives up creating a note. */
const LISTING_LIMIT_MS = 5_000;

/** Whether the note's vault is listed within `LISTING_LIMIT_MS`. */
async function listsInTime(ctx: Context, source: string): Promise<boolean> {
  const vault = await ctx.vaults?.forDocument(source);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), LISTING_LIMIT_MS);
  });
  try {
    const listed = Promise.resolve(vault?.listed()).then(() => true);
    return await Promise.race([listed, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether the click may create the note it names. A file the index has yet to
 * list must not get an empty namesake, so an unknown one waits for the listing.
 */
async function creation(
  ctx: Context,
  request: { href: string; wiki: boolean; source: string; create?: boolean },
  source: string,
): Promise<{ create: boolean; isIndexing: boolean }> {
  const { path } = linkParts(request.href, request.wiki);
  const mayCreate = request.create ? namesNote : mayCreateNote;
  const wanted = {
    create: request.wiki || mayCreate(path),
    isIndexing: false,
  };
  const syntax = request.wiki ? "wikilink" : "markdown";
  if (!wanted.create || ctx.vault.resolveLink(path, source, syntax)) {
    return wanted;
  }
  const isIndexing = !(await listsInTime(ctx, request.source));
  return { create: !isIndexing, isIndexing };
}

/**
 * A new tab or split opens without taking the focus when `focusNewTab` is off;
 * the current tab is the one the reader is already in.
 */
function keepsFocus(
  ctx: Context,
  panel: PanelShell,
  place: OpenPlace,
): boolean {
  return (
    place !== "here" &&
    ctx.settings.forNote(panel.document).features?.links?.config.focusNewTab ===
      false
  );
}

/** Beside, in a tab of its own (Cmd-click), or in the current group. */
function placeOf(request: { side: boolean; tab?: boolean }): OpenPlace {
  if (request.side) {
    return "side";
  }
  return request.tab ? "tab" : "here";
}

function liveIntent(ctx: Context, intent: NavigationIntent): boolean {
  return ctx.isLive && !intent.token.cancelled;
}
