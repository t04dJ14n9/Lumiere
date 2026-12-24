import type { Range, EditorState } from "@codemirror/state";
import { Decoration } from "@codemirror/view";
import type { DecorationSet, WidgetType } from "@codemirror/view";
import { linkDestination } from "../../markdown/html/helpers";
import { documentTree } from "./document-tree";
import {
  decoratePersistentOffViewport,
  inlineRenderers,
  inlineRevealRange,
  revealed,
} from "./registry";
import { decorateListItem } from "./lists";
import { decorateTaskHeading } from "./task-heading";
import { decorateInlineHtml } from "./inline-html";
import { bareUrlTarget, linkClass } from "./link-style";
import { decorateBlockId } from "./block-id";
import { decorateHighlightColour, highlightClass } from "./highlight-colour";
import { decorateCodeLines } from "./code-lines";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import type { InlineContext } from "./api";
import { isUnresolved } from "../links/api";
import type { OffscreenDrawing, OffscreenReuse } from "./offscreen-reuse";
const inlineClasses: Readonly<Record<string, string>> = {
  Highlight: "md-highlight",
  StrongEmphasis: "md-strong",
  Emphasis: "md-emphasis",
  Strikethrough: "md-strike",
  InlineCode: "md-inline-code",
};

function isInListItem(node: SyntaxNode): boolean {
  for (let at = node.parent; at; at = at.parent) {
    if (at.name === "ListItem") {
      return true;
    }
  }
  return false;
}

/** The number of quotes around a node, counting the node itself. */
function quoteDepth(node: SyntaxNode | null): number {
  let depth = 0;
  for (let current = node; current; current = current.parent) {
    if (current.name === "Blockquote") {
      depth++;
    }
  }
  return depth;
}

export function inlineDecorations(
  state: EditorState,
  visibleRanges: readonly { from: number; to: number }[],
  offscreen?: { reuse?: OffscreenReuse; drawing?: OffscreenDrawing },
): DecorationSet {
  const builder = new InlineDecorations(state);
  for (const visible of visibleRanges) {
    state.field(documentTree).iterate({
      from: visible.from,
      to: visible.to,
      enter: (node) => builder.decorate(node, visible),
    });
  }
  // Persistent inline widgets (tall embeds) must stay in the decoration set
  // off-viewport: otherwise estimatedHeight never reaches the height map and
  // a remount collapses the line to ~one text line (#117 gap).
  builder.visible = undefined;
  const drawing = decoratePersistentOffViewport(
    state,
    builder,
    visibleRanges,
    offscreen?.reuse,
  );
  if (offscreen) {
    offscreen.drawing = drawing;
  }
  return Decoration.set(builder.ranges, true);
}

class InlineDecorations implements InlineContext {
  readonly ranges: Range<Decoration>[] = [];
  visible: { from: number; to: number } | undefined;
  private readonly lines = new Set<string>();
  /** The last HTML element whose inside is not Markdown: its span. */
  private literal: { from: number; to: number } | undefined;
  constructor(readonly state: EditorState) {}

  revealed = (from: number, to: number): boolean => {
    const range = inlineRevealRange(this.state, from, to);
    return revealed(this.state, range.from, range.to);
  };
  mark = (
    from: number,
    to: number,
    cls: string,
    attributes?: Record<string, string>,
  ): void => {
    if (from < to) {
      this.ranges.push(
        Decoration.mark({
          class: cls,
          ...(attributes && { attributes }),
        }).range(from, to),
      );
    }
  };
  /**
   * Line by line: a plugin may not replace a line break. CodeMirror throws, and
   * nothing in the note is drawn any more.
   */
  hide = (from: number, to: number): void => {
    for (let at = from; at < to;) {
      const end = Math.min(to, this.state.doc.lineAt(at).to);
      if (at < end) {
        this.ranges.push(Decoration.replace({}).range(at, end));
      }
      at = end + 1;
    }
  };
  /** The widget stands on the first line; the rest of the source is hidden. */
  replace = (from: number, to: number, widget: WidgetType): void => {
    const end = Math.min(to, this.state.doc.lineAt(from).to);
    this.ranges.push(Decoration.replace({ widget }).range(from, end));
    this.hide(end, to);
  };
  widgetAfter = (at: number, widget: WidgetType): void => {
    this.ranges.push(Decoration.widget({ widget, side: 1 }).range(at));
  };
  line = (
    at: number,
    cls: string,
    attributes?: Record<string, string>,
  ): void => {
    const from = this.state.doc.lineAt(at).from;
    if (this.lines.has(`${from}:${cls}`)) {
      return;
    }
    this.lines.add(`${from}:${cls}`);
    this.ranges.push(
      Decoration.line({ class: cls, ...(attributes && { attributes }) }).range(
        from,
      ),
    );
  };

