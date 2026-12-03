import { t } from "@workshop/l10n";
import {
  isCurrentPatch,
  parseViewerMessage,
  type HostMessage,
  type OutlineItem,
  type ViewerMessage,
  type ViewerPatch,
} from "../../shared/messages";
import type { PdfWebview } from "../../shared/host";
import type { PdfLocation } from "../../shared/pdf-location";
import type { HistorySnapshot } from "../../shared/pdf-history";
import type { PdfSelection } from "../../shared/selection";
import type { ToolbarSettings } from "../../shared/toolbar-settings";
import type { ViewerAction, ViewState } from "../../shared/view-state";
import type { ReadingPosition } from "../../shared/reading-position";
import { PanelPosition } from "./panel-position";
import type { EffectivePageColors } from "../../shared/page-colors";
import type { ViewSettings } from "../../shared/view-settings";
import { Emitter, type Subscription } from "../events";
import { HistoryRequests } from "./history-requests";
import { PdfNavigation } from "./navigation";
import { viewerHtml } from "./page";
import { PdfSelectionState, type SelectionSnapshot } from "./selection";
import type { PdfWriteConflict } from "./annotation-save";
import { PanelAnnotations } from "./panel-annotations";
import { isAnnotationViewerMessage } from "../../shared/annotation-messages";
import { PdfSource } from "./source";
import { ViewerLoads } from "./loads";
import { createPdfViewId } from "./view-id";
import { PdfBacklinkOutlet } from "./pdf-backlinks";
import { BookmarkOutlet } from "./bookmark-outlet";
import { HistoryButtons } from "./panel-history-buttons";
import { PanelSidePanel } from "./panel-side-panel";
import { postLoadThenRehydrate } from "./panel-rehydrate";
import { awaitSelectionReport } from "./selection-report";
import type { ViewerPanelHost, ViewerPanelOptions } from "./panel-types";
export type {
  PluginMessage,
  ViewerPanelHost,
  ViewerPanelOptions,
} from "./panel-types";

/** How long Copy Link for Agent waits for the viewer to report its selection. */
const SELECTION_REPORT_TIMEOUT_MS = 1000;

/**
 * One open PDF editor, in any host: its page and the state the viewer
 * reports. It owns three parts, each with its own invariant:
 *
 *   source      the file's bytes and hash, reloaded when the file changes
 *   selection   the selection, always belonging to the loaded bytes
 *   navigation  locations and actions, held until the viewer has the PDF
 *
 * Everything else (Copy Link for Agent, the outline view, the toolbar's
 * floating bar) belongs to plugins, which receive their messages through
 * `ViewerPanelOptions.route`.
 */
export class PdfViewerPanel {
  /**
   * Temporary id of this pane. Not the file path and not a `#page=` locator:
   * two panes can show the same PDF, and the id dies with this pane.
   */
  readonly viewId = createPdfViewId();
  /** The outline, or `undefined` while the viewer is still reading it. */
  outline: OutlineItem[] | undefined;
  /** Page and zoom as the viewer last reported them; `undefined` until it has the PDF. */
  view: ViewState | undefined;

  private readonly changed = new Emitter<void>();
  /** Fires when the outline, the selection or the view changes. */
  readonly onDidChange = this.changed.event;
  private readonly selected = new Emitter<SelectionSnapshot | undefined>();
  /** Fires with each new selection (or none), after `onDidChange`. */
  readonly onDidChangeSelection = this.selected.event;
  /** Disk diverged from the editor's base bytes while saving into the PDF. */
  readonly onAnnotationConflict: PanelAnnotations["conflict"]["event"];
  /** An annotation save failed (I/O error). */
  readonly onAnnotationSaveFailed: PanelAnnotations["failed"]["event"];
  /** The viewer sent the PDF with its annotations for Export Annotated Copy. */
  readonly onAnnotationExport: PanelAnnotations["exported"]["event"];
  /** An annotation that is part of the PDF changed; only saving into the PDF keeps that. */
  readonly onAnnotationEmbeddedEdit: PanelAnnotations["embeddedEdit"]["event"];

