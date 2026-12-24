import type { Context, Plugin } from "@workshop/core";
import type {} from "../editor/api";
import type {} from "../commands/api";
import type {} from "../livePreview/api";
import type {} from "../resources/api";
import type {} from "../render/api";
import {
  FENCED_PREVIEW,
  MarkdownBlock,
} from "../../webview/ui/markdown-widget";
import {
  embedEstimatedHeight,
  embedTarget,
  rememberNoteEmbedHeight,
  type ClaimedHeight,
} from "./estimated-height";
import type { RenderBlock } from "../livePreview/api";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { MarkdownInline } from "../../webview/ui/inline-widget";
import { protocol as links } from "../links/protocol";
import { enhanceEmbeds } from "./post-process";
import { forgetEmbedResources } from "./resource-cache";
import { forgetPdfDocuments } from "./pdf-documents";
import { wikilinkEdit } from "../../markdown/wikilink-edit";
import {
  embedEditing,
  embedsImage,
  embedsNote,
  inlineEmbedClick,
} from "./clicks";
import { imageSelection } from "./image-selection";
import { EmbedPasses } from "./pass-images";
import { decorateEmbed } from "./image-reveal";
import { AFTER_SOURCE } from "./image-anchor";
import type { RenderService } from "../render/api";
import type { InlineClick } from "../../webview/ui/inline-widget";
import type { BlockEditing } from "../../webview/ui/markdown-widget";
import { writtenHeight } from "./image-size";
import { embedsHtml, htmlEmbedBlockFile } from "./html-embed-source";
import { convertHtmlEmbedBlocks } from "./html-embed-block";
import { registerBaseBlocks } from "./base-block";
import type {} from "../properties/api";
import { redrawBlocksDrawnBeforeEmbeds } from "./blocks-drawn-before";
import { HTML_MEDIA_PATH } from "./html-media";
export const embedsWebview: Plugin = {
  name: "embeds",
  inject: {
    required: [
      "editor",
      "commands",
      "livePreview",
      "render",
      "resources",
      "rpc",
    ],
  },
  apply(ctx) {
    const cleanups = new Set<() => void>();
    ctx.effect(() => () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
      cleanups.clear();
    });
    const content = registerEmbedContent(ctx, cleanups);
    registerEmbedRenderers(ctx, content.prepareImage);
    ctx.effect(() =>
      ctx.editor.extend(imageSelection({ resetZoom: content.resetZoom })),
    );
    registerBaseBlocks(ctx);
    registerInsertion(ctx);
    redrawBlocksDrawnBeforeEmbeds(ctx);
  },
};

/**
 * Whether a fenced block is an `html-embed` block that names a file. Its
 * language is read first, a few characters: most fences are code, and a long
 * one is not cut out of the note on every redraw to find that out.
 */
function namesHtmlEmbedBlock(node: SyntaxNodeRef, state: EditorState): boolean {
  const info = node.node.getChild("CodeInfo");
  return (
    node.name === "FencedCode" &&
    info !== null &&
    /^html-embed$/iu.test(state.sliceDoc(info.from, info.to).trim()) &&
    htmlEmbedBlockFile(state.sliceDoc(node.from, node.to)) !== undefined
  );
}

/** The embed a paragraph holds alone, as its source, if it does. */
function soleEmbed(
  node: SyntaxNodeRef,
  state: EditorState,
): string | undefined {
  if (node.name !== "Paragraph") {
    return undefined;
  }
  const first = node.node.firstChild;
  return first &&
    ["WikiEmbed", "Image"].includes(first.name) &&
    state.sliceDoc(node.from, first.from).trim() === "" &&
    state.sliceDoc(first.to, node.to).trim() === ""
    ? state.sliceDoc(first.from, first.to)
    : undefined;
}

/** Observe note-embed growth so remounts keep the painted height. */
const noteObservers = new WeakMap<HTMLElement, ResizeObserver>();

