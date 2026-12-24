/**
 * What a link to a heading whose text is `text` holds after its `#`, as
 * Obsidian writes it: the characters a link cannot carry (`:`, `#`, `|`, `^`,
 * `\`, line breaks, `%%`, `[[`, `]]`) become spaces, and runs of spaces one.
 * Links still reach the heading: they are matched with punctuation read as
 * spaces. Empty when nothing of the text is left for a link.
 */
export function headingSubpath(text: string): string {
  return text
    .replace(/[:#|^\\\r\n]|%%|\[\[|\]\]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}
