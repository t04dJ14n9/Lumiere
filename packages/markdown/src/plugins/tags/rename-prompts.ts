/** What a tag rename asks and says, as Obsidian 1.16 does where VS Code can. */
import { t } from "@workshop/l10n";
import {
  movedTag,
  parentTag,
  tagNameProblem,
  typedTagName,
  type TagCollisions,
} from "../../markdown/tags/rename";
import { fuzzyMatch } from "../../shared/fuzzy";
import type { Dialogs, PickItem } from "../../shared/host";
import type { RenameOutcome } from "./rename-apply";
import { filterTags } from "./search";

/** The most rows "Move to…" offers, as Obsidian's list. */
const MOVE_CHOICES = 20;
/** The most nested tags the merge question names. */
const MERGE_LINES = 5;
/** The most notes a failure message names. */
const NAMED_NOTES = 10;

/** Why a name will not do, as the prompt and the notices say it. */
export function problemText(from: string, to: string): string | undefined {
  const problem = tagNameProblem(from, to);
  if (problem === "inside") {
    return t("A tag can't be moved inside itself.");
  }
  return problem && t("Invalid tag name");
}

/**
 * Ask for the tag's new name; in the nested view, for its last segment only.
 * Undefined when dismissed, emptied or unchanged.
 */
export async function askName(
  dialogs: Dialogs,
  tag: string,
  nested: boolean,
): Promise<string | undefined> {
  const name = (typed: string) => typedTagName(tag, typed, nested);
  const typed = await dialogs.input({
    prompt: t("Rename #{0}", tag),
    value: nested ? tag.slice(tag.lastIndexOf("/") + 1) : tag,
    validate: (value) => {
      const to = name(value);
      return to === undefined ? undefined : problemText(tag, to);
    },
  });
  const to = typed === undefined ? undefined : name(typed);
  return to === tag ? undefined : to;
}

/**
 * The new parent typed into "Move to…": one leading `#` and trailing slashes
 * are not part of it. Undefined for text of only `#`, `/` and spaces.
 */
function typedParent(query: string): string | undefined {
  const text = query.trim();
  const isEmpty = [...text].every(
    (unit) => unit === "#" || unit === "/" || unit.trim() === "",
  );
  if (isEmpty) {
    return undefined;
  }
  const segments = text.slice(text.startsWith("#") ? 1 : 0).split("/");
  while (segments.at(-1) === "") {
    segments.pop();
  }
  return segments.join("/");
}

interface Choices {
  from: string;
  /** Every tag in the vault, in the order to offer them. */
  tags: readonly string[];
}

function moveRows(
  { from, tags }: Choices,
  query: string,
): PickItem<string | undefined>[] {
  const parent = parentTag(from);
  const offered = tags
    .filter((tag) => movedTag(from, tag) !== undefined)
    .map((tag) => ({ label: `#${tag}`, value: tag }));
  const top = { label: t("Top level"), value: "" };
  const wanted = query.replace(/^#/, "");
  const rows: PickItem<string | undefined>[] = [
    ...(parent && fuzzyMatch(wanted, top.label) ? [top] : []),
    ...filterTags(offered, wanted),
  ].slice(0, MOVE_CHOICES);
  const typed = typedParent(query);
  const isNew =
    typed !== undefined &&
    movedTag(from, typed) !== undefined &&
    !offered.some((row) => row.value.toLowerCase() === typed.toLowerCase());
  if (isNew) {
    rows.push({
      label: `#${typed}`,
      description: t("Move into a new tag"),
      value: typed,
    });
  }
  return rows.length
    ? rows
    : [{ label: t("No matching tags."), value: undefined }];
}

/**
 * Ask which tag to move `from` into, or a new one as typed; empty for the top
 * level, undefined for none.
 */
export async function askParent(
  dialogs: Dialogs,
  choices: Choices,
): Promise<string | undefined> {
  const picked = await dialogs.pick({
    placeholder: t("Type a tag to move into"),
    items: (query) => moveRows(choices, query),
  });
  return picked?.item?.value;
}

interface Merge {
  from: string;
  collisions: TagCollisions;
  /** Notes that carry the tag or one below it. */
  notes: number;
}

/** Whether to merge the tag into those that have its new names already. */
export async function confirmMerge(
  dialogs: Dialogs,
  { from, collisions, notes }: Merge,
): Promise<boolean> {
  const { self, nested } = collisions;
  const lines: string[] = [];
  if (self !== undefined) {
    lines.push(
      t("#{0} already exists. #{1} will be merged into it.", self, from),
    );
  }
  if (nested.length) {
    lines.push(
      t("These nested tags will also be merged:"),
      ...nested
        .slice(0, MERGE_LINES)
        .map(([old, existing]) => `#${old} → #${existing}`),
    );
    if (nested.length > MERGE_LINES) {
      lines.push(t("and {0} more", nested.length - MERGE_LINES));
    }
  }
  lines.push(
    notes === 1 ? t("1 note will change.") : t("{0} notes will change.", notes),
  );
  const merge = t("Merge");
  const answer = await dialogs.ask(t("Merge tags"), [merge], lines.join("\n"));
  return answer === merge;
}

function named(paths: readonly string[]): string {
  const names = paths.slice(0, NAMED_NOTES).join(", ");
  const rest = paths.length - NAMED_NOTES;
  return rest > 0 ? `${names}, ${t("and {0} more", rest)}` : names;
}

function changedText(changed: number, isMerge: boolean): string {
  if (changed === 1) {
    return isMerge ? t("Merged in 1 note") : t("Renamed in 1 note");
  }
  return isMerge
    ? t("Merged in {0} notes", changed)
    : t("Renamed in {0} notes", changed);
}

interface Report {
  from: string;
  to: string;
  isMerge: boolean;
  outcome: RenameOutcome;
}

/** Say what was changed, and name what could not be. */
export function reportRename(
  dialogs: Dialogs,
  { from, to, isMerge, outcome }: Report,
): void {
  const { changed, nested, failed, unsaved } = outcome;
  if (changed > 0) {
    const counts = [changedText(changed, isMerge)];
    if (nested > 0) {
      counts.push(
        nested === 1 ? t("1 nested tag") : t("{0} nested tags", nested),
      );
    }
    dialogs.inform(`#${from} → #${to}. ${counts.join(" · ")}`);
  }
  if (failed.length === 1) {
    dialogs.error(t("Couldn't change 1 note: {0}", named(failed)));
  } else if (failed.length > 1) {
    dialogs.error(
      t("Couldn't change {0} notes: {1}", failed.length, named(failed)),
    );
  }
  if (unsaved.length > 0) {
    dialogs.error(t("Changed but could not be saved: {0}", named(unsaved)));
  }
}