function watchNoteEmbed(dom: HTMLElement, source: string): void {
  if (!embedsNote(source) || noteObservers.has(dom)) {
    return;
  }
  const observer = new ResizeObserver((entries) => {
    const height = entries[0]?.contentRect.height ?? 0;
    if (height > 0) {
      rememberNoteEmbedHeight(source, height);
    }
  });
  observer.observe(dom);
  noteObservers.set(dom, observer);
}

/** The observer has the last height; reading it here forced a layout per unmount. */
function unwatchNoteEmbed(dom: HTMLElement): void {
  noteObservers.get(dom)?.disconnect();
  noteObservers.delete(dom);
}

/** MarkdownBlock with a height reserve so off-viewport remounts stay tall. */
class EmbedBlock extends MarkdownBlock {
  constructor(
    block: RenderBlock,
    render: RenderService,
    editing: BlockEditing,
    private readonly claimedHeight: ClaimedHeight,
  ) {
    super(block, render, editing);
  }
  override toDOM(view: EditorView): HTMLElement {
    const dom = super.toDOM(view);
    watchNoteEmbed(dom, this.block.source);
    return dom;
  }
  override destroy(dom: HTMLElement): void {
    unwatchNoteEmbed(dom);
    super.destroy(dom);
  }
  override get estimatedHeight(): number {
    return embedEstimatedHeight(this.block.source, this.claimedHeight);
  }
}

/**
 * The height another plugin's frame takes in a link's place, if one claims it
 * now (`render/claimedHeight`). Only a web address is asked about.
 */
function claimedHeightOf(ctx: Context): ClaimedHeight {
  return (target) =>
    /^https?:/i.test(target)
      ? ctx.bail("render/claimedHeight", target)
      : undefined;
}

/**
 * A fenced `html-embed` block (the community plugins' syntax) is an embed
 * too: a card, not code, once it names a file.
 */
function registerHtmlEmbedBlock(ctx: Context): void {
  ctx.effect(() =>
    ctx.livePreview.block({
      kind: "embed",
      nodes: ["FencedCode"],
      editing: "reveal",
      match: (node, state) => namesHtmlEmbedBlock(node, state),
      widget: (block) =>
        new EmbedBlock(block, ctx.render, FENCED_PREVIEW, claimedHeightOf(ctx)),
    }),
  );
}

function registerEmbedRenderers(
  ctx: Context,
  prepareImage: (host: HTMLElement) => void,
): void {
  const claimedHeight = claimedHeightOf(ctx);
  const widget = (block: RenderBlock) =>
    new EmbedBlock(
      block,
      ctx.render,
      embedEditing(block.source),
      claimedHeight,
    );
  ctx.effect(() =>
    ctx.livePreview.block({
      kind: "embed",
      nodes: ["Paragraph"],
      editing: "reveal",
      // As in Obsidian, the caret on a note, PDF or media embed shows its
      // source and keeps the embed below it.
      editingPreview: { sourceClass: "md-embed-source" },
      match(node, state) {
        const source = soleEmbed(node, state);
        return source !== undefined && !embedsImage(source);
      },
      widget,
    }),
  );
  registerHtmlEmbedBlock(ctx);
  // Obsidian 1.12 and earlier (owner request 2026-11-21): the caret on an
  // image shows its source (`image-reveal.ts`), the image kept below it, as
  // display math keeps its formula.
  ctx.effect(() =>
    ctx.livePreview.block({
      kind: "embed",
      nodes: ["Paragraph"],
      editing: "reveal",
      revealsOnlyAtCaret: true,
      editingPreview: { sourceClass: "md-image-source" },
      actions: { selector: ".image-embed", prepare: prepareImage },
      match(node, state) {
        const source = soleEmbed(node, state);
        return source !== undefined && embedsImage(source);
      },
      widget,
    }),
  );
  registerInlineEmbeds(ctx, claimedHeight);
}

