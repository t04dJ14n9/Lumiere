import {
  evaluateBaseView,
  parseBaseYaml,
  selectBaseView,
  unsupportedBaseDateTokens,
  unsupportedDateTokensMessage,
  type BaseDefinition,
  type BaseEvaluatedView,
  type BaseSortRule,
  type BaseViewConfig,
} from "../../markdown/bases";
import type { FileScope } from "../../markdown/bases/file-scope";
import { fileScope } from "../../markdown/bases/scope-analysis";
import type { Resource } from "../resources/api";
import { formatDateValue } from "../../markdown/properties/dates/value";
import { datePreferences } from "../../webview/ui/date-preferences";
import { buildCardsView, buildListView } from "./base-embed-views";
import { wireInteractiveClick, type OpenBaseTarget } from "./base-links";
import type { BaseDates } from "./base-mount";
import type { BaseHost, BasePicture, RenderEnv } from "./base-values";
import {
  PAGE_ROWS,
  firstRows,
  focusRow,
  moreRows,
  type DrawnView,
} from "./base-embed-pages";
import { buildTableView } from "./base-embed-table";
import { t } from "@workshop/l10n";

export type { OpenBaseTarget };

export interface BaseEmbedContext {
  /** The embedded `.base` file's link; none for a `base` block in the note. */
  target?: string;
  wiki: boolean;
  resource: Resource;
  open: OpenBaseTarget;
  /** How dates show; the system's way while Properties is off or not loaded. */
  dates?: BaseDates["dates"];
  /** Shows pictures of the vault; without it they stay empty. */
  picture?: BasePicture;
  /** Without it, web pictures and HTML are not drawn. */
  host?: BaseHost;
}

function splitTargetSubpath(target: string): {
  fileTarget: string;
  subpath?: string;
} {
  const hash = target.indexOf("#");
  if (hash < 0) {
    return { fileTarget: target.trim() };
  }
  const fileTarget = target.slice(0, hash).trim() || target.trim();
  const subpath = target.slice(hash + 1).trim();
  return subpath ? { fileTarget, subpath } : { fileTarget };
}

/**
 * The files besides the notes that the base written in `text` needs. None
 * for a base that does not parse: it shows its error.
 */
export function baseFileScope(text: string): FileScope {
  try {
    return fileScope(parseBaseYaml(text));
  } catch {
    return false;
  }
}

export function renderBaseEmbed(
  embed: HTMLElement,
  ctx: BaseEmbedContext,
): void {
  embed.replaceChildren();
  embed.classList.add("bases-embed", "internal-embed", "is-loaded");
  let definition: BaseDefinition;
  try {
    definition = parseBaseYaml(ctx.resource.text ?? "");
  } catch (error) {
    const message =
      error instanceof Error ? error.message : t("Failed to parse .base file");
    renderBaseError(
      embed,
      t("Unable to parse your base file: {0}", message),
      ctx,
    );
    return;
  }
  const subpath =
    ctx.target === undefined
      ? undefined
      : splitTargetSubpath(ctx.target).subpath;
  const initialView = selectBaseView(definition, subpath);
  if (!initialView) {
    renderBaseError(embed, t('View "{0}" not found', subpath ?? ""), ctx);
    return;
  }
  mountInteractiveBase(embed, definition, initialView, ctx);
}

/**
 * A line naming the date tokens the base's formulas use that VSCodian
 * cannot write, or none.
 */
function dateTokenWarnings(definition: BaseDefinition): string[] {
  const tokens = unsupportedBaseDateTokens(definition);
  return tokens.length === 0 ? [] : [unsupportedDateTokensMessage(tokens)];
}

function warningLine(doc: Document, message: string): HTMLElement {
  const warning = doc.createElement("div");
  warning.className = "bases-warning";
  warning.textContent = message;
  return warning;
}

function renderBaseError(
  embed: HTMLElement,
  message: string,
  ctx: BaseEmbedContext,
): void {
  const doc = embed.ownerDocument;
  const errEl = doc.createElement("div");
  errEl.className = "bases-error markdown-embed-error";
  errEl.textContent = message;
  embed.append(errEl, ...openBaseButtons(doc, ctx));
}

function mountInteractiveBase(
  embed: HTMLElement,
  definition: BaseDefinition,
  initialView: BaseViewConfig,
  ctx: BaseEmbedContext,
): void {
  const doc = embed.ownerDocument;
  const env = renderEnv(doc, ctx);
  const tokenWarnings = dateTokenWarnings(definition);
  let activeView: BaseViewConfig = {
    ...initialView,
    sort: [...initialView.sort],
  };

  const rerender = () => {
    const evaluated = evaluateBaseView(
      definition,
      activeView,
      ctx.resource.entries ?? [],
      ctx.resource.thisEntry ? { thisEntry: ctx.resource.thisEntry } : {},
    );
    let drawnRows = PAGE_ROWS;
    const draw = () => {
      const header = buildBaseHeader(doc, definition, evaluated, (nextView) => {
        activeView = { ...nextView, sort: [...nextView.sort] };
        rerender();
      });
      const drawn = firstRows(evaluated, drawnRows);
      const viewEl = buildBaseViewBody(env, drawn, (propId) => {
        activeView = {
          ...activeView,
          sort: toggleSortRule(activeView.sort, propId),
        };
        rerender();
      });
      const warnings = [...tokenWarnings, ...evaluated.problems].map(
        (message) => warningLine(doc, message),
      );
      const rows = { drawn: drawnRows, total: evaluated.rows.length };
      const more = moreRows(doc, rows, (button) => {
        // Drawing again drops the button: a reader on it goes on to the rows
        // it added.
        const hadFocus = doc.activeElement === button;
        drawnRows += PAGE_ROWS;
        draw();
        if (hadFocus) {
          focusRow(embed, rows.drawn);
        }
      });
      embed.replaceChildren(
        ...warnings,
        header,
        viewEl,
        ...more,
        ...openBaseButtons(doc, ctx),
      );
    };
    draw();
  };

  rerender();
}