  private readonly source: PdfSource;
  private readonly selectionState = new PdfSelectionState();
  private readonly navigation: PdfNavigation;
  private readonly disposables: Subscription[] = [];
  private lookUp = false;
  /** Vault Markdown → PDF backlink overlays for this pane. */
  readonly backlinks = new PdfBacklinkOutlet(
    (m) => this.post(m),
    () => this.loads.current,
  );
  /** The viewer's side panel: open or not, how wide, and which tab. */
  readonly sidePanel: PanelSidePanel;
  private zen = false;
  private readonly loads = new ViewerLoads();
  /** The last patch version applied. */
  private patchVersion = 0;
  private readonly position: PanelPosition;
  private settings: ViewSettings;
  private toolbar: ToolbarSettings;
  private pageColorsMode: EffectivePageColors = "normal";
  private lastJump = 0;
  private readonly history = new HistoryRequests((m) => this.post(m));
  /** What the buttons and menus on the editor read of this one. */
  private readonly chrome = {
    post: (message: HostMessage) => this.post(message),
    changed: () => this.changed.fire(),
    refocus: () => this.refocus(),
    sha256: () => this.source.sha256,
  };
  /** The PDF's bookmarks, for the viewer's side panel. */
  readonly bookmarks = new BookmarkOutlet(this.chrome);
  /** Whether Back and Forward have a place to go to. */
  readonly historyButtons = new HistoryButtons(this.chrome);
  protected readonly annotations: PanelAnnotations;

  constructor(
    /** The file's URI, without a fragment. */
    readonly fileUri: string,
    private readonly webview: PdfWebview,
    private readonly host: ViewerPanelHost,
    private readonly options: ViewerPanelOptions,
  ) {
    this.position = new PanelPosition(options.position, (position) =>
      options.savePosition(position),
    );
    this.settings = options.settings;
    this.sidePanel = new PanelSidePanel(options, this.chrome);
    this.toolbar = { ...options.toolbar };
    this.navigation = new PdfNavigation((message) => this.post(message));
    this.source = new PdfSource(fileUri, host.files, {
      changed: () => void this.load(),
      failed: (message) => host.error(message),
    });
    this.annotations = new PanelAnnotations(fileUri, host, this.source, {
      loads: this.loads,
      post: (message) => this.post(message),
      reload: () => this.load(true),
      isOpen: () => this.view !== undefined,
    });
    this.onAnnotationConflict = this.annotations.conflict.event;
    this.onAnnotationSaveFailed = this.annotations.failed.event;
    this.onAnnotationExport = this.annotations.exported.event;
    this.onAnnotationEmbeddedEdit = this.annotations.embeddedEdit.event;
    // The listener's promise goes back to the host (tests await it).
    const stopReceiving = webview.onMessage((message) => this.receive(message));
    this.disposables.push(
      this.changed,
      this.selected,
      this.annotations,
      this.source,
      { dispose: stopReceiving },
    );
    webview.setHTML(viewerHtml(webview, options.toolbar));
  }

  get selection(): PdfSelection | undefined {
    return this.selectionState.selection;
  }

  /** SHA-256 of the bytes the viewer was given; it names the PDF's annotation and bookmark files. */
  get sha256(): string | undefined {
    return this.source.sha256;
  }

  /** The selection with the hash of the bytes it was made in (and a region's image). */
  selectionSnapshot(): SelectionSnapshot | undefined {
    return this.selectionState.snapshot();
  }

  /**
   * Show a page (and box), or with no box the page from `top` points below
   * its top and `left` points across from its left edge: a deliberate jump,
   * which Back returns from.
   */
  goTo(location: PdfLocation, top?: number, left?: number): number {
    const requestId = this.history.nextId();
    this.navigation.goTo(location, { top, left }, requestId);
    return requestId;
  }

  /** Native precise links share the validated, load-scoped restoration acknowledgement. */
  revealLocation(
    location: PdfLocation,
    expectedIntent: number,
  ): { requestId: number; done: Promise<boolean> } {
    const requestId = this.history.latest + 1;
    const done = this.history
      .request("historyRestored", undefined, expectedIntent, location)
      .then(Boolean);
    return { requestId, done };
  }

  cancelNavigation(requestId: number): void {
    if (requestId !== this.history.latest) {
      return;
    }
    this.navigation.cancel();
    this.cancelHistoryRestore();
  }

  get pageColors(): EffectivePageColors {
    return this.pageColorsMode;
  }

  /** Effective page colors for the viewer (host owns Follow resolution). */
  setPageColors(effective: EffectivePageColors): void {
    this.pageColorsMode = effective;
    this.post({ type: "pageColors", effective });
  }

