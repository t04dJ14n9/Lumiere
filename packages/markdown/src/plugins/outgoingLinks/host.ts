import type { Plugin } from "@workshop/core";
import type {} from "../vault/api";
import type {} from "../../shared/pdf-link-fragments";
import type { HostSettings } from "../../shared/host";
import { missingNoteFile } from "../../shared/link-location";
import {
  CREATE_COMMAND,
  DISABLE_EXTRA_CONTEXT,
  ENABLE_EXTRA_CONTEXT,
  EXTRA_CONTEXT_CONTEXT,
  EXTRA_CONTEXT_SETTING,
  NEXT_SORT,
  OPEN_COMMAND,
  OutgoingLinksTree,
  SORT_ALPHABETICAL_CONTEXT,
  SORT_ALPHABETICAL_REVERSE_CONTEXT,
  SORT_BY_ALPHABETICAL,
  SORT_BY_ALPHABETICAL_REVERSE,
  SORT_BY_DOCUMENT,
  SORT_BY_MODIFIED,
  SORT_BY_MODIFIED_REVERSE,
  SORT_DOCUMENT_CONTEXT,
  SORT_MODIFIED_CONTEXT,
  SORT_MODIFIED_REVERSE_CONTEXT,
  SORT_SETTING,
  VIEW_ID,
  parseSortOrder,
  type OutgoingSortOrder,
} from "./tree";
import { t } from "@workshop/l10n";

const REFRESH_DELAY_MS = 300;

function wantsExtraContext(settings: HostSettings): boolean {
  return settings.get<boolean>(EXTRA_CONTEXT_SETTING, false);
}

type OutgoingCtx = Parameters<NonNullable<Plugin["apply"]>>[0];

/** Opens the note an unresolved link names, creating it if there is none. */
async function createLinkedNote(
  ctx: OutgoingCtx,
  sourceUri: string,
  linkpath: string,
): Promise<void> {
  const located = await ctx.vaults.locate(sourceUri);
  if (!located) {
    return;
  }
  // A note the listing has yet to reach must not get an empty namesake.
  await located.vault.listed();
  const existing = located.vault.index.resolveLink(linkpath, located.path);
  const uri =
    existing?.uri ??
    (await ctx.navigation.resolve({
      root: located.vault.index.root,
      source: sourceUri,
      path: missingNoteFile(linkpath),
      create: true,
      folderNote: "",
    }));
  if (uri) {
    await ctx.vaults.open(uri);
  }
}

/** A row opens at a mention's offset, or at its link's `#…` part. */
function openAt(at: unknown): { offset?: number; fragment?: string } {
  if (typeof at === "string") {
    return { fragment: at };
  }
  return at === undefined ? {} : { offset: Number(at) };
}

function wireRefresh(
  ctx: OutgoingCtx,
  source: OutgoingLinksTree,
  tree: ReturnType<OutgoingCtx["views"]["tree"]>,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = async () => {
    void syncOutgoingSortContext(ctx).catch(() => undefined);
    void Promise.resolve(
      ctx.hostCommands.execute(
        "setContext",
        EXTRA_CONTEXT_CONTEXT,
        wantsExtraContext(ctx.settings),
      ) as unknown,
    ).catch(() => undefined);
    await source.setNote(ctx.activeEditor.note());
    tree.setMessage(
      source.hasNote ? undefined : t("Open a note to see its forward links."),
    );
    tree.refresh();
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void refresh(), REFRESH_DELAY_MS);
  };
  ctx.effect(() => () => clearTimeout(timer));
  ctx.effect(() => ctx.activeEditor.onNoteChanged(schedule));
  ctx.effect(() => ctx.settings.onChange(schedule));
  ctx.effect(() => ctx.on("vault/resolved", schedule));
  // A file created, deleted or renamed can leave nothing to parse, and so no
  // `vault/resolved`.
  ctx.effect(() =>
    ctx.on("vault/changed", (_root, change) => {
      if (change.type !== "modify") {
        schedule();
      }
    }),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(OPEN_COMMAND, (uri, at) =>
      ctx.vaults.open(String(uri), { ...openAt(at), fromLink: true }),
    ),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(CREATE_COMMAND, (sourceUri, linkpath) =>
      createLinkedNote(ctx, String(sourceUri), String(linkpath)),
    ),
  );
  return { refresh, schedule };
}