/** What drawing values needs; each row sets the file its own are in. */
function renderEnv(doc: Document, ctx: BaseEmbedContext): RenderEnv {
  return {
    doc,
    open: ctx.open,
    formatDate: (stored) =>
      formatDateValue(stored, ctx.dates?.() ?? datePreferences()),
    ...(ctx.picture && { picture: ctx.picture }),
    ...(ctx.host && { host: ctx.host }),
    note: "",
  };
}

function toggleSortRule(
  current: BaseSortRule[],
  property: string,
): BaseSortRule[] {
  const existing = current[0];
  if (!existing || existing.property !== property) {
    return [{ property, direction: "ASC" }];
  }
  if (existing.direction === "ASC") {
    return [{ property, direction: "DESC" }];
  }
  return [];
}

/** How many rows a view shows, of how many its filters match. */
function resultsLabel(count: number, totalMatches: number): string {
  if (count !== totalMatches) {
    return t("{0} of {1} results", count, totalMatches);
  }
  return count === 1 ? t("{0} result", count) : t("{0} results", count);
}

function buildBaseHeader(
  doc: Document,
  definition: BaseDefinition,
  evaluated: BaseEvaluatedView,
  onSelectView: (view: BaseViewConfig) => void,
): HTMLElement {
  const activeView = evaluated.view;
  const header = doc.createElement("div");
  header.className = "bases-header";
  const toolbar = doc.createElement("div");
  toolbar.className = "bases-toolbar";

  const viewsMenu = doc.createElement("div");
  viewsMenu.className = "bases-toolbar-item bases-toolbar-views-menu";
  if (definition.views.length > 1) {
    for (const view of definition.views) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className =
        view.name === activeView.name
          ? "bases-view-tab is-active"
          : "bases-view-tab";
      btn.dataset.viewName = view.name;
      btn.textContent = view.name;
      wireInteractiveClick(btn, () => onSelectView(view));
      viewsMenu.append(btn);
    }
  } else {
    const label = doc.createElement("span");
    label.className = "bases-toolbar-view-name";
    label.textContent = activeView.name;
    viewsMenu.append(label);
  }

  const resultsMenu = doc.createElement("div");
  resultsMenu.className = "bases-toolbar-item bases-toolbar-results-menu";
  const count = evaluated.rows.length;
  resultsMenu.textContent = resultsLabel(count, evaluated.totalMatches);

  toolbar.append(viewsMenu, resultsMenu);
  header.append(toolbar);
  return header;
}

function buildBaseViewBody(
  env: RenderEnv,
  evaluated: DrawnView,
  onSortColumn: (propId: string) => void,
): HTMLElement {
  const viewEl = env.doc.createElement("div");
  viewEl.className = "bases-view";
  viewEl.dataset.viewType = evaluated.view.type;
  viewEl.dataset.viewName = evaluated.view.name;

  if (!["table", "cards", "list", "map"].includes(evaluated.view.type)) {
    const unknown = env.doc.createElement("div");
    unknown.className = "bases-error";
    unknown.textContent = t("Unknown view type: {0}", evaluated.view.type);
    viewEl.append(unknown);
    return viewEl;
  }
  if (evaluated.rows.length === 0) {
    const empty = env.doc.createElement("div");
    empty.className = "bases-empty";
    empty.textContent = t("No results");
    viewEl.append(empty);
    return viewEl;
  }
  if (evaluated.view.type === "cards") {
    viewEl.append(buildCardsView(env, evaluated));
    return viewEl;
  }
  if (evaluated.view.type === "list") {
    viewEl.append(buildListView(env, evaluated));
    return viewEl;
  }
  viewEl.append(buildTableView(env, evaluated, onSortColumn));
  return viewEl;
}

/** The button that opens the embedded `.base` file: a `base` block has none. */
function openBaseButtons(doc: Document, ctx: BaseEmbedContext): HTMLElement[] {
  return ctx.target === undefined
    ? []
    : [createOpenBaseButton(doc, ctx.target, ctx)];
}

function createOpenBaseButton(
  doc: Document,
  target: string,
  ctx: BaseEmbedContext,
): HTMLElement {
  const { fileTarget } = splitTargetSubpath(target);
  const link = doc.createElement("button");
  link.type = "button";
  link.className = "open-embed markdown-embed-link";
  link.setAttribute("aria-label", t("Open {0}", fileTarget));
  link.textContent = "↗";
  wireInteractiveClick(link, () => ctx.open(fileTarget, ctx.wiki));
  return link;
}