  decorate(
    node: SyntaxNodeRef,
    visible: { from: number; to: number },
  ): false | undefined {
    const { name, from, to } = node;
    if (this.literal && from >= this.literal.from && to <= this.literal.to) {
      return false;
    }
    this.visible = visible;
    const custom = this.state
      .facet(inlineRenderers)
      .find((renderer) => renderer.nodes.includes(name));
    if (custom) {
      custom.decorate(node, this);
      return false;
    }
    const cls = inlineClasses[name];
    if (cls) {
      this.mark(
        from,
        to,
        name === "Highlight" ? highlightClass(this.state, from) : cls,
      );
    }
    if (name === "ObsidianComment") {
      this.mark(from, to, "md-comment");
      return false;
    }
    if (name === "Escape" && !this.lineRevealed(from)) {
      this.hide(from, from + 1);
    }
    if (name === "Comment" || name === "CommentBlock") {
      this.markHtmlComments(from, to);
    }
    decorateListItem(node, this, visible);
    decorateTaskHeading(node, this);
    this.literal = decorateInlineHtml(node, this) ?? this.literal;
    decorateBlockId(node, this);
    decorateHighlightColour(node, this);
    this.decorateHeading(node);
    this.decorateBlockLines(node, visible);
    decorateCodeLines(node, this, visible);
    this.decorateRule(node);
    this.decorateLink(node);
    this.decorateBareUrl(node);
    this.hideSyntax(node);
    return undefined;
  }

  private decorateHeading(node: SyntaxNodeRef): void {
    const level = /^(?:ATX|Setext)Heading([1-6])$/.exec(node.name)?.[1];
    if (!level) {
      return;
    }
    // In a list item only the heading's text is large, as in Obsidian: the
    // bullet and indent, both in em, stay those of the items beside it.
    if (isInListItem(node.node)) {
      this.mark(node.from, node.to, `md-list-heading md-h${level}`);
      return;
    }
    // Line 1 gets no space above it (headings.ts marks its number too).
    const isFirstLine = this.state.doc.lineAt(node.from).number === 1;
    const position = isFirstLine ? " is-first-line" : "";
    this.line(node.from, `md-heading md-h${level}${position}`);
  }

  /** A comment block also holds what follows `-->` on its last line. */
  private markHtmlComments(from: number, to: number): void {
    const source = this.state.sliceDoc(from, to);
    for (const match of source.matchAll(/<!--[\s\S]*?(?:-->|$)/g)) {
      this.mark(
        from + match.index,
        from + match.index + match[0].length,
        "md-comment",
      );
    }
  }

  /**
   * A thematic break stays one line of the same height, as in Obsidian: the
   * rule is drawn on the line, and the caret shows its source in its place.
   */
  private decorateRule(node: SyntaxNodeRef): void {
    if (node.name !== "HorizontalRule") {
      return;
    }
    if (this.lineRevealed(node.from)) {
      this.line(node.from, "md-hr-line is-revealed");
      this.mark(node.from, node.to, "md-syntax-mark");
      return;
    }
    this.line(node.from, "md-hr-line");
    this.hide(node.from, node.to);
  }

  private decorateBlockLines(
    node: SyntaxNodeRef,
    visible: { from: number; to: number },
  ): void {
    const classes: Readonly<Record<string, string>> = {
      Blockquote: "md-quote",
      FencedCode: "md-code-line",
      Table: "md-table-source",
    };
    const cls = classes[node.name];
    // A nested quote's lines are decorated with the outermost quote.
    if (!cls || (node.name === "Blockquote" && quoteDepth(node.node) > 1)) {
      return;
    }
    for (
      let pos = Math.max(node.from, visible.from);
      pos <= Math.min(node.to, visible.to);
    ) {
      const current = this.state.doc.lineAt(pos);
      // A revealed quote line shows its dim `>` in place of the bar.
      const revealedQuote =
        node.name === "Blockquote" && this.lineRevealed(pos);
      this.line(
        pos,
        revealedQuote ? `${cls} is-revealed` : cls,
        this.lineAttributes(node.name, current.to),
      );
      pos = current.to + 1;
    }
  }

  /** Each quote level draws its own bar, as in Obsidian. */
  private lineAttributes(
    name: string,
    lineEnd: number,
  ): Record<string, string> | undefined {
    if (name !== "Blockquote") {
      return undefined;
    }
    const inner = this.state.field(documentTree).resolveInner(lineEnd, -1);
    return { style: `--quote-depth: ${Math.max(1, quoteDepth(inner))}` };
  }