function wireSortMenus(ctx: OutgoingCtx, schedule: () => void) {
  const setSort = async (order: OutgoingSortOrder) => {
    await ctx.settings.access.update(SORT_SETTING, order);
    await syncOutgoingSortContext(ctx);
    schedule();
  };
  ctx.effect(() =>
    ctx.hostCommands.register(SORT_BY_DOCUMENT, () =>
      setSort(NEXT_SORT.document),
    ),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(SORT_BY_ALPHABETICAL, () =>
      setSort(NEXT_SORT.alphabetical),
    ),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(SORT_BY_ALPHABETICAL_REVERSE, () =>
      setSort(NEXT_SORT.alphabeticalReverse),
    ),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(SORT_BY_MODIFIED, () =>
      setSort(NEXT_SORT.byModifiedTime),
    ),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(SORT_BY_MODIFIED_REVERSE, () =>
      setSort(NEXT_SORT.byModifiedTimeReverse),
    ),
  );
  ctx.effect(() => () => {
    void (async () => {
      for (const key of [
        SORT_DOCUMENT_CONTEXT,
        SORT_ALPHABETICAL_CONTEXT,
        SORT_ALPHABETICAL_REVERSE_CONTEXT,
        SORT_MODIFIED_CONTEXT,
        SORT_MODIFIED_REVERSE_CONTEXT,
      ]) {
        await ctx.hostCommands.execute("setContext", key, undefined);
      }
    })().catch(() => undefined);
  });
  void syncOutgoingSortContext(ctx).catch(() => undefined);
}

function seedExtraContext(ctx: OutgoingCtx): void {
  void Promise.resolve(
    ctx.hostCommands.execute(
      "setContext",
      EXTRA_CONTEXT_CONTEXT,
      wantsExtraContext(ctx.settings),
    ) as unknown,
  ).catch(() => undefined);
}

function clearExtraContext(ctx: OutgoingCtx): void {
  try {
    const done = ctx.hostCommands.execute(
      "setContext",
      EXTRA_CONTEXT_CONTEXT,
      undefined,
    ) as unknown;
    if (done && typeof (done as Promise<void>).then === "function") {
      void Promise.resolve(done).catch(() => undefined);
    }
  } catch {
    // ignore teardown races
  }
}

function wireExtraContext(ctx: OutgoingCtx, refresh: () => Promise<void>) {
  const setExtraContext = async (enabled: boolean) => {
    await ctx.settings.access.update(EXTRA_CONTEXT_SETTING, enabled);
    await ctx.hostCommands.execute(
      "setContext",
      EXTRA_CONTEXT_CONTEXT,
      enabled,
    );
    await refresh();
  };
  ctx.effect(() =>
    ctx.hostCommands.register(ENABLE_EXTRA_CONTEXT, () =>
      setExtraContext(true),
    ),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(DISABLE_EXTRA_CONTEXT, () =>
      setExtraContext(false),
    ),
  );
  seedExtraContext(ctx);
  ctx.effect(() => () => clearExtraContext(ctx));
}

/** The Outgoing Links view, following the active note. */
export const outgoingLinksHost: Plugin = {
  name: "outgoingLinks",
  inject: {
    required: [
      "vaults",
      "hostCommands",
      "views",
      "activeEditor",
      "settings",
      "navigation",
    ],
    optional: ["pdfLinkFragments"],
  },
  apply(ctx) {
    const sortOrder = (): OutgoingSortOrder =>
      parseSortOrder(ctx.settings.get(SORT_SETTING, "document"));
    const source = new OutgoingLinksTree(
      ctx.vaults,
      sortOrder,
      () => wantsExtraContext(ctx.settings),
      ctx.pdfLinkFragments,
    );
    const tree = ctx.views.tree(VIEW_ID, source, { publishReady: true });
    source.onUnlinkedCounted = () => tree.refresh();
    ctx.effect(() => () => tree.dispose());
    const { refresh, schedule } = wireRefresh(ctx, source, tree);
    wireSortMenus(ctx, schedule);
    wireExtraContext(ctx, refresh);
    void refresh();
  },
};

async function syncOutgoingSortContext(ctx: {
  settings: { get(key: string, fallback: unknown): unknown };
  hostCommands: {
    execute(command: string, ...args: unknown[]): Promise<unknown>;
  };
}): Promise<void> {
  const order = parseSortOrder(ctx.settings.get(SORT_SETTING, "document"));
  await ctx.hostCommands.execute(
    "setContext",
    SORT_DOCUMENT_CONTEXT,
    order === "document",
  );
  await ctx.hostCommands.execute(
    "setContext",
    SORT_ALPHABETICAL_CONTEXT,
    order === "alphabetical",
  );
  await ctx.hostCommands.execute(
    "setContext",
    SORT_ALPHABETICAL_REVERSE_CONTEXT,
    order === "alphabeticalReverse",
  );
  await ctx.hostCommands.execute(
    "setContext",
    SORT_MODIFIED_CONTEXT,
    order === "byModifiedTime",
  );
  await ctx.hostCommands.execute(
    "setContext",
    SORT_MODIFIED_REVERSE_CONTEXT,
    order === "byModifiedTimeReverse",
  );
}
