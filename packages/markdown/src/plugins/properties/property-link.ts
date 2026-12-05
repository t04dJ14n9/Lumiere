import MarkdownIt, {
  type MarkdownIt as InlineParser,
  type Token,
} from "markdown-it";
import { wiki } from "../../markdown/html/wiki";
import { isExternalLink } from "../../shared/vault-path";

let parser: InlineParser | undefined;
const nestedLinksOrMedia = new Set([
  "link_open",
  "link_close",
  "wiki_link",
  "wiki_embed",
  "image",
]);

/** A field or pill can display one link. Prose containing links stays editable text. */
export function propertyLink(text: string): string | undefined {
  if (!/^\[[^\r\n]*(?:\)|\]\])$/.test(text)) {
    return undefined;
  }
  // Labels may contain Markdown formatting, but raw HTML stays text.
  parser ??= new MarkdownIt({ html: false }).use(wiki);
  const tokens = parser.parseInline(text, {})[0]?.children ?? [];
  const singleWiki =
    tokens.length === 1 && tokens[0]?.type === "wiki_link" && text !== "[[]]";
  if (singleWiki || styleMarkdownLink(tokens)) {
    return parser.renderer.renderInline(tokens, parser.options, {});
  }
  return undefined;
}

function styleMarkdownLink(tokens: Token[]): boolean {
  const first = tokens[0];
  const href = first?.attrGet("href");
  if (
    first?.type !== "link_open" ||
    tokens.at(-1)?.type !== "link_close" ||
    typeof href !== "string" ||
    href.length === 0 ||
    /^(?:command|data|file|javascript):/i.test(href) ||
    tokens.slice(1, -1).some((token) => nestedLinksOrMedia.has(token.type))
  ) {
    return false;
  }
  first.attrSet(
    "class",
    isExternalLink(href) ? "md-link md-link-external" : "md-link",
  );
  return true;
}
