import type { Cancellation } from "../../shared/rpc/lifecycle";
import { registerNavigation } from "./navigation-host";
import type { Context, Infer, Plugin } from "@workshop/core";
import type {
  Navigation,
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
import {
  externalScheme,
  knownNoteKeys,
  linkParts,
  mayCreateNote,
  openedVaultTarget,
  opensEditorPath,
} from "./target";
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
    ],
  },
  apply(ctx, { panel }) {
    registerNavigation(ctx, panel);
    registerUnresolvedLinks(ctx, panel);
    registerKnownNotes(ctx);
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
  let sent = "";
  const current = () => {
    const keys = knownNoteKeys(ctx.vault);
    sent = keys.join("\n");
    return keys;
  };
  ctx.effect(() => ctx.rpc.handle(protocol, "knownNotes", current));
  ctx.effect(() =>
    ctx.vault.onDidResolve(() => {
      const previous = sent;
      const keys = current();
      if (sent !== previous) {
        ctx.rpc.notify(protocol, "knownNotesChanged", keys, { coalesce: true });
      }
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
  const intent = navigation.begin?.();
  const stop = token.onCancel(() => intent?.token.cancel());
  try {
    const sourceUri = request.source ?? panel.document.uri;
    if (sourceUri !== panel.document.uri) {
      if (!ctx.resources.authorize) {
        throw new Error("Resource authorization unavailable");
      }
      await ctx.resources.authorize(sourceUri);
    }
    if (intent?.token.cancelled || !ctx.isLive) {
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
        trusted: ctx.workspace.isTrusted(),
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
  intent?: NavigationIntent,
): Promise<boolean> {
  const navigation = ctx.navigation;
  const sourceUri = request.source;
  const { path, fragment } = linkParts(request.href, request.wiki);
  const root = ctx.vault.root;
  const source = notePath(root, sourceUri);
  let uri = openedVaultTarget(ctx.vault, path, source, request.wiki);
  if (!uri) {
    uri = await navigation.resolve({
      root,
      ...(intent ? { intent } : {}),
      source: sourceUri,
      path,
      create: request.wiki || mayCreateNote(path),
      newNoteFolder: String(
        ctx.settings.forNote(panel.document).features?.links?.config
          .newNoteFolder ?? "",
      ),
      folderNote: String(
        ctx.settings.forNote(panel.document).features?.links?.config
          .folderNote ?? "",
      ),
    });
  }
  if (!uri || !liveIntent(ctx, intent)) {
    return false;
  }
  const place = placeOf(request);
  await navigation.open(root, uri, fragment, place, request.at, intent, {
    preserveFocus: keepsFocus(ctx, panel, place),
    ...(request.text ? { asText: true } : {}),
  });
  return true;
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

async function openExternal(
  navigation: Navigation,
  link: { scheme: string; href: string; trusted: boolean },
  intent?: NavigationIntent,
): Promise<boolean> {
  const { scheme, href } = link;
  if (
    ["javascript", "data", "command", "file"].includes(scheme) ||
    opensEditorPath(href, navigation.scheme)
  ) {
    throw new Error("Unsafe link scheme");
  }
  // The editor's own links (`vscode://extension.id/...`) reach other
  // extensions' URI handlers: they open without asking only where the
  // reader trusts the workspace the note came from.
  const isWebOrMail = ["http", "https", "mailto"].includes(scheme);
  const isOwnApp = scheme === navigation.scheme && link.trusted;
  if (
    !isWebOrMail &&
    !isOwnApp &&
    !(await navigation.confirm(t("Open {0} application link?", scheme)))
  ) {
    return false;
  }
  if (intent?.token.cancelled) {
    return false;
  }
  return navigation.external(href);
}

function liveIntent(ctx: Context, intent?: NavigationIntent): boolean {
  return ctx.isLive && !intent?.token.cancelled;
}
