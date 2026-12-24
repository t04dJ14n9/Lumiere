import type { Plugin } from "@workshop/core";
import type {} from "../vault/api";
import { PDF_OPEN_LOCATION_COMMAND } from "../../shared/pdf-link-fragments";
import type { ActiveEditor, HostSettings } from "../../shared/host";
import { MARKDOWN_EDITOR } from "../../shared/editor-provider";
import {
  BacklinksTree,
  DISABLE_EXTRA_CONTEXT,
  ENABLE_EXTRA_CONTEXT,
  EXTRA_CONTEXT_CONTEXT,
  EXTRA_CONTEXT_SETTING,
  DISABLE_ONLY_PAGE,
  ENABLE_ONLY_PAGE,
  NEXT_SORT,
  ONLY_PAGE_CONTEXT,
  ONLY_PAGE_SETTING,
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
  const redraw = followingPage(ctx, source, () => {
    tree.refresh();
    showCount(ctx, status, source);
  });
  const refresh = async () => {
    void syncBacklinksSortContext(ctx).catch(() => undefined);
    setToggleContexts(ctx);
    const { uri, kind } = activeTarget(ctx.activeEditor);
    await source.setTarget(uri, kind);
    tree.setMessage(
      source.hasTarget
        ? undefined
        : t("Open a note or PDF to see its backlinks."),
    );
    redraw();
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
    ctx.hostCommands.register(OPEN_COMMAND, (uri, offset, place) =>
      openRow(
        ctx,
        String(uri),
        offset === undefined ? undefined : Number(offset),
        place === undefined ? undefined : String(place),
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

/** The view title's checkable items: each a setting, a context key and two commands. */
const TOGGLES = [
  {
    setting: EXTRA_CONTEXT_SETTING,
    context: EXTRA_CONTEXT_CONTEXT,
    enable: ENABLE_EXTRA_CONTEXT,
    disable: DISABLE_EXTRA_CONTEXT,
  },
  {
    setting: ONLY_PAGE_SETTING,
    context: ONLY_PAGE_CONTEXT,
    enable: ENABLE_ONLY_PAGE,
    disable: DISABLE_ONLY_PAGE,
  },
];

/** Say which items are checked; teardown races are ignored. */
function setToggleContexts(ctx: BacklinksCtx, isCleared = false): void {
  for (const { setting, context } of TOGGLES) {
    const value = isCleared ? undefined : ctx.settings.get(setting, false);
    void Promise.resolve()
      .then(() => ctx.hostCommands.execute("setContext", context, value))
      .catch(() => undefined);
  }
}

function wireToggles(ctx: BacklinksCtx, refresh: () => Promise<void>) {
  for (const { setting, context, enable, disable } of TOGGLES) {
    const set = async (enabled: boolean) => {
      await ctx.settings.access.update(setting, enabled);
      await ctx.hostCommands.execute("setContext", context, enabled);
      await refresh();
    };
    ctx.effect(() => ctx.hostCommands.register(enable, () => set(true)));
    ctx.effect(() => ctx.hostCommands.register(disable, () => set(false)));
  }
  setToggleContexts(ctx);
  ctx.effect(() => () => setToggleContexts(ctx, true));
}

/**
 * A selected line. A PDF's opens the note off the PDF, in the group that has it
 * else beside, then shows the line's place in the PDF. In that order: VS Code
 * makes the group a note opens into the active one, `preserveFocus` or not, and
 * the reader, and so this list, stays on the PDF.
 */
async function openRow(
  ctx: BacklinksCtx,
  uri: string,
  offset: number | undefined,
  place: string | undefined,
): Promise<void> {
  const at = offset === undefined ? {} : { offset };
  if (place === undefined) {
    return ctx.vaults.open(uri, at);
  }
  const viewColumn = ctx.activeEditor.column();
  const other = ctx.activeEditor.otherColumnOf(uri);
  await ctx.vaults.open(uri, {
    ...at,
    preserveFocus: true,
    ...(other === undefined ? { side: true } : { column: other }),
  });
  await ctx.hostCommands.execute(PDF_OPEN_LOCATION_COMMAND, place, undefined, {
    viewColumn,
  });
}

/** `draw`, and again whenever Only This Page has another page to show. */
function followingPage(
  ctx: BacklinksCtx,
  source: BacklinksTree,
  draw: () => void,
): () => void {
  let drawn: number | undefined;
  const redraw = () => {
    drawn = source.shownPage;
    draw();
  };
  source.onlyPage = (pdfUri) =>
    ctx.settings.get(ONLY_PAGE_SETTING, false)
      ? ctx.pdfReading?.page(pdfUri)
      : undefined;
  ctx.effect(
    () =>
      ctx.pdfReading?.onChange(() => {
        if (source.shownPage !== drawn) {
          redraw();
        }
      }) ?? (() => {}),
  );
  return redraw;
}

/** The Backlinks view and status bar count, following the active note or PDF. */
export const backlinksHost: Plugin = {
  name: "backlinks",
  inject: {
    required: ["vaults", "hostCommands", "views", "activeEditor", "settings"],
    optional: ["pdfLinkFragments", "pdfReading"],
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
    wireToggles(ctx, refresh);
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
