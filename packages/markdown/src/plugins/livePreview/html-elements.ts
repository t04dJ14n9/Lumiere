import type { EditorState } from "@codemirror/state";
import type { SyntaxNode, SyntaxNodeRef, Tree } from "@lezer/common";
import { isSelfClosed, VOID_NAMES } from "../../markdown/dialect/html-pairs";
import { decodeMarkdownText } from "../../markdown/html/helpers";
import { documentTree } from "./document-tree";

/**
 * The HTML elements written inside a line. Lezer gives each tag as an
 * `HTMLTag` sibling; here they are paired, and each element gets the way
 * Live Preview draws it.
 */
export interface HtmlElement {
  from: number;
  to: number;
  /** The end of the opening tag, which is the whole of a void element. */
  openTo: number;
  /** The start of the closing tag, when there is one. */
  closeFrom?: number;
  name: string;
  /**
   * `styled`: the tags hide and the text between them stays editable.
   * `object`: the rendered HTML stands for the whole element.
   * `source`: never drawn.
   */
  drawing: "styled" | "object" | "source";
  /** What a styled element's opening tag asks its text to look like. */
  style: string;
}

/** Text tags drawn in place while their attributes only style the text. */
const STYLED = new Set(
  "kbd u ins s del mark sub sup b strong i em small span font".split(" "),
);
/**
 * Never drawn, the source stays: what would run or load something (`embed`,
 * `object`, `script`, `webview`), and what would speak for the whole page
 * (`link`, `meta`, `style`).
 */
const NEVER_DRAWN = new Set([
  "embed",
  "object",
  "script",
  "webview",
  "link",
  "meta",
  "style",
]);

/** Elements that take a row of their own, as in Obsidian. */
const BLOCK_NAMES = new Set(
  (
    "address article aside audio blockquote caption center col colgroup dd " +
    "details dialog div dl dt fieldset figcaption figure footer form header " +
    "hgroup hr li main menu nav ol p pre search summary table tbody td " +
    "template tfoot th thead tr ul area"
  ).split(" "),
);

/** A custom name (`my-tag`, `h1`) is a block too, as in Obsidian. */
export function isBlockElement(name: string): boolean {
  return BLOCK_NAMES.has(name) || /[\d-]/u.test(name);
}

/**
 * The text styling an opening tag passes on in place. The content is the
 * editor's own DOM, so nothing that could move or cover it, or fetch, may get
 * through: an element asking for more is drawn as an object, sanitized.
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

/** Attributes that change nothing in place, beside `style` and `color`. */
const INERT_ATTRIBUTE = /^(?:style|color|data-.*|on.*)$/u;

/**
 * The text styling of an opening tag (`style`, after a `<font>`'s `color`), or
 * undefined when the tag asks for anything an in-place element cannot do.
 */
function textStyle(name: string, tag: string): string | undefined {
  const attributes = tagAttributes(tag);
  if ([...attributes.keys()].some((key) => !INERT_ATTRIBUTE.test(key))) {
    return undefined;
  }
  const declarations = (attributes.get("style") ?? "").split(";");
  const color = attributes.get("color");
  if (name === "font" && color) {
    // As HTML reads it, a bare six-digit colour needs no `#`.
    declarations.unshift(`color:${color.replace(/^(?=[\da-f]{6}$)/iu, "#")}`);
  }
  const allowed: string[] = [];
  for (const declaration of declarations.filter((each) => each.trim())) {
    const colon = declaration.indexOf(":");
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration.slice(colon + 1).trim();
    if (!STYLE_PROPERTIES.has(property) || !STYLE_VALUE.test(value)) {
      return undefined;
    }
    allowed.push(`${property}: ${value}`);
  }
  return allowed.join("; ");
}

function drawing(
  name: string,
  tag: string,
  isPair: boolean,
): Pick<HtmlElement, "drawing" | "style"> {
  if (NEVER_DRAWN.has(name)) {
    return { drawing: "source", style: "" };
  }
  const style = isPair && STYLED.has(name) ? textStyle(name, tag) : undefined;
  return style === undefined
    ? { drawing: "object", style: "" }
    : { drawing: "styled", style };
}

