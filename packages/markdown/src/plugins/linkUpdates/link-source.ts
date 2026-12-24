import {
  encodeLinkFragment,
  encodeLinkPath,
} from "@workshop/agents/link-destination";

/** A link's source text split around the part a rename replaces. */
export interface LinkSource {
  /** `[[`, `![[`, `[text](` or `![alt](`, with any spaces before the path. */
  opening: string;
  /** The path as written, without its `#subpath`. */
  path: string;
  /** `#subpath` as written, or `""`. */
  subpath: string;
  /** Whether a Markdown destination is written in `<…>`. */
  isAngled: boolean;
  /** The alias with its pipe, title or closing brackets after the subpath. */
  closing: string;
}

/**
 * `[[path#subpath|alias]]`. The pipe may be escaped (`\|`) inside a table
 * row, and must stay escaped or the row gains a cell.
 */
const WIKILINK = /^(!?\[\[)(.*?)((?:\\?\|.*)?\]\])$/su;

/**
 * `[text](destination "title")`, the destination bare or in `<…>`. Anchored
 * at both ends, so a bare destination may hold balanced parentheses and
 * quotes: only whitespace ends it, and `Old"note.md` is a valid file name.
 * A title may hold its own closing delimiter backslash-escaped. The text may
 * hold an image, whose `](` does not end it. An image is only ever read
 * whole (the lookahead): were it also read character by character, a link
 * that fails to match would backtrack exponentially in its images.
 */
const MARKDOWN_LINK =
  /^(!?\[(?:!\[(?:\\.|[^\]\\])*\]\([^)]*\)|(?!!\[(?:\\.|[^\]\\])*\]\([^)]*\)).)*?\]\(\s*)(<[^>\n]*>|\S+?)((?:\s+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^)\\]|\\.)*\)))?\s*\))$/su;

/** The parts of a wikilink or inline Markdown link, or `undefined`. */
export function linkSource(original: string): LinkSource | undefined {
  const wikilink = WIKILINK.exec(original);
  if (wikilink) {
    const [, opening = "", inner = "", closing = ""] = wikilink;
    return { opening, ...splitAtHash(inner), isAngled: false, closing };
  }
  const markdown = MARKDOWN_LINK.exec(original);
  if (!markdown) {
    return undefined;
  }
  const [, opening = "", destination = "", closing = ""] = markdown;
  const isAngled = destination.startsWith("<");
  const written = isAngled ? destination.slice(1, -1) : destination;
  return { opening, ...splitAtHash(written), isAngled, closing };
}

/** Path and `#subpath` exactly as written, spaces included. */
function splitAtHash(written: string): { path: string; subpath: string } {
  const hash = written.indexOf("#");
  return hash < 0
    ? { path: written, subpath: "" }
    : { path: written.slice(0, hash), subpath: written.slice(hash) };
}

/** `source` with a new path and subpath, written in its own form. */
export function formatLinkSource(
  source: LinkSource,
  path: string,
  subpath: string,
): string {
  if (source.opening.endsWith("[[")) {
    return `${source.opening}${path}${subpath}${source.closing}`;
  }
  const angled = source.isAngled;
  const written = `${encodeLinkPath(path, { angled })}${reencoded(subpath, angled)}`;
  const destination = angled ? `<${written}>` : written;
  return `${source.opening}${destination}${source.closing}`;
}

/**
 * A destination's `#subpath`, as it is written now. A PDF's `page=2` and
 * `:~:text=` have an encoding of their own, and a part that does not decode
 * is left as it is.
 */
function reencoded(subpath: string, angled: boolean): string {
  if (/[=&]|:~:/u.test(subpath)) {
    return subpath;
  }
  return subpath
    .split("#")
    .map((part) => {
      try {
        return encodeLinkFragment(decodeURIComponent(part), { angled });
      } catch {
        return part;
      }
    })
    .join("#");
}