  private decorateLink(node: SyntaxNodeRef): void {
    if (node.name !== "Link") {
      return;
    }
    const { from, to } = node;
    const url = node.node.getChild("URL");
    if (!url && !node.node.getChild("LinkLabel")) {
      return;
    }
    const closingLabel = node.node.getChildren("LinkMark")[1];
    const isRendered = !this.revealed(from, to);
    const href = url
      ? linkDestination(this.state.sliceDoc(url.from, url.to))
      : undefined;

    // Rendered labels: plain click reveals source (BH-020); Mod-click opens.
    // When revealed, mark the full [label](url) span with data-href so Mod-click
    // and Mod-hover preview work anywhere on the link syntax.
    const unresolved = !!href && isUnresolved(this.state, href);
    this.markLink(
      isRendered ? from + 1 : from,
      isRendered ? (closingLabel?.from ?? to) : to,
      linkClass(isRendered, href ?? "", unresolved),
      href,
    );
    if (isRendered) {
      if (closingLabel) {
        this.hide(closingLabel.from, to);
      }
      this.hide(from, from + 1);
    }
  }

  /**
   * Inclusive, so that what is drawn at either end of the link's text (an HTML
   * element, a picture, a formula) is part of the link too.
   */
  private markLink(
    from: number,
    to: number,
    cls: string,
    href: string | undefined,
  ): void {
    if (from < to) {
      const attributes = href ? { "data-href": href } : undefined;
      this.ranges.push(
        Decoration.mark({
          class: cls,
          inclusive: true,
          ...(attributes && { attributes }),
        }).range(from, to),
      );
    }
  }

  /** URLs written as text (`https://…`, `www.…`, `<…>`) are links, as in Obsidian. */
  private decorateBareUrl(node: SyntaxNodeRef): void {
    const parent = node.node.parent;
    if (
      node.name !== "URL" ||
      parent?.name === "Link" ||
      parent?.name === "Image"
    ) {
      return;
    }
    const { from, to } = node;
    const element = parent?.name === "Autolink" ? parent : node;
    const isRendered = !this.revealed(element.from, element.to);
    this.mark(from, to, isRendered ? "md-link md-link-rendered" : "md-link", {
      "data-href": bareUrlTarget(this.state.sliceDoc(from, to)),
    });
    if (isRendered && parent?.name === "Autolink") {
      this.hide(parent.from, from);
      this.hide(to, parent.to);
    }
  }

  private lineRevealed(at: number): boolean {
    const line = this.state.doc.lineAt(at);
    return revealed(this.state, line.from, line.to);
  }

  private hideSyntax(node: SyntaxNodeRef): void {
    const { name, from, to } = node;
    const parent = node.node.parent;
    if (!SYNTAX_MARKS.includes(name) || !parent) {
      return;
    }
    if (name === "CodeMark" && parent.name !== "InlineCode") {
      return;
    }
    // Revealed syntax stays faint, as in Obsidian, so the text reads first.
    if (this.syntaxRevealed(name, from, to, parent)) {
      this.markRevealedSyntax(name, from, to, parent);
      return;
    }
    // A setext underline is its own line; Obsidian keeps it, faint.
    if (name === "HeaderMark" && parent.name.startsWith("SetextHeading")) {
      this.mark(from, to, "md-setext-mark");
      return;
    }
    const trail =
      ["HeaderMark", "QuoteMark"].includes(name) &&
      this.state.sliceDoc(to, to + 1) === " "
        ? 1
        : 0;
    this.hide(from, to + trail);
  }

  private emptyAtxHeading(
    name: string,
    from: number,
    to: number,
    parent: SyntaxNodeRef["node"],
  ): boolean {
    return (
      name === "HeaderMark" &&
      parent.name.startsWith("ATXHeading") &&
      this.state.doc.lineAt(from).text.trim() ===
        this.state.sliceDoc(from, to).trim()
    );
  }

  private syntaxRevealed(
    name: string,
    from: number,
    to: number,
    parent: SyntaxNodeRef["node"],
  ): boolean {
    if (["QuoteMark", "HeaderMark"].includes(name)) {
      return (
        this.lineRevealed(from) || this.emptyAtxHeading(name, from, to, parent)
      );
    }
    return this.revealed(parent.from, parent.to);
  }

  private markRevealedSyntax(
    name: string,
    from: number,
    to: number,
    parent: SyntaxNodeRef["node"],
  ): void {
    this.mark(from, to, "md-syntax-mark");
    // Obsidian atxHeaderRE = /^(#+)(?: |$)/ includes at most one delimiter space.
    if (
      name === "HeaderMark" &&
      parent.name.startsWith("ATXHeading") &&
      from === parent.from &&
      this.state.sliceDoc(to, to + 1) === " "
    ) {
      this.mark(to, to + 1, "md-header-space");
    }
  }
}

const SYNTAX_MARKS = [
  "EmphasisMark",
  "StrikethroughMark",
  "HeaderMark",
  "CodeMark",
  "QuoteMark",
  "HighlightMark",
];

export { bareUrlTarget, linkClass } from "./link-style";
