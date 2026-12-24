import {
  decodeScalarText,
  encodeScalarText,
  frontmatterScalars,
  type FrontmatterScalar,
} from "../../markdown/metadata/frontmatter";

/** A link to rewrite in a note, by source offsets. */
export interface LinkRewrite {
  from: number;
  to: number;
  /**
   * The link's new text from its current text, both as the note means them:
   * inside a quoted property value, unescaped.
   */
  rewrite(original: string): string;
}

export interface OffsetEdit {
  from: number;
  to: number;
  insert: string;
}

/**
 * Edits that rewrite links without breaking the note's YAML. A link in the
 * body is replaced as it is. A link that is a property's value is escaped
 * for the value's quoting (`'` doubled in single quotes, `"` and `\` escaped
 * in double quotes); such a value is never a plain one, which YAML reads as a
 * list from `[`.
 */
export function linkRewriteEdits(
  text: string,
  rewrites: readonly LinkRewrite[],
): OffsetEdit[] {
  if (!rewrites.length) {
    return [];
  }
  const scalars = frontmatterScalars(text);
  const unique = uniqueRanges(rewrites);
  const nested = nestedRanges(unique);
  return unique.flatMap((rewrite) => {
    const scalar = scalars.find(
      (candidate) =>
        candidate.from <= rewrite.from && rewrite.to <= candidate.to,
    );
    if (scalar) {
      return propertyEdits(text, scalar, rewrite);
    }
    const original = text.slice(rewrite.from, rewrite.to);
    const edit = {
      from: rewrite.from,
      to: rewrite.to,
      insert: rewrite.rewrite(original),
    };
    return [nested.has(rewrite) ? changedPart(original, edit) : edit];
  });
}

/**
 * The ranges that hold, or lie in, another: a linked image is a link inside a
 * link. Each replaces only what it changes, so their edits do not overlap.
 */
function nestedRanges(rewrites: readonly LinkRewrite[]): Set<LinkRewrite> {
  const nested = new Set<LinkRewrite>();
  let outer: LinkRewrite | undefined;
  for (const rewrite of [...rewrites].sort((a, b) => a.from - b.from)) {
    if (outer && rewrite.from < outer.to) {
      nested.add(outer).add(rewrite);
    } else {
      outer = rewrite;
    }
  }
  return nested;
}

/** `edit` of `original`, narrowed to where the two texts differ. */
function changedPart(original: string, edit: OffsetEdit): OffsetEdit {
  const { insert } = edit;
  const limit = Math.min(original.length, insert.length);
  let start = 0;
  while (start < limit && original[start] === insert[start]) {
    start++;
  }
  let end = 0;
  while (
    end < limit - start &&
    original[original.length - 1 - end] === insert[insert.length - 1 - end]
  ) {
    end++;
  }
  return {
    from: edit.from + start,
    to: edit.to - end,
    insert: insert.slice(start, insert.length - end),
  };
}

/**
 * One rewrite per range. A link reported twice (the property and the body
 * both listing it) would otherwise get two overlapping edits.
 */
function uniqueRanges(rewrites: readonly LinkRewrite[]): LinkRewrite[] {
  const seen = new Set<string>();
  return rewrites.filter((rewrite) => {
    const key = `${rewrite.from}:${rewrite.to}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/**
 * The edit of the link a property value is. A value whose source does not
 * decode to it (a link folded over lines, or with other escapes) is left as
 * it is rather than risking the frontmatter.
 */
function propertyEdits(
  text: string,
  { style, value }: FrontmatterScalar,
  { from, to, rewrite }: LinkRewrite,
): OffsetEdit[] {
  const original = decodeScalarText(text.slice(from, to), style);
  return original === value.trim()
    ? [{ from, to, insert: encodeScalarText(rewrite(original), style) }]
    : [];
}

/**
 * Finds the zero-based line and column of offsets in `text`. The line starts
 * are listed once, so each lookup is a binary search: a note with thousands
 * of rewritten links (a map of content) would otherwise copy the text before
 * every one of them.
 */
export function pointLocator(
  text: string,
): (offset: number) => { line: number; col: number } {
  const lineStarts = [0];
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) {
    lineStarts.push(at + 1);
  }
  return (offset) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >>> 1;
      if (lineStarts[middle]! <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return { line: low, col: offset - lineStarts[low]! };
  };
}
