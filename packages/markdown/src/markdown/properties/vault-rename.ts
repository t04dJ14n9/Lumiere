import { frontmatter } from "./frontmatter";
import { propertyChanges, type PropertyChange } from "./edits";

/**
 * Why a note is left as it is by a rename across the vault:
 * - `missing`: no property of that name any more (it changed since the preview);
 * - `ambiguous`: more than one key folds to the name (`Status` and `status`);
 * - `collision`: another key already folds to the new name;
 * - `invalid`: the properties are not a valid YAML mapping.
 */
export type PropertyRenameSkip =
  "missing" | "ambiguous" | "collision" | "invalid";

export type PropertyRenamePlan =
  | { type: "edit"; changes: PropertyChange[] }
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
  return changes
    ? { type: "edit", changes }
    : { type: "skip", reason: "invalid" };
}
