import { Text } from "@codemirror/state";
import { parseMarkdown } from "../dialect/parser";
import { RecentlyUsed } from "../../shared/recently-used";
import { extractBlocks } from "./block-extract";
import { extractHeadings, headingText } from "./heading-extract";
import { positionIn } from "./position";
import type { NoteMetadata } from "./types";
export interface SourceRange {
  from: number;
  to: number;
  text: string;
}

type HeadingEntry = NoteMetadata["headings"][number] & { written: string };

interface Targets {
  headings: HeadingEntry[];
  blocks: NoteMetadata["blocks"];
}

// Many embeds of one note each ask for a section of the same text. Few are
// kept, because each holds a whole note.
const recentTargets = new RecentlyUsed<string, Targets>(4);

/**
 * What a link's `#fragment` can name: the note's headings and block ids, as
 * `metadata()` finds them, without `metadata()`'s YAML runtime.
 */
function fragmentTargets(source: string): Targets {
  let targets = recentTargets.get(source);
  if (!targets) {
    targets = readTargets(source);
    recentTargets.set(source, targets);
  }
  return targets;
}

function readTargets(source: string): Targets {
  const doc = Text.of(source.split("\n"));
  const tree = parseMarkdown(doc);
  const position = positionIn(doc);
  return {
    headings: extractHeadings(source, tree).map((heading) => ({
      ...heading,
      heading: heading.label,
      written: headingText(source.slice(heading.from, heading.to)),
      position: position(heading.from, heading.to),
    })),
    blocks: extractBlocks(source, tree, position),
  };
}

export function noteFragment(
  source: string,
  fragment: string,
): SourceRange | undefined {
  if (!fragment) {
    return { from: 0, to: source.length, text: source };
  }
  try {
    fragment = decodeURIComponent(fragment);
  } catch {
    // A `%` that starts no escape is text: `[[Note#100% done]]` names the
    // heading "100% done".
  }
  const note = fragmentTargets(source);
  if (fragment.startsWith("^")) {
    // Obsidian compares block ids without case.
    const id = fragment.slice(1).toLowerCase();
    const block = Object.values(note.blocks).find(
      (candidate) => candidate.id.toLowerCase() === id,
    );
    return block
      ? { from: block.from, to: block.to, text: block.text }
      : undefined;
  }
  const headings = note.headings;
  const heading =
    obsidianHeading(headings, fragment) ?? githubHeading(headings, fragment);
  if (!heading) {
    return undefined;
  }
  const end =
    headings
      .slice(headings.indexOf(heading) + 1)
      .find((next) => next.level <= heading.level)?.from ?? source.length;
  return { from: heading.from, to: end, text: source.slice(heading.from, end) };
}

/** Characters Obsidian reads as a space when it compares heading text. */
const OBSIDIAN_SEPARATORS = /[!"#$%&()*+,.:;<=>?@^`{|}~/[\]\\\r\n]/g;

const obsidianKey = (text: string): string =>
  text
    .replace(OBSIDIAN_SEPARATORS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * Obsidian's `resolveSubpath`: each part matches the next heading deeper than
 * the previous match, compared as text without case or punctuation. Like
 * Obsidian, a part's section is not a bound: in `# Top`, `# Other`, `## Deep`,
 * `Top#Deep` reaches the `## Deep` under `Other` (only the last match ends at
 * the next heading of its level or higher).
 */
function obsidianHeading(
  headings: readonly HeadingEntry[],
  fragment: string,
): HeadingEntry | undefined {
  const parts = fragment.split("#").filter(Boolean).map(obsidianKey);
  if (parts.length === 0) {
    return undefined;
  }
  let matched = 0;
  let level = 0;
  for (const heading of headings) {
    // Obsidian compares the text as written, where `## __init__` is not `init`.
    if (
      heading.level > level &&
      [heading.heading, heading.written].some(
        (text) => obsidianKey(text) === parts[matched],
      )
    ) {
      matched++;
      level = heading.level;
      if (matched === parts.length) {
        return heading;
      }
    }
  }
  return undefined;
}

/**
 * The anchor GitHub (and VS Code's Markdown) gives a heading: lower case,
 * punctuation dropped, each space a hyphen. Repeats get `-1`, `-2`, ….
 */
export function githubSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
    .replace(/ /g, "-");
}

/** A single `#slug` as GitHub writes it, for links written for GitHub or VS Code. */
function githubHeading(
  headings: readonly HeadingEntry[],
  fragment: string,
): HeadingEntry | undefined {
  if (fragment.includes("#")) {
    return undefined;
  }
  const wanted = fragment.toLowerCase();
  const seen = new Map<string, number>();
  for (const heading of headings) {
    const base = githubSlug(heading.heading.trim());
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    if ((count ? `${base}-${count}` : base) === wanted) {
      return heading;
    }
  }
  return undefined;
}
