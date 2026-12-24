/**
 * The text Copy Link for Agents writes for a note selection, as
 * docs/agent-handoff-format.md defines it: VSCodian writes it, and
 * VSCodian PDF's agent bridge returns it for the note selection.
 */

/** A longer selection is not quoted in what Copy Link for Agents copies. */
export const MAX_QUOTED_LENGTH = 1000;

/** `text` as it is quoted: line endings `\n`, trailing newlines dropped. */
function quotedText(text: string): string {
  return text.replace(/\r\n?/gu, "\n").replace(/\n+$/u, "");
}

/** Whether Copy Link for Agents quotes `text`: UTF-16 units, before the `> `. */
export function isShortEnoughToQuote(text: string): boolean {
  return quotedText(text).length <= MAX_QUOTED_LENGTH;
}

/**
 * A location as an @-mention names it: quoted when it has a space, as Claude
 * Code reads `@"My Notes/a.md"` (an unquoted mention ends at the first
 * space), else as it is. A location with a `"` stays unquoted: no quoting
 * would read back.
 */
export function mention(location: string): string {
  return location.includes(" ") && !location.includes('"')
    ? `"${location}"`
    : location;
}

/** `@notes/a.md#12-18` (one line: `#12`), with `noteLocation` outside the workspace folder. */
export function noteReference(
  path: string,
  startLine: number,
  endLine: number,
  isDirty: boolean,
): string {
  const lines =
    startLine === endLine ? String(startLine) : `${startLine}-${endLine}`;
  const location = mention(noteLocation(path));
  return isDirty
    ? `${location} (unsaved, lines ${lines})`
    : `@${location}#${lines}`;
}

/**
 * How a reference names a note outside the one workspace folder: a local file
 * by its absolute path as written, `/notes/赠礼.md` or `/My Notes/a.md`, which
 * agents read as it stands (as they read a workspace-relative path with
 * spaces), and anything else by its full URI. A path that would not read back
 * unambiguously (a tab or line break, `#`, `%`, a drive letter, control
 * characters) keeps the URI, `file:///a%23b.md`.
 */
export function noteLocation(uri: string): string {
  // A local file only: `file:///…` with no host, query or fragment.
  const local = /^file:\/\/(\/[^?#]*)$/iu.exec(uri);
  if (!local) {
    return uri;
  }
  let path: string;
  try {
    path = decodeURIComponent(local[1]!);
  } catch {
    return uri;
  }
  const isUnclear = (character: string): boolean =>
    // A space reads as part of the path; other whitespace would break the line.
    (character !== " " && /\s/u.test(character)) ||
    /[#%]/u.test(character) ||
    character.charCodeAt(0) < 0x20 ||
    character.charCodeAt(0) === 0x7f;
  return !path.startsWith("/") ||
    /^\/[A-Za-z]:/u.test(path) ||
    [...path].some(isUnclear)
    ? uri
    : path;
}

/**
 * A note's absolute path, as `noteLocation` writes it, back as a file URI.
 */
export function fileUriOfPath(path: string): string {
  return `file://${path.split("/").map(encodeURIComponent).join("/")}`;
}

/**
 * The selection quoted line by line with `> `: an empty line is a bare `>`,
 * line endings are `\n` and trailing newlines are dropped. Copy Link for
 * Notes quotes the same way, ahead of its link.
 */
export function blockquote(text: string): string {
  const lines = quotedText(text).split("\n");
  return lines.map((line) => (line ? `> ${line}` : ">")).join("\n");
}

/**
 * The reference, a blank line, the selection quoted line by line with `> `,
 * then a newline, so a paste into a chat leaves the caret on a line of its own.
 */
export function notePayload(reference: string, text: string): string {
  return `${reference}\n\n${blockquote(text)}\n`;
}

/**
 * What Copy Link for Agents copies for a note: `notePayload`, or for a long
 * selection the reference alone, which the agent opens to read the lines.
 */
export function copiedNotePayload(reference: string, text: string): string {
  return isShortEnoughToQuote(text)
    ? notePayload(reference, text)
    : `${reference}\n`;
}
