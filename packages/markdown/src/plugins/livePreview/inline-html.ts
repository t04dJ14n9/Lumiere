import { Facet } from "@codemirror/state";
import type { SyntaxNodeRef } from "@lezer/common";
import type { RenderService } from "../render/api";
import type { InlineContext } from "./api";
import { htmlElementAt, objectSpan, type HtmlElement } from "./html-elements";
import { HtmlObject } from "./html-widget";

/** What draws an element as an object; without one it stays as source. */
export const htmlRenderer = Facet.define<
  RenderService,
  RenderService | undefined
>({ combine: (values) => values[0] });

/**
 * Whether HTML stays as source, focused or not, as in Obsidian: elements that
 * would load or run something, or only describe a page, are never drawn.
 */
export function isLiteralHtml(source: string): boolean {
  return /^\s*<(?:embed|link|meta|object|script|style|webview)(?=[\s/>]|$)/i.test(
    source,
  );
}

/**
 * Draws the element that starts at `node`. A styled one hides its tags and
 * paints the text between them until the caret is in it; an object stands for
 * the whole element. Returns the span nothing inside of which is to be read
 * as Markdown, drawn or shown.
 */
export function decorateInlineHtml(
  node: SyntaxNodeRef,
  cx: InlineContext,
): { from: number; to: number } | undefined {
  const element = htmlElementAt(cx.state, node);
  if (!element) {
    return undefined;
  }
  if (element.drawing === "styled") {
    decorateStyled(element, cx);
    return undefined;
  }
  const render = cx.state.facet(htmlRenderer);
  if (element.drawing === "source") {
    return element;
  }
  if (!render) {
    return undefined;
  }
  const span = objectSpan(cx.state, element);
  // One over several lines is drawn from a state field: a view plugin may not
  // replace a line break (html-multiline.ts).
  const isOneLine = cx.state.doc.lineAt(span.from).to >= span.to;
  if (isOneLine && !cx.revealed(span.from, span.to)) {
    const source = cx.state.sliceDoc(span.from, span.to);
    const widget = new HtmlObject(cx.state, { source, element, render });
    cx.replace(span.from, span.to, widget);
  }
  return span;
}

function decorateStyled(element: HtmlElement, cx: InlineContext): void {
  const { from, to, openTo, name, style } = element;
  const closeFrom = element.closeFrom!;
  cx.mark(
    openTo,
    closeFrom,
    `md-html md-html-${name}`,
    style ? { style } : undefined,
  );
  if (!cx.revealed(from, to)) {
    cx.hide(from, openTo);
    cx.hide(closeFrom, to);
  }
}