  cancelHistoryRestore(): void {
    this.post({ type: "historyCancel" });
    this.history.cancelAll();
  }

  /** Flush a pending deliberate jump and read the viewport before leaving it. */
  capturePosition(): Promise<HistorySnapshot | undefined> {
    return this.prepareLocation()?.done ?? Promise.resolve(undefined);
  }

  prepareLocation():
    | { requestId: number; done: Promise<HistorySnapshot | undefined> }
    | undefined {
    if (this.loads.loading || !this.view) {
      return undefined;
    }
    const requestId = this.history.latest + 1;
    return { requestId, done: this.history.request("historyCaptured") };
  }

  /** A restore succeeds only when the current webview acknowledges it. */
  async restoreHistory(
    position: ReadingPosition,
    expectedIntent: number,
  ): Promise<ReadingPosition | undefined> {
    if (this.loads.loading || !this.view) {
      return undefined;
    }
    return (
      await this.history.request("historyRestored", position, expectedIntent)
    )?.position;
  }

  /** Ask the viewer to page, zoom or find; ignored until it has the PDF. */
  act(action: ViewerAction): void {
    this.navigation.act(action);
    // Find puts the focus in its own box.
    if (action.action !== "find") {
      this.refocus();
    }
  }

  /** Give the keyboard back, then let the page make sure it reached it. */
  private refocus(): void {
    void Promise.resolve(this.host.refocus()).then(() =>
      this.post({ type: "refocused" }),
    );
  }

  /** Show the viewer's controls where the changed setting says. */
  setToolbar(toolbar: ToolbarSettings): void {
    this.toolbar = { ...toolbar };
    this.post({ type: "toolbar", toolbar: this.toolbar });
  }

  /**
   * Make sure the extension has the viewer's selection. The viewer reports a
   * text selection after reading its text, so a context-menu command can run
   * before the report arrives; this asks for it and waits, at most
   * `timeoutMs`, for the next one.
   */
  async ensureSelection(
    timeoutMs = SELECTION_REPORT_TIMEOUT_MS,
  ): Promise<void> {
    if (!this.selection) {
      await this.refreshSelection(timeoutMs);
    }
  }

  /**
   * Ask the viewer for its selection as it is now and wait for that report;
   * unlike `ensureSelection`, an older selection does not count. Resolves
   * whether a report came (`awaitSelectionReport`).
   */
  async refreshSelection(
    timeoutMs = SELECTION_REPORT_TIMEOUT_MS,
  ): Promise<boolean> {
    const ask = (): void => this.post({ type: "reportSelection" });
    return this.loads.loading
      ? false
      : awaitSelectionReport(this.selected.event, ask, timeoutMs);
  }

  /** Turn macOS Look Up on or off in the viewer (it is off until the plugin says). */
  requestLookUp(): void {
    if (this.lookUp && !this.loads.loading) {
      this.post({ type: "lookUpRequest" });
    }
  }

  setLookUp(enabled: boolean): void {
    this.lookUp = enabled;
    this.post({ type: "lookUp", enabled });
  }

  /** Zen mode is on or off: status bar is hidden by VS Code; controls are command-only. */
  setZen(on: boolean): void {
    this.zen = on;
    this.post({ type: "zen", on });
  }

  setViewSettings(settings: ViewSettings): void {
    this.settings = settings;
    this.post({ type: "viewSettings", settings });
  }