interface Tag {
  from: number;
  to: number;
  name: string;
  text: string;
}

function element(open: Tag, close?: Tag): HtmlElement {
  return {
    from: open.from,
    to: close?.to ?? open.to,
    openTo: open.to,
    ...(close && { closeFrom: close.from }),
    name: open.name,
    ...drawing(open.name, open.text, close !== undefined),
  };
}

/**
 * Pairs the tags that are children of `parent`, in one pass. A closing tag
 * closes the nearest open element of its own name; what was opened after that
 * one is never closed, so it is no element, and neither is a closing tag with
 * nothing of its name open.
 */
function pairTags(
  state: EditorState,
  parent: SyntaxNode,
): Map<number, HtmlElement> {
  const found = new Map<number, HtmlElement>();
  const open: Tag[] = [];
  // Where in `open` each name stands, so a paragraph of unclosed tags costs
  // no more than one of closed ones.
  const openByName = new Map<string, number[]>();
  for (let node = parent.firstChild; node; node = node.nextSibling) {
    if (node.name !== "HTMLTag") {
      continue;
    }
    const text = state.sliceDoc(node.from, node.to);
    const [, slash, written] = /^<(\/?)([a-z][\w-]*)/iu.exec(text) ?? [];
    if (!written) {
      continue;
    }
    const name = written.toLowerCase();
    const tag = { from: node.from, to: node.to, name, text };
    if (!slash) {
      if (VOID_NAMES.has(name) || isSelfClosed(text)) {
        found.set(tag.from, element(tag));
      } else {
        const at = openByName.get(name) ?? [];
        at.push(open.length);
        openByName.set(name, at);
        open.push(tag);
      }
      continue;
    }
    const index = openByName.get(name)?.at(-1);
    if (index === undefined) {
      continue;
    }
    const opener = open[index]!;
    for (const unclosed of open.splice(index)) {
      openByName.get(unclosed.name)!.pop();
    }
    found.set(opener.from, element(opener, tag));
  }
  return found;
}

function isQuoted(node: SyntaxNode): boolean {
  for (let at: SyntaxNode | null = node; at; at = at.parent) {
    if (at.name === "Blockquote") {
      return true;
    }
  }
  return false;
}

const cache = new WeakMap<Tree, Map<string, Map<number, HtmlElement>>>();

/**
 * The elements whose tags are children of `parent` (a paragraph, a heading, a
 * cell, or emphasis or link text in one), keyed by where each starts. An
 * image's alternative text holds none, and in a quote an element stays on one
 * line.
 */
export function htmlElements(
  state: EditorState,
  tree: Tree,
  parent: SyntaxNode,
): ReadonlyMap<number, HtmlElement> {
  let parents = cache.get(tree);
  if (!parents) {
    parents = new Map();
    cache.set(tree, parents);
  }
  const key = `${parent.name}:${parent.from}:${parent.to}`;
  let found = parents.get(key);
  if (!found) {
    found = parent.name === "Image" ? new Map() : pairTags(state, parent);
    if (found.size > 0 && isQuoted(parent)) {
      for (const [from, each] of found) {
        if (state.doc.lineAt(from).to < each.to) {
          found.delete(from);
        }
      }
    }
    parents.set(key, found);
  }
  return found;
}

/** The element whose opening tag `node` is, or which it is by itself. */
export function htmlElementAt(
  state: EditorState,
  node: SyntaxNodeRef,
): HtmlElement | undefined {
  if (node.name !== "HTMLTag") {
    return undefined;
  }
  const parent = node.node.parent!;
  return htmlElements(state, state.field(documentTree), parent).get(node.from);
}

/**
 * What an object stands for: its element, or the whole lines when only white
 * space is beside the element on them, as in Obsidian.
 */
export function objectSpan(
  state: EditorState,
  { from, to }: { from: number; to: number },
): { from: number; to: number } {
  const first = state.doc.lineAt(from);
  const last = state.doc.lineAt(to);
  return !state.sliceDoc(first.from, from).trim() &&
    !state.sliceDoc(to, last.to).trim()
    ? { from: first.from, to: last.to }
    : { from, to };
}
