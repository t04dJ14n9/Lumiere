import type { EditorView } from "@codemirror/view";
type Element = EditorView["dom"];
import type { Disposer } from "@workshop/core";
/**
 * Marks an element a fence processor is still filling in (a Mermaid diagram
 * waiting for its SVG). The rendered block around it keeps the height it
 * reserved, and records no height, until no such element is left; the
 * processor calls `measure()` when it removes the mark.
 */
export const RENDER_PENDING_ATTRIBUTE = "data-render-pending";
/**
 * Dispatched on each pending element of a rendered block that CodeMirror
 * mounts again (scrolled back into its viewport), so a processor that
 * skipped it while it was out of the page can take it up.
 */
export const RENDER_REMOUNT_EVENT = "mw-render-remount";
export interface RenderPass {
  readOnly?: boolean;
  source: string;
  displaySource?: string;
  documentUri?: string;
  documentText?: string;
  taskLineCount?: number;
  container: Element;
  sourceLine: number;
  /** Where a source that starts within a line, a table cell's, is in the note. */
  sourceOffset?: number | undefined;
  ancestry: readonly string[];
  renderKey: string;
  measure(): void;
  onDispose(dispose: Disposer): void;
  dispose(): Promise<void>;
}
export interface RenderService {
  readonly trusted?: boolean;
  readonly workspace?: string;
  /** Puts HTML that is not Markdown into `container`, sanitized the same way. */
  insertHtml?(container: Element, html: string): Promise<void>;
  into(
    container: Element,
    source: string,
    context?: {
      /** The source is HTML, inserted as written: no Markdown in it is read. */
      html?: boolean;
      signal?: AbortSignal;
      readOnly?: boolean;
      documentText?: string;
      taskLineCount?: number;
      documentUri?: string;
      measure?: () => void;
      sourceLine?: number;
      sourceOffset?: number | undefined;
      ancestry?: readonly string[];
    },
  ): Promise<RenderPass>;
}
export interface Fence {
  language: string;
  source: string;
  element: Element;
}
declare module "@workshop/core" {
  interface Services {
    render: RenderService;
  }
  interface Events {
    /** @mode emit */ "render/changed": () => void;
    /** @mode bail */ "render/fence": (
      fence: Fence,
      pass: RenderPass,
    ) => true | undefined;
    /** @mode serial */ "render/preProcess": (
      pass: RenderPass,
    ) => void | Promise<void>;
    /** @mode serial */ "render/postProcess": (
      pass: RenderPass,
    ) => void | Promise<void>;
    /**
     * Whether a plugin draws a remote image link as something of its own
     * (Online Videos does for a tweet: a frame, or a card in an untrusted
     * workspace), and how tall that starts. A plugin answers only while it
     * runs. Embeds reserves that height, and draws an inline widget of such a
     * link again when the answer changes, since a widget that compares equal
     * keeps its DOM after the plugin that drew into it was switched off, or
     * the plugin's drawing never reached it if it was switched on.
     * @mode bail
     */
    "render/claimedHeight": (target: string) => number | undefined;
  }
}
