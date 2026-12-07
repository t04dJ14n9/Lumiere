import { frontmatter } from "./frontmatter";
import { propertyChanges, type PropertyChange } from "./edits";

/**
 * Why a note is left as it is by a rename across the vault:
 * - `missing`: no property of that name any more (it changed since the preview);
 * - `ambiguous`: more than one key folds to the name (`Status` and `status`);
 * - `collision`: another key already folds to the new name;
 * - `invalid`: the properties are not a valid YAML mapping;
 * - `unwritable`: the new name, written where the key is, would read back as
 *   something else (`a,b` in a flow mapping is two keys);
 * - `unpreviewed`: the note was not among those the reader confirmed.
 */
export type PropertyRenameSkip =
  | "missing"
  | "ambiguous"
  | "collision"
  | "invalid"
  | "unwritable"
  | "unpreviewed";

export type PropertyRenamePlan =
  /** `text` is the note's text after the changes. */
  | { type: "edit"; changes: PropertyChange[]; text: string }
  /** The note already spells the property as the new name. */
  | { type: "unchanged" }
  | { type: "skip"; reason: PropertyRenameSkip };

/** The name a property is grouped under across notes: letter case folded. */
export function foldPropertyName(name: string): string {
  return name.toLowerCase();
}

/**
 * The edit that renames the property `folded` (a folded name) to `name` in
 * one note's text, or why the note is skipped. The key is found as this note
 * spells it, since notes spell one property differently; a note is never
 * merged into a key it already has, so no value is lost.
 */
export function planPropertyRename(
  text: string,
  folded: string,
  name: string,
): PropertyRenamePlan {
  const header = frontmatter(text);
  if (!header) {
    return { type: "skip", reason: "missing" };
  }
  if (header.error || !header.values) {
    return { type: "skip", reason: "invalid" };
  }
  const keys = Object.keys(header.values);
  const sources = keys.filter((key) => foldPropertyName(key) === folded);
  if (sources.length === 0) {
    return { type: "skip", reason: "missing" };
  }
  if (sources.length > 1) {
    return { type: "skip", reason: "ambiguous" };
  }
  const source = sources[0]!;
  if (source === name) {
    return { type: "unchanged" };
  }
  const target = foldPropertyName(name);
  if (keys.some((key) => key !== source && foldPropertyName(key) === target)) {
    return { type: "skip", reason: "collision" };
  }
  const changes = propertyChanges(text, {
    type: "rename",
    key: source,
    name,
  });
  if (!changes) {
    return { type: "skip", reason: "invalid" };
  }
  const renamed = applyChanges(text, changes);
  return isExactRename(header.values, frontmatter(renamed), { source, name })
    ? { type: "edit", changes, text: renamed }
    : { type: "skip", reason: "unwritable" };
}

function applyChanges(
  text: string,
  changes: readonly PropertyChange[],
): string {
  return [...changes]
    .sort((left, right) => right.from - left.from)
    .reduce(
      (result, change) =>
        result.slice(0, change.from) + change.insert + result.slice(change.to),
      text,
    );
}

/**
 * Whether the renamed text reads back as the same properties with only the
 * one key renamed and its value kept: no key gained, lost or changed.
 */
function isExactRename(
  before: Record<string, unknown>,
  after: ReturnType<typeof frontmatter>,
  { source, name }: { source: string; name: string },
): boolean {
  const values = after?.error ? undefined : after?.values;
  if (!values) {
    return false;
  }
  const expected = Object.entries(before).map(([key, value]) => [
    key === source ? name : key,
    value,
  ]);
  return (
    Object.keys(values).length === expected.length &&
    expected.every(
      ([key, value]) =>
        Object.hasOwn(values, key as string) &&
        JSON.stringify(values[key as string]) === JSON.stringify(value),
    )
  );
}
