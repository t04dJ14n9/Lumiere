import type { Plugin } from "@workshop/core";
import type {} from "../vault/api";
import type {} from "../../shared/pdf-link-fragments";
import type { ActiveEditor, HostSettings } from "../../shared/host";
import { MARKDOWN_EDITOR } from "../../shared/editor-provider";
import {
  BacklinksTree,
  DISABLE_EXTRA_CONTEXT,
  ENABLE_EXTRA_CONTEXT,
  EXTRA_CONTEXT_CONTEXT,
  EXTRA_CONTEXT_SETTING,
  NEXT_SORT,
  OPEN_COMMAND,
  SORT_ALPHABETICAL_CONTEXT,
  SORT_ALPHABETICAL_REVERSE_CONTEXT,
  SORT_BY_ALPHABETICAL,
  SORT_BY_ALPHABETICAL_REVERSE,
  SORT_BY_MODIFIED,
  SORT_BY_MODIFIED_REVERSE,
  SORT_MODIFIED_CONTEXT,
  SORT_MODIFIED_REVERSE_CONTEXT,
  SORT_SETTING,
  VIEW_ID,
  parseSortOrder,
  type BacklinkSortOrder,
  type BacklinkTarget,
} from "./tree";
import { t } from "@workshop/l10n";

/** Refreshes wait for a burst of file events to end. */
const REFRESH_DELAY_MS = 300;

function wantsExtraContext(settings: HostSettings): boolean {
  return settings.get<boolean>(EXTRA_CONTEXT_SETTING, false);
}

type BacklinksCtx = Parameters<NonNullable<Plugin["apply"]>>[0];

/** The note in front, else the PDF in front. */
function activeTarget(editor: ActiveEditor): {
  uri: string | undefined;
  kind: BacklinkTarget;
} {
  const note = editor.note();
  return note === undefined
    ? { uri: editor.pdf(), kind: "pdf" }
    : { uri: note, kind: "note" };
}

/**
 * The count of links to a note, or of notes that link to a PDF. A note's shows only
 * beside VSCodian's editor, as the view does, not beside a text editor of it;
 * a PDF has no text editor, so its count shows beside any tab of it.
 */
function showCount(
  ctx: BacklinksCtx,
  status: ReturnType<BacklinksCtx["views"]["status"]>,
  source: BacklinksTree,
): void {
  const isShown =
    source.targetKind === "pdf" ||
    ctx.activeEditor.customEditorViewType() === MARKDOWN_EDITOR.viewType;
  if (!source.hasTarget || !isShown) {
    status.hide();
    return;
  }
  const count = source.linkedCount();
  status.show(
    count === 1 ? t("{0} backlink", count) : t("{0} backlinks", count),
    source.targetKind === "pdf"
      ? t("Notes that link to this PDF")
      : t("Links to this note"),
    "vscodian.markdown.backlinks.focus",
  );
}

function wireRefresh(
  ctx: BacklinksCtx,
  source: BacklinksTree,
  tree: ReturnType<BacklinksCtx["views"]["tree"]>,
  status: ReturnType<BacklinksCtx["views"]["status"]>,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = async () => {
    void syncBacklinksSortContext(ctx).catch(() => undefined);
    void Promise.resolve(
      ctx.hostCommands.execute(
        "setContext",
        EXTRA_CONTEXT_CONTEXT,
        wantsExtraContext(ctx.settings),
      ) as unknown,
    ).catch(() => undefined);
    const { uri, kind } = activeTarget(ctx.activeEditor);
    await source.setTarget(uri, kind);
    tree.setMessage(
      source.hasTarget
        ? undefined
        : t("Open a note or PDF to see its backlinks."),
    );
    tree.refresh();
    showCount(ctx, status, source);
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void refresh(), REFRESH_DELAY_MS);
  };
  ctx.effect(() => () => clearTimeout(timer));
  ctx.effect(() => ctx.activeEditor.onNoteChanged(schedule));
  ctx.effect(() => ctx.settings.onChange(schedule));
  ctx.effect(() => ctx.on("vault/resolved", schedule));
  // A file deleted or renamed can leave nothing to parse, and so no
  // `vault/resolved`.
  ctx.effect(() =>
    ctx.on("vault/changed", (_root, change) => {
      if (change.type !== "modify") {
        schedule();
      }
    }),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(OPEN_COMMAND, (uri, offset) =>
      ctx.vaults.open(
        String(uri),
        offset === undefined ? {} : { offset: Number(offset) },
      ),
    ),
  );
  return { refresh, schedule };
}

function wireSortMenus(ctx: BacklinksCtx, schedule: () => void) {
  const setSort = async (order: BacklinkSortOrder) => {
    await ctx.settings.access.update(SORT_SETTING, order);
    await syncBacklinksSortContext(ctx);
    schedule();
  };
  // Checked sort label cycles to the next Obsidian sort order.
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
        SORT_ALPHABETICAL_CONTEXT,
        SORT_ALPHABETICAL_REVERSE_CONTEXT,
        SORT_MODIFIED_CONTEXT,
        SORT_MODIFIED_REVERSE_CONTEXT,
      ]) {
        await ctx.hostCommands.execute("setContext", key, undefined);
      }
    })().catch(() => undefined);
  });
  void syncBacklinksSortContext(ctx).catch(() => undefined);
}

function seedExtraContext(ctx: BacklinksCtx): void {
  void Promise.resolve(
    ctx.hostCommands.execute(
      "setContext",
      EXTRA_CONTEXT_CONTEXT,
      wantsExtraContext(ctx.settings),
    ) as unknown,
  ).catch(() => undefined);
}

function clearExtraContext(ctx: BacklinksCtx): void {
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

function wireExtraContext(ctx: BacklinksCtx, refresh: () => Promise<void>) {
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

/** The Backlinks view and status bar count, following the active note or PDF. */
export const backlinksHost: Plugin = {
  name: "backlinks",
  inject: {
    required: ["vaults", "hostCommands", "views", "activeEditor", "settings"],
    optional: ["pdfLinkFragments"],
  },
  apply(ctx) {
    const sortOrder = (): BacklinkSortOrder =>
      parseSortOrder(ctx.settings.get(SORT_SETTING, "alphabetical"));
    const source = new BacklinksTree(
      ctx.vaults,
      sortOrder,
      () => wantsExtraContext(ctx.settings),
      ctx.pdfLinkFragments,
    );
    const tree = ctx.views.tree(VIEW_ID, source, {
      publishReady: true,
      showCollapseAll: true,
    });
    const status = ctx.views.status("vscodian.markdown.backlinks", 100);
    source.onUnlinkedCounted = () => tree.refresh();
    ctx.effect(() => () => tree.dispose());
    ctx.effect(() => () => status.dispose());
    const { refresh, schedule } = wireRefresh(ctx, source, tree, status);
    wireSortMenus(ctx, schedule);
    wireExtraContext(ctx, refresh);
    void refresh();
  },
};

async function syncBacklinksSortContext(ctx: {
  settings: { get(key: string, fallback: unknown): unknown };
  hostCommands: {
    execute(command: string, ...args: unknown[]): Promise<unknown>;
  };
}): Promise<void> {
  const order = parseSortOrder(ctx.settings.get(SORT_SETTING, "alphabetical"));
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
