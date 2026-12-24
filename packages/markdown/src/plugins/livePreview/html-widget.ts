import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { t } from "@workshop/l10n";
import {
  MarkdownInline,
  type InlineClick,
} from "../../webview/ui/inline-widget";
import {
  paintedMarkdownHeight,
  unwatchMarkdownBlock,
  watchMarkdownBlock,
} from "../../webview/ui/markdown-block-height";
import { mustMeasureLines } from "../../webview/ui/widget-measure";
import type { RenderService } from "../render/api";
import { renderRevision } from "./blocks";
import { selectOnSingleClick } from "./html-click";
import { VOID_NAMES } from "../../markdown/dialect/html-pairs";
import { isBlockElement, type HtmlElement } from "./html-elements";

const SELECT_ELEMENT: InlineClick = {
  select: (source) => ({ from: 0, to: source.length }),
};

/** Elements whose height is known only once their content has loaded. */
const MEDIA = /<(?:img|picture|video|audio|iframe)\b/iu;
/** The line holding an object changed height: have it read again. */
function measureAgain(view: EditorView): void {
  mustMeasureLines(view);
  view.requestMeasure();
}

/** A complete HTML element of a line, drawn from its source. */
export class HtmlObject extends MarkdownInline {
  private readonly name: string;
  /**
   * Rendering changed (a feature arrived, Embeds among them): what was drawn
   * before is drawn again, as rendered blocks are.
   */
  private readonly revision: number;

  constructor(
    state: EditorState,
    drawn: {
      source: string;
      element: Pick<HtmlElement, "name">;
      render: RenderService;
    },
  ) {
    super(drawn.source, drawn.render, SELECT_ELEMENT);
    this.name = drawn.element.name;
    this.revision = state.field(renderRevision, false) ?? 0;
  }

  override eq(other: MarkdownInline): boolean {
    return (
      other instanceof HtmlObject &&
      other.revision === this.revision &&
      super.eq(other)
    );
  }

  private get isBlock(): boolean {
    return isBlockElement(this.name);
  }

  override get lineBreaks(): number {
    return this.source.match(/<br\b/giu)?.length ?? 0;
  }

  override get estimatedHeight(): number {
    return paintedMarkdownHeight(this.source) ?? -1;
  }

  override toDOM(view: EditorView): HTMLElement {
    const node = super.toDOM(view);
    selectOnSingleClick(node, () => this.selectSource(view, node));
    node.classList.add("md-html-object");
    node.classList.toggle("md-html-block", this.isBlock);
    const isMedia = MEDIA.test(this.source);
    node.classList.toggle("md-html-media", isMedia);
    if (isMedia || this.isBlock) {
      this.holdHeight(view, node);
    }
    // Content that opens or loads later changes the line's height.
    for (const type of ["toggle", "load", "loadedmetadata", "error"]) {
      node.addEventListener(
        type,
        () => {
          node.style.minHeight = "";
          measureAgain(view);
        },
        true,
      );
    }
    return node;
  }

  /**
   * Drawn again (scrolled back into view), it keeps the height it was painted
   * at until its image has loaded, so the text below stays where it is.
   */
  private holdHeight(view: EditorView, node: HTMLElement): void {
    const height = paintedMarkdownHeight(this.source);
    if (height !== undefined && MEDIA.test(this.source)) {
      node.style.minHeight = `${height}px`;
    }
    watchMarkdownBlock(node, this.source);
  }

  protected override renderContext() {
    return { html: true };
  }

  /**
   * An element the sanitizer empties stays as its source rather than vanish
   * (a void one, `<wbr>`, has nothing to show to begin with).
   */
  protected override rendered(node: HTMLElement, view: EditorView): void {
    const isEmpty = !node.firstElementChild && !node.textContent?.trim();
    if (isEmpty && !VOID_NAMES.has(this.name)) {
      node.textContent = this.source;
      node.classList.add("md-html-source");
      node.classList.remove("md-html-block");
    } else if (this.isBlock) {
      node.append(this.editButton(view, node));
    }
    measureAgain(view);
  }

  private editButton(view: EditorView, node: HTMLElement): HTMLButtonElement {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "edit-block";
    edit.textContent = t("Edit");
    edit.setAttribute("aria-label", t("Edit HTMLBlock source"));
    edit.addEventListener("click", () => this.selectSource(view, node));
    return edit;
  }

  /**
   * Copy and Cut reach an object only with text selected inside it, which the
   * browser holds: CodeMirror would copy its own selection, or the caret's line.
   */
  override ignoreEvent(event: Event): boolean {
    return (
      event.type === "copy" || event.type === "cut" || super.ignoreEvent(event)
    );
  }

  /** The press selects nothing here: `selectOnSingleClick` answers the click. */
  protected override onPress(): void {}

  override destroy(node: HTMLElement): void {
    unwatchMarkdownBlock(node);
    super.destroy(node);
  }
}
