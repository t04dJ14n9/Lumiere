import type { RenderPass, Fence } from "../render/api";
import type { QueryClient, SearchUpdate } from "./client";
import type { SearchResponse } from "./protocol";
import { SEARCH_RESULT_LIMIT, SEARCH_SKIP_LIMIT } from "./limits";
import {
  Folds,
  paintResults,
  type OpenSearchResult,
  type ResultActions,
} from "./results";
import { invalidateWidgetHeight } from "../../webview/ui/widget-measure";
import { t } from "@workshop/l10n";

/** Each rendered block owns one subscription, including manual refresh and teardown. */
export function bindSearchBlock(input: {
  fence: Fence;
  pass: RenderPass;
  client: Pick<QueryClient, "watch">;
  source: string;
  open?: OpenSearchResult;
}): () => void {
  const { fence, pass, client, source, open } = input;
  const document = fence.element.ownerDocument;
  fence.element.classList.add("embedded-search", "internal-query");
  const header = document.createElement("div");
  header.className = "search-header internal-query-header";
  const code = document.createElement("code");
  code.className = "internal-query-header-title";
  code.textContent = fence.source.trim();
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.textContent = t("Refresh");
  refresh.setAttribute("aria-label", t("Refresh search results"));
  header.append(code, refresh);
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const results = document.createElement("ul");
  results.className = "search-result-container";
  results.setAttribute("aria-label", t("Search results"));
  fence.element.replaceChildren(header, status, results);
  let stop: (() => void) | undefined;
  let live = true;
  // CodeMirror does not see a block shrink in a note shorter than its pane.
  const measure = () => {
    invalidateWidgetHeight(fence.element);
    pass.measure();
  };
  // What is folded stays so when the search runs again.
  const render = resultsView(
    { status, results },
    { folded: new Folds(), open, resized: measure },
  );
  const start = () => {
    stop?.();
    stop = client.watch(fence.source, source, (update) => {
      if (!live) {
        return;
      }
      render(update);
      measure();
    });
  };
  refresh.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    start();
  };
  start();
  return () => {
    live = false;
    stop?.();
    refresh.onclick = null;
    refresh.disabled = true;
  };
}

/**
 * Shows a block's search: streamed matches are appended, so a search with
 * n hits paints n rows while it runs; its final, sorted set replaces them.
 */
function resultsView(
  elements: { status: HTMLElement; results: HTMLElement },
  actions: ResultActions,
): (update: SearchUpdate) => void {
  const { status, results } = elements;
  let shown = 0;
  const show = (matches: SearchResponse["results"]) => {
    // The box keeps its scroll place while its results are replaced.
    const { scrollTop } = results;
    results.replaceChildren();
    paintResults(results, matches, actions);
    results.scrollTop = scrollTop;
    shown = matches.length;
  };
  return (update) => {
    if (update.loading && "refreshing" in update) {
      // The rows and their count stay until the new result replaces them.
      return;
    }
    if (update.loading && "added" in update) {
      paintResults(results, update.added, actions);
      shown += update.added.length;
      status.textContent =
        shown === 0
          ? t("Searching…")
          : statusLine(
              t("Searching… {0} so far", shown),
              unreadableNote(update.unreadable),
            );
    } else if (update.loading) {
      show([]);
      status.textContent = t("Searching…");
    } else if (update.error) {
      show(update.results ?? []);
      status.textContent = statusLine(
        t("Search failed: {0}", update.error),
        shown > 0 ? t("showing {0} found before it", shown) : "",
      );
    } else {
      show(update.results ?? []);
      status.textContent = statusLine(
        shown === 1 ? t("{0} result", shown) : t("{0} results", shown),
        unreadableNote(update.unreadable),
        skippedNote(update.skipped),
        truncatedNote(update.truncated),
        tooSlowNote(update.tooSlow),
      );
    }
  };
}

/** A status line: its parts that are not empty, set apart by " · ". */
function statusLine(...parts: string[]): string {
  return parts.filter(Boolean).join(" · ");
}

function unreadableNote(unreadable: number | undefined): string {
  return unreadable ? t("{0} files could not be searched", unreadable) : "";
}

function skippedNote(skipped: readonly string[] | undefined): string {
  return skipped?.length
    ? t("skipped, evaluation too slow: {0}", skipped.join(", "))
    : "";
}
function truncatedNote(truncated: boolean | undefined): string {
  return truncated
    ? t(
        "stopped at {0} matching files; the rest were not searched",
        SEARCH_RESULT_LIMIT,
      )
    : "";
}
function tooSlowNote(tooSlow: boolean | undefined): string {
  return tooSlow
    ? t(
        "stopped after {0} files took too long; the rest were not searched",
        SEARCH_SKIP_LIMIT,
      )
    : "";
}
