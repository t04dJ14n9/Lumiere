import type { EditorState } from "@codemirror/state";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import { decodeMarkdownText } from "../../markdown/html/helpers";
import type { InlineContext } from "./api";

/** Inline HTML elements Live Preview draws in place, as Obsidian does. */
const STYLED_TAGS = new Set([
  "kbd",
  "u",
  "ins",
  "s",
  "del",
  "mark",
  "sub",
  "sup",
  "b",
  "strong",
  "i",
  "em",
  "small",
  "span",
  "font",
]);

/**
 * The text styling an opening tag passes on. The content is the editor's own
 * DOM, so nothing that could move or cover it, or fetch, may get through.
 */
const STYLE_PROPERTIES = new Set([
  "color",
  "background-color",
  "font-weight",
  "font-style",
  "text-decoration",
]);
/** Colours, keywords and numbers; no quotes, escapes or addresses. */
const STYLE_VALUE = /^(?!.*url\s*\()[\w\s#%(),.!+/-]+$/iu;
const ATTRIBUTE =
  /\s([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/gu;

/**
 * The element name of an opening tag such as `<kbd>` or `<kbd class="x">`.
 * Attributes are allowed (Obsidian Live Preview still styles the content and
 * hides both tags); self-closing and end tags are rejected.
 */
function openingName(tag: string): string | undefined {
  // Self-closing forms (`<br/>`, `<kbd />`) are not openers for a pair.
  if (/\/\s*>$/u.test(tag)) {
    return undefined;
  }
  const name = /^<([a-z]+)(?:\s[^>]*)?>$/i.exec(tag)?.[1]?.toLowerCase();
  return name && STYLED_TAGS.has(name) ? name : undefined;
}

function tagAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const [, name = "", double, single, bare] of tag.matchAll(ATTRIBUTE)) {
    const key = name.toLowerCase();
    // HTML keeps the first of a repeated attribute.
    if (!attributes.has(key)) {
      attributes.set(key, decodeMarkdownText(double ?? single ?? bare ?? ""));
    }
  }
  return attributes;
}

/** The allowed part of a tag's `style`, after a `<font>`'s `color`. */
function textStyle(name: string, tag: string): string {
  const attributes = tagAttributes(tag);
  const declarations = (attributes.get("style") ?? "").split(";");
  const color = attributes.get("color");
  if (name === "font" && color) {
    // As HTML reads it, a bare six-digit colour needs no `#`.
    declarations.unshift(`color:${color.replace(/^(?=[\da-f]{6}$)/iu, "#")}`);
  }
  return declarations
    .flatMap((declaration) => {
      const colon = declaration.indexOf(":");
      const property = declaration.slice(0, colon).trim().toLowerCase();
      const value = declaration.slice(colon + 1).trim();
      return STYLE_PROPERTIES.has(property) && STYLE_VALUE.test(value)
        ? [`${property}: ${value}`]
        : [];
    })
    .join("; ");
}

/**
 * A `<kbd>…</kbd>`-style pair in a paragraph (attributes on the opener
 * allowed): its content takes the element's look and the opener's text
 * styling, and both tags hide until the caret is in the pair.
 */
export function decorateInlineHtml(
  node: SyntaxNodeRef,
  cx: InlineContext,
): void {
  if (node.name !== "HTMLTag") {
    return;
  }
  const end = inlineHtmlEnd(node.node, cx.state);
  if (end === undefined) {
    return;
  }
  const tag = cx.state.sliceDoc(node.from, node.to);
  const name = openingName(tag)!;
  const closingFrom = end - name.length - 3;
  const style = textStyle(name, tag);
  cx.mark(
    node.to,
    closingFrom,
    `md-html md-html-${name}`,
    style ? { style } : undefined,
  );
  if (!cx.revealed(node.from, end)) {
    cx.hide(node.from, node.to);
    cx.hide(closingFrom, end);
  }
}

/** Lezer exposes HTML tags as siblings; pair them for decoration and reveal. */
export function inlineHtmlEnd(
  node: SyntaxNode,
  state: EditorState,
): number | undefined {
  if (node.name !== "HTMLTag") {
    return undefined;
  }
  const name = openingName(state.sliceDoc(node.from, node.to));
  if (!name) {
    return undefined;
  }
  let depth = 1;
  for (let next = node.nextSibling; next; next = next.nextSibling) {
    if (next.name !== "HTMLTag") {
      continue;
    }
    const tag = state.sliceDoc(next.from, next.to).toLowerCase();
    if (openingName(tag) === name) {
      depth++;
    } else if (tag === `</${name}>`) {
      depth--;
      if (depth === 0) {
        return next.to;
      }
    }
  }
  return undefined;
}
