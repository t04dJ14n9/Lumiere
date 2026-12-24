/**
 * How both products write a path inside a Markdown link's parentheses:
 * readable, with only what would break the link percent-encoded, so letters of
 * every script, emoji, `&`, `+`, `,`, `'` and brackets stay as they are.
 *
 * A space or control character ends a bare destination, `(` `)` `<` `>` are
 * its syntax, `\` escapes, a backtick can open a code span, `|` ends a table
 * cell, `#` starts the fragment, `%` starts an escape, and `?` starts a query
 * where a reader takes the destination for a URL.
 *
 * Every space is encoded, the ideographic and no-break ones too: CommonMark
 * reads those as text, but the rename updater, the image embeds and the PDF
 * product's readers end a destination at any of them.
 */
const PATH_UNSAFE = /[%#?()<>|`\\\s\p{Cc}]/gu;
/** A heading or block name after `#`, where `?` is text. */
const FRAGMENT_UNSAFE = /[%#()<>|`\\\s\p{Cc}]/gu;
/** In a `<…>` destination spaces and parentheses are text. */
const ANGLED_UNSAFE = /[%#?<>|`\\\p{Cc}]/gu;
const ANGLED_FRAGMENT_UNSAFE = /[%#<>|`\\\p{Cc}]/gu;
/**
 * A name that reads as an HTML entity (`&amp;`). `&` cannot be encoded, as
 * some readers leave `%26` as written, so the entity's first letter is.
 */
const ENTITY = /&([a-z])(?=[a-z\d]*;)/giu;

function written(text: string, unsafe: RegExp): string {
  return text
    .replace(unsafe, (character) =>
      // `encodeURIComponent` leaves parentheses alone.
      character === "(" || character === ")"
        ? `%${character.charCodeAt(0).toString(16).toUpperCase()}`
        : encodeURIComponent(character),
    )
    .replace(ENTITY, (_, letter: string) => {
      return `&%${letter.charCodeAt(0).toString(16).toUpperCase()}`;
    });
}

/** A file path as a link's destination, or with `angled` inside its `<…>`. */
export function encodeLinkPath(
  path: string,
  { angled = false }: { angled?: boolean } = {},
): string {
  return written(path, angled ? ANGLED_UNSAFE : PATH_UNSAFE);
}

/** One heading or block name as it follows `#` in a destination. */
export function encodeLinkFragment(
  name: string,
  { angled = false }: { angled?: boolean } = {},
): string {
  return written(name, angled ? ANGLED_FRAGMENT_UNSAFE : FRAGMENT_UNSAFE);
}