function registerInlineEmbeds(
  ctx: Context,
  claimedHeight: ClaimedHeight,
): void {
  ctx.effect(() =>
    ctx.livePreview.inline({
      nodes: ["WikiEmbed", "Image"],
      // Viewport-only decorations drop the widget off-screen; estimatedHeight
      // then never lands in the line map (mid-paragraph `|WxH` → ~one line).
      persistent: true,
      reuseAfterEdit: true,
      decorate(node, cx) {
        const source = cx.state.sliceDoc(node.from, node.to);
        decorateEmbed(cx, node, {
          widget: (isAfterSource) =>
            new EmbedInline(source, ctx.render, {
              click: inlineEmbedClick(source),
              isAfterSource,
              claimedHeight,
            }),
          isInRevealedBlock: (state, range) =>
            isInRevealedEmbedBlock(ctx, state, range),
        });
      },
    }),
  );
}

/** Whether an embed is drawn below its revealed block's source. */
function isInRevealedEmbedBlock(
  ctx: Context,
  state: EditorState,
  range: { from: number; to: number },
): boolean {
  return (
    ctx.livePreview
      .revealedSourceBlocks?.(state, range.from, range.to)
      .some(
        (block) =>
          block.kind === "embed" &&
          block.from <= range.from &&
          block.to >= range.to,
      ) ?? false
  );
}

/**
 * Inline image/note/media embeds share MarkdownInline rendering but need the
 * same height reserve as EmbedBlock: a `|WxH` image mid-paragraph is still
 * hundreds of pixels tall, and an off-viewport decoration rebuild collapses
 * the line to ~24px without estimatedHeight.
 *
 * `toDOM` also applies minHeight so the first in-viewport measure does not
 * overwrite the reserve with a short unresolved placeholder (~one line).
 */
class EmbedInline extends MarkdownInline {
  /**
   * The frame height another plugin claims for this link when the widget was
   * made (`render/claimedHeight`). A widget that compares equal keeps its DOM,
   * so a link whose claim changed (Online Videos switched on or off) must not
   * compare equal, or it would keep the frame, or the bare image left in its
   * place, instead of being drawn again.
   */
  private readonly claimedHeight: number | undefined;
  /** Drawn just after its shown source (`image-anchor.ts`). */
  private readonly isAfterSource: boolean;
  constructor(
    source: string,
    render: RenderService,
    options: {
      click: InlineClick;
      isAfterSource: boolean;
      claimedHeight: ClaimedHeight;
    },
  ) {
    super(source, render, options.click);
    this.isAfterSource = options.isAfterSource;
    this.claimedHeight = options.claimedHeight(embedTarget(source));
  }
  override eq(other: MarkdownInline): boolean {
    return (
      other instanceof EmbedInline &&
      other.isAfterSource === this.isAfterSource &&
      other.claimedHeight === this.claimedHeight &&
      super.eq(other)
    );
  }
  /**
   * A note, PDF or media file keeps its DOM as its source shows and hides,
   * so it does not load again or lose its page.
   */
  override updateDOM(
    dom: HTMLElement,
    _view: EditorView,
    from: MarkdownInline,
  ): boolean {
    if (
      embedsImage(this.source) ||
      !(from instanceof EmbedInline) ||
      from.claimedHeight !== this.claimedHeight ||
      !super.eq(from)
    ) {
      return false;
    }
    dom.classList.toggle(AFTER_SOURCE, this.isAfterSource);
    return true;
  }
  protected override sourceStart(view: EditorView, dom: HTMLElement): number {
    const at = view.posAtDOM(dom);
    // Read from the DOM: a kept one is clicked through the widget that made it.
    return dom.classList.contains(AFTER_SOURCE) ? at - this.source.length : at;
  }
  override get estimatedHeight(): number {
    return embedEstimatedHeight(this.source, () => this.claimedHeight);
  }
  /**
   * Explicit `|WxH` missing images paint as short unresolved text. A bare
   * `span` ignores min-height; `inline-block` makes the reserve paint. Only
   * apply when `|WxH` is written — unsized images (selection-inline) must
   * stay in normal inline flow so drag geometry hits line start. Persistent
   * decorations keep estimatedHeight off-viewport for remounts.
   * Note embeds also watch painted height for the measured cache (#125).
   */
  override toDOM(view: EditorView): HTMLElement {
    const node = super.toDOM(view);
    if (this.isAfterSource) {
      node.classList.add(AFTER_SOURCE);
    }
    if (writtenHeight(this.source) !== undefined || embedsHtml(this.source)) {
      const height = this.estimatedHeight;
      if (height > 0) {
        node.style.minHeight = `${height}px`;
        node.style.display = "inline-block";
        node.style.verticalAlign = "text-top";
      }
    }
    watchNoteEmbed(node, this.source);
    return node;
  }
  override destroy(dom: HTMLElement): void {
    unwatchNoteEmbed(dom);
    super.destroy(dom);
  }
}

