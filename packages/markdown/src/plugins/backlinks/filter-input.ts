import type { Plugin } from "@workshop/core";
import { t } from "@workshop/l10n";
import { errorMessage } from "../../shared/errors";
import { SearchWorker } from "../search/api";
import { MentionFilter, type LineEvaluator } from "./filter";
import type { BacklinksTree } from "./tree";
import { CLEAR_FILTER, FILTERED_CONTEXT, SHOW_FILTER } from "./tree";

/** The filter follows typing once it pauses this long. */
export const FILTER_DELAY_MS = 150;

type BacklinksCtx = Parameters<NonNullable<Plugin["apply"]>>[0];

interface FilterView {
  source: BacklinksTree;
  tree: { refresh(): void };
  showMessage(): void;
  /** Sets the context key that shows the Clear Filter button. */
  setFiltered(value: boolean | undefined): void;
}

/**
 * The query typed in the Backlinks filter and the filter it made. A worker
 * starts only once a query is typed, one per query; a query that is replaced
 * before its worker is ready never reaches the view.
 */
export class FilterSession {
  private query = "";
  private problem: string | undefined;
  private current: MentionFilter | undefined;
  private call = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly view: FilterView,
    private readonly evaluatorFor: (query: string) => LineEvaluator,
  ) {}

  get text(): string {
    return this.query;
  }

  /** The text above the tree while a query is set. */
  message(): string | undefined {
    if (this.query === "") {
      return undefined;
    }
    return this.problem === undefined
      ? t("Filter: {0}", this.query)
      : t("Filter: {0} ({1})", this.query, this.problem);
  }

  /** The user typed: filter once typing pauses. */
  typed(value: string): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.apply(value), FILTER_DELAY_MS);
  }

  /** Filter by `typed` now; an empty query clears the filter. */
  async apply(typed: string): Promise<void> {
    clearTimeout(this.timer);
    const next = typed.trim();
    if (next === this.query) {
      return;
    }
    this.query = next;
    this.problem = undefined;
    this.view.setFiltered(next !== "");
    const call = ++this.call;
    if (next === "") {
      this.show(undefined);
      return;
    }
    const evaluator = this.evaluatorFor(next);
    try {
      await evaluator.ready;
    } catch (error) {
      void evaluator.dispose();
      if (call === this.call) {
        // The last valid filter stays while the query is mid-edit.
        this.problem = errorMessage(error);
        this.view.showMessage();
      }
      return;
    }
    if (call !== this.call) {
      void evaluator.dispose();
      return;
    }
    this.show(new MentionFilter(next, evaluator));
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.call++;
    void this.current?.dispose();
    this.view.setFiltered(undefined);
  }

  private show(filter: MentionFilter | undefined): void {
    void this.current?.dispose();
    this.current = filter;
    this.view.source.setFilter(filter);
    this.view.showMessage();
    this.view.tree.refresh();
  }
}

/**
 * The Backlinks view's search filter (Obsidian's "Show search filter"): a
 * title button opens a box that filters the view as the user types; Enter
 * keeps the filter, Escape clears it.
 */
export function wireBacklinksFilter(
  ctx: BacklinksCtx,
  view: Omit<FilterView, "setFiltered">,
): FilterSession {
  // Taken now: the context key is cleared after the plugin has stopped.
  const commands = ctx.hostCommands;
  let isBoxOpen = false;
  const session = new FilterSession(
    {
      ...view,
      setFiltered: (value) =>
        void (async () =>
          commands.execute("setContext", FILTERED_CONTEXT, value))().catch(
          () => undefined,
        ),
    },
    (query) => new SearchWorker(ctx.extensions.workers, query),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(SHOW_FILTER, async () => {
      isBoxOpen = true;
      const kept = await ctx.dialogs
        .input({
          prompt: t("Filter backlinks with search syntax"),
          value: session.text,
          validate: () => undefined,
          onChange: (value) => session.typed(value),
          keepOpen: true,
        })
        .finally(() => (isBoxOpen = false));
      await session.apply(kept ?? "");
    }),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(CLEAR_FILTER, async () => {
      // The open box still holds the query: Enter in it would bring it back.
      if (isBoxOpen) {
        await commands.execute("workbench.action.closeQuickOpen");
      }
      await session.apply("");
    }),
  );
  ctx.effect(() => () => session.dispose());
  return session;
}