  dispose(): void {
    this.history.cancelAll();
    this.position.dispose();
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  async reloadFromDisk(): Promise<void> {
    this.annotations.discardHeldReload();
    await this.load();
  }

  async keepMine(conflict: PdfWriteConflict): Promise<void> {
    await this.annotations.keepMine(conflict);
  }

  /** The Reload / Keep mine dialog was dismissed: apply a held disk reload, if any. */
  dismissAnnotationConflict(): void {
    this.annotations.dismissConflict();
  }

  /** Repeat the save that failed: into the PDF (the viewer exports it again) or into the annotation file. */
  postAnnotationRetry(): void {
    this.annotations.retry();
  }

  /** Ask the viewer for the PDF with its annotations: to save into the open file, or for a copy. */
  writeAnnotations(to: "pdf" | "copy"): void {
    this.annotations.write(to);
  }

  private async receive(raw: unknown): Promise<void> {
    const message = parseViewerMessage(raw);
    if (!message) {
      return;
    }
    await this.apply(message);
  }

  private async apply(message: ViewerMessage): Promise<void> {
    switch (message.type) {
      case "ready":
        await this.onReady();
        break;
      case "patch":
        this.onPatch(message);
        break;
      case "sidePanel":
        this.sidePanel.chosenInViewer(message.state);
        break;
      case "openExternal":
        await this.host.openExternal(message.url);
        break;
      case "error":
        this.host.error(t("PDF viewer: {0}", message.message));
        break;
      case "historyCaptured":
      case "historyRestored":
        this.onHistoryReport(message);
        break;
      case "historyJump":
        await this.onHistoryJump(message);
        break;
      case "historyTraverse":
        if (this.loads.isCurrent(message.load)) {
          await this.options.route(message);
        }
        break;
      default:
        if (isAnnotationViewerMessage(message)) {
          await this.annotations.handle(message);
        } else {
          await this.options.route(message);
        }
    }
  }

  /** A new viewer page: its patch versions start again (load numbers do not). */
  private async onReady(): Promise<void> {
    this.history.newViewer();
    this.patchVersion = 0;
    this.lastJump = 0;
    await this.load();
  }

  /** Stale (an older version) or about the previous bytes: see shared/messages.ts. */
  private onPatch(message: Extract<ViewerMessage, { type: "patch" }>): void {
    if (
      this.loads.loading ||
      !isCurrentPatch(message, this.patchVersion, this.loads.current)
    ) {
      return;
    }
    this.patchVersion = message.version;
    this.applyPatch(message.patch);
  }

  private onHistoryReport(
    message: Extract<
      ViewerMessage,
      { type: "historyCaptured" | "historyRestored" }
    >,
  ): void {
    if (this.loads.isCurrent(message.load)) {
      this.history.answer(message);
    }
  }

  private async onHistoryJump(
    message: Extract<ViewerMessage, { type: "historyJump" }>,
  ): Promise<void> {
    if (!this.loads.isCurrent(message.load) || message.id <= this.lastJump) {
      return;
    }
    this.lastJump = message.id;
    await this.options.route(message);
  }

  private applyPatch({ outline, selection, view }: ViewerPatch): void {
    if (outline) {
      this.outline = outline;
    }
    if (view) {
      this.view = view;
      this.position.viewed(view);
    }
    if (selection) {
      this.selectionState.set(
        selection.selection ?? undefined,
        this.source.sha256,
        selection.image,
      );
    }
    this.changed.fire();
    if (selection) {
      this.selected.fire(this.selectionState.snapshot());
    }
  }

  /** Send the file to the viewer, which (re)opens it; `replacesOlder`: see `ViewerLoads.begin`. */
  private async load(replacesOlder = false): Promise<void> {
    const attempt = this.loads.begin(replacesOlder);
    this.history.cancelAll();
    this.lastJump = 0;
    this.navigation.unload();
    this.outline = undefined;
    this.view = undefined;
    // Cleared before the new bytes go out: see PdfSelectionState.
    this.selectionState.clear();
    this.changed.fire();
    const bytes = await this.source.read();
    if (!bytes) {
      // Without this, a failed read left every later message stale for good.
      if (this.loads.abandon(attempt)) {
        this.navigation.loadedNow();
      }
      return;
    }
    const annotations = await this.annotations.read(bytes.sha256, attempt);
    if (!this.loads.claim(attempt)) {
      return;
    }
    const load = this.loads.next();
    this.annotations.loaded(load, bytes.sha256);
    postLoadThenRehydrate({
      post: (message) => this.post(message),
      id: load,
      delivery: this.webview.deliver(bytes.data, load),
      settings: this.settings,
      sha256: bytes.sha256,
      position: this.position.current,
      annotations,
      sidePanel: this.sidePanel.current,
      toolbar: this.toolbar,
      pageColorsMode: this.pageColorsMode,
      historyState: this.historyButtons.current,
      lookUp: this.lookUp,
      backlinks: this.backlinks,
      bookmarks: this.bookmarks,
      zen: this.zen,
    });
    this.history.newViewer();
    this.loads.finished();
    this.navigation.loadedNow();
  }

  private post(message: HostMessage): void {
    this.webview.post(message);
  }
}