function registerResourceRefresh(ctx: Context, passes: EmbedPasses): void {
  ctx.on("resources/changed", () => {
    forgetEmbedResources(ctx.resources);
    forgetPdfDocuments();
  });
  // Every pass, nested note embeds included: inline embeds keep their DOM
  // when the page renders again, so `render/changed` would not reach them.
  ctx.on("resources/found", () => {
    for (const embeds of [...passes.values()]) {
      embeds.retryMissing();
    }
  });
  // An embed is the same widget whatever its file contains, so nothing
  // redraws it when the file changes: its pass loads the file again.
  ctx.on("resources/modified", (sources) => {
    forgetEmbedResources(ctx.resources);
    const changed = new Set(sources);
    for (const embeds of [...passes.values()]) {
      embeds.reload(changed);
    }
  });
}

/** What the image zooms are reached by: an image's setup, and a zoom's reset by its key. */
interface EmbedContent {
  prepareImage(host: HTMLElement): void;
  resetZoom(key: string): void;
}

function registerEmbedContent(
  ctx: Context,
  cleanups: Set<() => void>,
): EmbedContent {
  const passes = new EmbedPasses();
  registerResourceRefresh(ctx, passes);
  ctx.on("render/postProcess", (pass) => {
    convertHtmlEmbedBlocks(pass.container);
    if (
      pass.container.querySelector(`[data-resource], ${HTML_MEDIA_PATH}`) ===
      null
    ) {
      return;
    }
    const embeds = enhanceEmbeds({
      pass,
      render: ctx.render,
      resources: ctx.resources,
      passes,
      open: (target, wiki, asText = false) => {
        void ctx.rpc
          .call(links, "open", {
            href: target,
            wiki,
            side: false,
            ...(asText ? { text: true } : {}),
            ...(pass.documentUri === undefined
              ? {}
              : { source: pass.documentUri }),
          })
          .catch((error) => ctx.logger.warn("Open embed failed", error));
      },
      dates: () => ctx.bail("properties/datePreferences"),
    });
    passes.set(pass.container, embeds);
    const cleanup = () => {
      embeds.dispose();
      if (passes.get(pass.container) === embeds) {
        passes.delete(pass.container);
      }
      cleanups.delete(cleanup);
    };
    cleanups.add(cleanup);
    pass.onDispose(cleanup);
  });
  return {
    prepareImage: (host) => passes.prepare(host, ctx.editor.view.dom, cleanups),
    resetZoom: (key) => passes.zooms?.store.reset(key),
  };
}

function registerInsertion(ctx: Context): void {
  ctx.effect(() =>
    ctx.commands.register("editor:insert-embed", () => {
      const view = ctx.editor.view;
      if (view.state.readOnly) {
        return false;
      }
      view.dispatch(wikilinkEdit(view.state, true));
      return true;
    }),
  );
}
