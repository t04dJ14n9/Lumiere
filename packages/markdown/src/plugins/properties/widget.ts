import { WidgetType } from "@codemirror/view";
import type { EditorView } from "@codemirror/view";
import type { LivePreview } from "../livePreview/api";
import type { PropertyContext } from "./context";
import { sanitize } from "./sanitize";
import {
  propertyMarkup,
  rememberPropertyRows,
  reconcileProperties,
} from "./sheet";
import { bindPropertyFields } from "./fields";
import { bindPropertyLists } from "./lists";
import { bindPropertyControls } from "./controls";
import { keepSelectAllInField } from "./select-all";
import { propertiesHeightFromMarkup } from "./estimated-height";
import { rememberedSheetHeight } from "../../markdown/properties/sheet-height-memory";
import { releaseReserveOnceMounted } from "../../webview/ui/markdown-block-reserve";

const lifetimes = new WeakMap<HTMLElement, () => void>();
/** The widget each sheet in the page shows. */
const mounted = new WeakMap<HTMLElement, PropertyWidget>();

/**
 * Bring every sheet of `view` up to date with what it shows besides the text
 * (property types, collapsed state), as `updateDOM` does, without drawing any
 * other block again.
 */
export function refreshPropertySheets(
  view: EditorView,
  preview: Pick<LivePreview, "updateBlockEstimate">,
): void {
  const sheets =
    view.contentDOM.querySelectorAll<HTMLElement>(".hybrid-properties");
  if (!sheets.length && view.viewport.from > 0) {
    preview.updateBlockEstimate?.(0, "properties");
  }
  for (const dom of sheets) {
    mounted.get(dom)?.reconcile(dom, view);
  }
}

export class PropertyWidget extends WidgetType {
  private cachedMarkup?: string;
  private cachedHeight?: number;
  /** What the cached markup and height were made for. */
  private cachedTypes?: unknown;
  private cachedInferred?: unknown;
  private cachedDates?: unknown;
  private cachedCollapsed = false;

  constructor(
    readonly source: string,
    readonly context: PropertyContext,
    readonly hidden: boolean,
    readonly allowEmpty = false,
  ) {
    super();
  }
  override eq(other: PropertyWidget): boolean {
    return (
      this.source === other.source &&
      this.hidden === other.hidden &&
      this.allowEmpty === other.allowEmpty &&
      this.context === other.context
    );
  }
  override toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.className = "hybrid-properties";
    if (this.hidden) {
      return wrapper;
    }
    const container = document.createElement("div");
    wrapper.append(container);
    container.innerHTML = sanitize(this.sheetMarkup());
    rememberPropertyRows(container);
    this.context.bindRenderedProperties?.(container);
    bindPropertyFields(container, this.source, this.context);
    const lists = bindPropertyLists(container, this.source, this.context);
    // CodeMirror attaches the sheet only after toDOM returns.
    const controls = bindPropertyControls(
      container,
      this.source,
      this.context,
      view.scrollDOM,
    );
    const selectAll = keepSelectAllInField(wrapper);
    // WorkVault Sources wrap after first paint; without a resize watch the
    // height map stays at the short first measure and Escape/caret geometry
    // land in the overflowing sheet tail (decision_confirmation overlap).
    const resize =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => {
            if (wrapper.isConnected) {
              releaseReserveOnceMounted(view, wrapper, container);
              view.requestMeasure();
            }
          });
    resize?.observe(wrapper);
    lifetimes.set(wrapper, () => {
      resize?.disconnect();
      lists();
      controls();
      selectAll();
    });
    reserveUntilMeasured(view, wrapper, container, this.estimatedHeight);
    mounted.set(wrapper, this);
    return wrapper;
  }
  override updateDOM(
    dom: HTMLElement,
    view: EditorView,
    previous: this,
  ): boolean {
    if (this.context !== previous.context) {
      return false;
    }
    if (this.hidden || previous.hidden) {
      return this.hidden === previous.hidden;
    }
    const ok = this.reconcile(dom, view);
    if (ok) {
      mounted.set(dom, this);
    }
    return ok;
  }
  /** Draw the sheet in `dom` again from this widget's source and what the context now says. */
  reconcile(dom: HTMLElement, view: EditorView): boolean {
    // Source/context change invalidates the create-time markup cache.
    delete this.cachedMarkup;
    delete this.cachedHeight;
    const ok =
      !!dom.firstElementChild &&
      reconcileProperties(
        dom.firstElementChild as HTMLElement,
        this.source,
        this.context,
      );
    if (ok) {
      reserveUntilMeasured(
        view,
        dom,
        dom.firstElementChild as HTMLElement,
        this.estimatedHeight,
      );
    }
    return ok;
  }
  override destroy(dom: HTMLElement): void {
    lifetimes.get(dom)?.();
    lifetimes.delete(dom);
    mounted.delete(dom);
  }
  override ignoreEvent(): boolean {
    return true;
  }
  /**
   * Reserve the sheet's rows before CodeMirror has measured the widget.
   * Without this the height map treats the whole frontmatter as one line.
   */
  override get estimatedHeight(): number {
    if (this.hidden) {
      return 0;
    }
    this.dropStaleCaches();
    if (this.cachedHeight !== undefined) {
      return this.cachedHeight;
    }
    const markup = this.sheetMarkup();
    const guess = propertiesHeightFromMarkup(markup);
    // An expanded sheet is as tall as the skeleton that stood in for it.
    const isExpanded =
      !markup.includes(" is-collapsed") && !markup.includes("render-error");
    const measured = isExpanded
      ? rememberedSheetHeight(this.source)
      : undefined;
    this.cachedHeight = measured ?? guess;
    return this.cachedHeight;
  }

  /**
   * A widget not in the page (scrolled away) is not reconciled when the
   * types or the collapsed state change, so it must not draw from the markup
   * it made before.
   */
  private dropStaleCaches(): void {
    const editor = this.context.propertyEditor;
    const types = editor?.types?.();
    const inferred = editor?.inferredTypes?.();
    const dates = this.context.datePreferences?.();
    const collapsed = editor?.collapsed?.() ?? false;
    if (
      types !== this.cachedTypes ||
      dates !== this.cachedDates ||
      inferred !== this.cachedInferred ||
      collapsed !== this.cachedCollapsed
    ) {
      delete this.cachedMarkup;
      delete this.cachedHeight;
      this.cachedTypes = types;
      this.cachedInferred = inferred;
      this.cachedDates = dates;
      this.cachedCollapsed = collapsed;
    }
  }

  /** One renderProperties per widget lifetime for height + toDOM. */
  private sheetMarkup(): string {
    this.dropStaleCaches();
    if (this.cachedMarkup !== undefined) {
      return this.cachedMarkup;
    }
    this.cachedMarkup = propertyMarkup(
      this.source,
      this.context,
      this.allowEmpty,
    );
    return this.cachedMarkup;
  }
}

/**
 * Hold a sheet's estimated height until CodeMirror has measured it in the
 * page, then let it go. Tall sheets (100+ Sources) must enter the height map
 * before the first scroll or PageDown, or the body paints blank under them.
 * Kept for good, the estimate pads a sheet set in smaller text and hides a
 * larger one's growth from the height map, so the line numbers below it
 * drift from their lines after a font size change.
 */
export function reserveUntilMeasured(
  view: EditorView,
  wrapper: HTMLElement,
  sheet: HTMLElement,
  reserve: number,
): void {
  if (reserve > 0 && wrapper.style) {
    wrapper.style.minHeight = `${reserve}px`;
  }
  releaseReserveOnceMounted(view, wrapper, sheet);
}
