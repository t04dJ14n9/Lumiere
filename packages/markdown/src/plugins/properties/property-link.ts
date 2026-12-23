import MarkdownIt, {
  type MarkdownIt as InlineParser,
  type Token,
} from "markdown-it";
import { attr, escape } from "../../markdown/html/helpers";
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

const webAddress = /^(?:https?:\/\/|mailto:)\S+$/i;
// The part before the @ is RFC 5322's dot-atom, with the letters and digits of
// every script as RFC 6531 allows; the domain is an ASCII host name.
const localAtom = /^[\p{L}\p{M}\p{N}!#$%&'*+/=?^_`{|}~-]+$/u;
const domainLabel = /^[a-z\d-]+$/i;
const topLevelDomain = /^[a-z]{2,}$/i;

/** A field or pill can display one link. Prose containing links stays editable text. */
export function propertyLink(text: string): string | undefined {
  if (webAddress.test(text)) {
    return addressLink(text, text);
  }
  const mailto = mailtoAddress(text);
  if (mailto) {
    return addressLink(mailto, text);
  }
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

/** The `mailto:` URL of a value that is one email address and nothing else. */
function mailtoAddress(value: string): string | undefined {
  const [local = "", domain, ...extra] = value.split("@");
  if (domain === undefined || extra.length > 0) {
    return undefined;
  }
  const labels = domain.split(".");
  const isAddress =
    local.split(".").every((atom) => localAtom.test(atom)) &&
    labels.length >= 2 &&
    labels.every((label) => domainLabel.test(label)) &&
    topLevelDomain.test(labels.at(-1) ?? "");
  if (!isAddress) {
    return undefined;
  }
  // Left raw, these would be read as URL syntax and change the recipient.
  return `mailto:${local.replace(/[%/?#]/g, encodeURIComponent)}@${domain}`;
}

/** A bare address is its own label, so nothing in it is read as Markdown. */
function addressLink(href: string, label: string): string {
  parser ??= new MarkdownIt({ html: false }).use(wiki);
  return `<a${attr("href", parser.normalizeLink(href))} class="md-link md-link-external">${escape(label)}</a>`;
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
