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
  const note = fragmentTargets(source);
  const target = fragmentTarget(note, fragment);
  if (!target) {
    return undefined;
  }
  if ("block" in target) {
    const { from, to, text } = target.block;
    return { from, to, text };
  }
  const { heading } = target;
  const end =
    note.headings
      .slice(note.headings.indexOf(heading) + 1)
      .find((next) => next.level <= heading.level)?.from ?? source.length;
  return { from: heading.from, to: end, text: source.slice(heading.from, end) };
}

/** What heading text is compared as: its label, and as the note writes it. */
interface NamedHeading {
  level: number;
  heading: string;
  written?: string;
}

/**
 * The heading or block a link's `#fragment` (without the `#`) names among a
 * note's, or `undefined` when it names neither.
 */
export function fragmentTarget<H extends NamedHeading>(
  note: { headings: readonly H[]; blocks: NoteMetadata["blocks"] },
  fragment: string,
): { heading: H } | { block: NoteMetadata["blocks"][string] } | undefined {
  try {
    fragment = decodeURIComponent(fragment);
  } catch {
    // A `%` that starts no escape is text: `[[Note#100% done]]` names the
    // heading "100% done".
  }
  if (!fragment) {
    return undefined;
  }
  if (fragment.startsWith("^")) {
    const block = blockNamed(note.blocks, fragment.slice(1));
    return block && { block };
  }
  const heading =
    obsidianHeading(note.headings, fragment) ??
    githubHeading(note.headings, fragment);
  return heading && { heading };
}

/**
 * What parts two words of a heading as Obsidian compares headings: white
 * space, and every ASCII punctuation mark but `'`, `-` and `_`, which is why
 * the ranges of punctuation step around those three.
 */
const WORD_BREAKS =
  /(?:\s|[\x21-\x26\x28-\x2c\x2e\x2f\x3a-\x40\x5b-\x5e\x60\x7b-\x7e])+/;

/** The words of a heading, or of a link's part, without case. */
function comparableWords(text: string): string {
  return text.toLowerCase().split(WORD_BREAKS).filter(Boolean).join(" ");
}

// Forward Links looks a note's headings and blocks up once for each link to
// them, so what the lookups compare is worked out once per parse.
const comparedAs = new WeakMap<NamedHeading, readonly string[]>();
const anchorsOf = new WeakMap<
  readonly NamedHeading[],
  ReadonlyMap<string, NamedHeading>
>();
const blocksOf = new WeakMap<
  NoteMetadata["blocks"],
  ReadonlyMap<string, NoteMetadata["blocks"][string]>
>();

/** Obsidian compares block ids without case; of two such, the first is named. */
function blockNamed(blocks: NoteMetadata["blocks"], id: string) {
  let byId = blocksOf.get(blocks);
  if (!byId) {
    // A Map keeps the last entry of a key, so the blocks go in last first.
    byId = new Map(
      Object.values(blocks)
        .reverse()
        .map((block) => [block.id.toLowerCase(), block]),
    );
    blocksOf.set(blocks, byId);
  }
  return byId.get(id.toLowerCase());
}

function obsidianKeysOf(heading: NamedHeading): readonly string[] {
  let keys = comparedAs.get(heading);
  if (!keys) {
    // Obsidian compares the text as written, where `## __init__` is not `init`.
    keys = [heading.heading, heading.written ?? heading.heading].map(
      comparableWords,
    );
    comparedAs.set(heading, keys);
  }
  return keys;
}

/**
 * Obsidian's `resolveSubpath`: each part matches the next heading deeper than
 * the previous match, compared as text without case or punctuation. Like
 * Obsidian, a part's section is not a bound: in `# Top`, `# Other`, `## Deep`,
 * `Top#Deep` reaches the `## Deep` under `Other` (only the last match ends at
 * the next heading of its level or higher).
 */
function obsidianHeading<H extends NamedHeading>(
  headings: readonly H[],
  fragment: string,
): H | undefined {
  const parts = fragment.split("#").filter(Boolean).map(comparableWords);
  if (parts.length === 0) {
    return undefined;
  }
  let matched = 0;
  let level = 0;
  for (const heading of headings) {
    if (
      heading.level > level &&
      obsidianKeysOf(heading).includes(parts[matched]!)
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
function githubHeading<H extends NamedHeading>(
  headings: readonly H[],
  fragment: string,
): H | undefined {
  if (fragment.includes("#")) {
    return undefined;
  }
  let anchors = anchorsOf.get(headings);
  if (!anchors) {
    anchors = githubAnchors(headings);
    anchorsOf.set(headings, anchors);
  }
  return anchors.get(fragment.toLowerCase()) as H | undefined;
}

/** Each heading by its anchor; the first to claim one keeps it. */
function githubAnchors(
  headings: readonly NamedHeading[],
): Map<string, NamedHeading> {
  const anchors = new Map<string, NamedHeading>();
  const seen = new Map<string, number>();
  for (const heading of headings) {
    const base = githubSlug(heading.heading.trim());
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const anchor = count ? `${base}-${count}` : base;
    if (!anchors.has(anchor)) {
      anchors.set(anchor, heading);
    }
  }
  return anchors;
}
