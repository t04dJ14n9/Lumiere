// Return only the checkbox marker character, leaving labels and whitespace intact.
export function taskMarker(line: string): number | undefined {
  const match =
    /^(?:[ \t]*>[ \t]*)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+\[([^\]])\](?=\s|$)/.exec(
      line,
    );
  return match ? match[0].length - 2 : undefined;
}

/**
 * A task whose text opens with `#`s (`[ ] # Title`): Obsidian draws it as a
 * heading but does not list it as one of the note's. `text` starts at the box;
 * `mark` is where the `#`s start in it.
 */
export function taskHeading(
  text: string,
): { level: number; mark: number } | undefined {
  const match = /^\[[^\]]\][ \t]+(#{1,6})(?: |$)/u.exec(text);
  if (!match) {
    return undefined;
  }
  const level = match[1]!.length;
  return { level, mark: match[0].trimEnd().length - level };
}
