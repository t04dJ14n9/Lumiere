import { headingSubpath } from "../../markdown/heading-subpath";
import type { Candidate, Value } from "./candidates";

type HeadingCandidate = Candidate & {
  value: Extract<Value, { kind: "heading" }>;
};

/**
 * What a heading list offers and ranks for `query`. In a nested subpath
 * (`H1#Sub`) the pieces before the last `#` name parent headings, outermost
 * first: only the headings in their section are offered, ranked by the last
 * piece and written after the parents.
 */
export function underParents(
  entries: readonly Candidate[],
  query: string,
): { entries: readonly Candidate[]; query: string } {
  const pieces = query.split("#");
  const ranked = pieces.pop()!;
  const parents = pieces.filter(Boolean);
  // A list that is not all headings has no sections to look inside.
  if (!parents.length || !entries.every(isHeading)) {
    return { entries, query };
  }
  return {
    entries: parents
      .reduce<readonly HeadingCandidate[]>(sectionOf, entries)
      .map((entry) => ({ ...entry, value: { ...entry.value, parents } })),
    query: ranked,
  };
}

function isHeading(entry: Candidate): entry is HeadingCandidate {
  return entry.value.kind === "heading";
}

/**
 * The headings in the section of the first of `headings` that `name` names:
 * those after it, up to the next of its level or higher. A later heading of
 * the same name is never tried.
 */
function sectionOf(
  headings: readonly HeadingCandidate[],
  name: string,
): readonly HeadingCandidate[] {
  const wanted = name.toLowerCase();
  const start = headings.findIndex(({ value }) =>
    [value.text, value.written ?? value.text]
      .flatMap((text) => [text, headingSubpath(text)])
      .some((form) => form.toLowerCase() === wanted),
  );
  const parent = headings[start];
  if (!parent) {
    return [];
  }
  const after = headings.slice(start + 1);
  const end = after.findIndex(({ value }) => value.level <= parent.value.level);
  return end < 0 ? after : after.slice(0, end);
}
