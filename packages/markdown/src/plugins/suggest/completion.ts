import { syntaxTree } from "@codemirror/language";
import type {
  EditorState,
  Transaction,
  TransactionSpec,
} from "@codemirror/state";
import type { SuggestionTrigger } from "./api";
import type { Query, Suggestion } from "./protocol";
import {
  linkRest,
  typedMarkdownLink,
  type TypedLinkChoice,
} from "../../markdown/link-trigger";
import { isInTableCell } from "../../markdown/table-cell";
import { inRow, retarget, type Retarget } from "./retarget";
import { labelMatches } from "./rank";

/**
 * Whether an edit asks for suggestions. As in Obsidian, the commands that
 * insert `[[`, `![[` or `#` mark their edits `input.autocomplete` and the list
 * opens at once, and a deletion asks again where `isTriggered` finds a link or
 * tag being typed; typing is left to CodeMirror's own activation.
 */
export function asksForSuggestions(
  transactions: readonly Transaction[],
  isTriggered: () => boolean = () => false,
): boolean {
  return (
    transactions.some((transaction) =>
      transaction.isUserEvent("input.autocomplete"),
    ) ||
    (transactions.some((transaction) => transaction.isUserEvent("delete")) &&
      isTriggered())
  );
}

/** True when `pos` sits inside literal code or YAML frontmatter. */
function inLiteralCodeOrFrontmatter(state: EditorState, pos: number): boolean {
  let node = syntaxTree(state).resolveInner(pos, -1);
  for (;;) {
    if (
      [
        "InlineCode",
        "FencedCode",
        "CodeBlock",
        "CodeText",
        "Frontmatter",
      ].includes(node.name)
    ) {
      return true;
    }
    if (!node.parent) {
      return false;
    }
    node = node.parent;
  }
}

/**
 * Whether completions may open at `pos`. Link/heading/block stay out of
 * literal code and frontmatter; tags are allowed there (Obsidian 1.14.4).
 * Local lists (highlight colours) omit `kind` and stay blocked in literals.
 */
export function allowsSuggestions(
  state: EditorState,
  pos: number,
  kind?: Query["kind"],
): boolean {
  if (!inLiteralCodeOrFrontmatter(state, pos)) {
    return true;
  }
  return kind === "tag";
}
/**
 * Whether the list opens with no row selected: as in Obsidian, while nothing
 * but `#` or `^` follows `[[`, so Enter does not link whichever note was
 * changed last.
 */
export function startsUnselected(trigger: SuggestionTrigger): boolean {
  const { kind, query, note, bare, destination } = trigger;
  if (query || note || destination || kind === "tag") {
    return false;
  }
  if (kind === "heading") {
    return note === "";
  }
  return kind === "link" || bare === true;
}

/** Where the `[[` before `at` on its line starts, or `at` without one. */
function wikiOpening(state: EditorState, at: number): number {
  const line = state.doc.lineAt(at);
  const opening = state.sliceDoc(line.from, at).lastIndexOf("[[");
  return opening < 0 ? at : line.from + opening;
}

/**
 * The edit that accepts a suggestion: `insert` over `range`, then `]]` (or
 * `closer`, the `)` of a Markdown link's destination) when `close` is set,
 * reusing one already there, or the space `spaceAfter` asks for unless one
 * follows. `close: "replace"` replaces the whole link.
 */
export function completionEdit(
  state: EditorState,
  range: { from: number; to: number },
  insert: string,
  options: {
    close: boolean | "replace";
    closer?: string;
    spaceAfter?: boolean;
  },
): TransactionSpec {
  const closeLink = options.close;
  const closer = options.closer ?? "]]";
  let suffix = "";
  if (closeLink === true) {
    suffix = closer;
  } else if (
    options.spaceAfter &&
    !/^[ \t]/u.test(state.sliceDoc(range.to, range.to + 1))
  ) {
    suffix = " ";
  }
  if (closeLink === "replace") {
    range = { ...range, from: wikiOpening(state, range.from) };
  }
  const reused =
    closeLink && state.sliceDoc(range.to, range.to + closer.length) === closer;
  return {
    changes: {
      from: range.from,
      to: range.to + (reused ? closer.length : 0),
      insert: insert + suffix,
    },
    selection: { anchor: range.from + insert.length + suffix.length },
    userEvent: "input.complete",
  };
}

/**
 * What Tab leaves selected, as Obsidian does: the display text of the link it
 * wrote, to type over, else the caret after it.
 */
function tabSelection(from: number, insert: string) {
  const bar = insert.indexOf("|");
  const head = from + insert.length;
  return { anchor: bar < 0 ? head : from + bar + 1, head };
}

/**
 * `#` or `^` on a highlighted row, as Obsidian takes them: the row is written
 * as Tab writes it (with Use Wikilinks off its `draft`, not yet the Markdown
 * link), the character before its display text, and the list opens again on
 * the headings or blocks inside.
 */
export function drillEdit(
  state: EditorState,
  accepted: Omit<Parameters<typeof acceptedEdit>[1], "tab">,
  character: "#" | "^",
): TransactionSpec {
  const { draft } = accepted.item;
  const item = draft === undefined ? accepted.item : { insert: draft };
  const edit = acceptedEdit(state, { ...accepted, item, tab: true });
  const change = edit.changes as { from: number; to: number; insert: string };
  const bar = change.insert.search(/\\?\|/u);
  const at = bar < 0 ? change.insert.length : bar;
  const insert =
    change.insert.slice(0, at) + character + change.insert.slice(at);
  return {
    changes: { ...change, insert },
    selection: { anchor: change.from + at + 1 },
    userEvent: "input.autocomplete",
  };
}

/**
 * Tab takes the text and leaves the link open, but closes one it gave a
 * display text: a later pick would land before that text. Of a nested tag it
 * takes one level past what was matched, as Obsidian does, and lists the next.
 */
function takenText(
  state: EditorState,
  range: { from: number; to: number },
  taken: { insert: string; trigger: SuggestionTrigger; after: string },
): TransactionSpec {
  const { insert, trigger, after } = taken;
  const text =
    trigger.kind === "tag" ? tagLevel(insert, trigger.query) : insert;
  const closer = text.includes("|") && !linkRest(after) ? "]]" : "";
  return {
    ...completionEdit(state, range, text + closer, { close: false }),
    selection: tabSelection(range.from, text),
    ...(text !== insert && { userEvent: "input.autocomplete" }),
  };
}

/** `tag` up to the first `/` after the last character `query` matched. */
function tagLevel(tag: string, query: string): string {
  const matched = labelMatches("tag", query, tag).at(-1);
  const slash = matched === undefined ? -1 : tag.indexOf("/", matched);
  return slash < 0 ? tag : tag.slice(0, slash + 1);
}

/** The typed text stays; unless Tab took it, the link is finished. */
function keptTypedEdit(
  state: EditorState,
  caret: number,
  options: { after: string; close: boolean; tab: boolean },
): TransactionSpec {
  const rest = linkRest(options.after);
  if (rest && !options.tab) {
    return {
      selection: { anchor: caret + rest.length },
      userEvent: "input.complete",
    };
  }
  return completionEdit(state, { from: caret, to: caret }, "", {
    close: options.close,
  });
}

/**
 * Tab on an alias, as Obsidian takes it: it replaces the whole display text
 * and stays selected, to type over.
 */
function takenDisplayText(
  range: { from: number; to: number },
  insert: string,
  after: string,
): TransactionSpec {
  const rest = linkRest(after);
  const to = range.to + (rest ? rest.length - "]]".length : 0);
  return {
    changes: { from: range.from, to, insert },
    selection: { anchor: range.from, head: range.from + insert.length },
    userEvent: "input.complete",
  };
}

/**
 * Shift+Enter in a `[[` list: the link is finished with the text as typed,
 * whatever row is selected, as in Obsidian; with Use Wikilinks off (the
 * trigger's `markdown`) as a Markdown link. Nothing for another list.
 */
export function typedLinkEdit(
  state: EditorState,
  trigger: SuggestionTrigger,
  caret: number,
): TransactionSpec | undefined {
  if (!trigger.closeLink || trigger.destination) {
    return undefined;
  }
  const isEmpty = !(trigger.query || trigger.note);
  return acceptedEdit(state, {
    range: { from: trigger.from, to: caret },
    item: {
      insert: "",
      keepTyped: true,
      ...(trigger.markdown && !isEmpty && { markdown: true }),
    },
    trigger,
    tab: false,
  });
}

/** Replaces the `[[…` around `caret` with the Markdown link it says. */
function markdownTypedEdit(
  state: EditorState,
  caret: number,
  choice: TypedLinkChoice,
): TransactionSpec {
  const line = state.doc.lineAt(caret);
  const typed = typedMarkdownLink(
    state.sliceDoc(line.from, caret),
    state.sliceDoc(caret, line.to),
    choice,
  );
  const from = line.from + typed.from;
  return {
    changes: { from, to: caret + typed.replaceAfter, insert: typed.insert },
    selection: { anchor: from + typed.caret },
    userEvent: "input.complete",
  };
}

/** The caret of an accepted link: between brackets left empty, to type in. */
function inEmptyText(edit: TransactionSpec, insert: string): TransactionSpec {
  if (!insert.startsWith("[](")) {
    return edit;
  }
  const { from } = edit.changes as { from: number };
  return { ...edit, selection: { anchor: from + 1 } };
}

/** `item` as it is written at `pos`; only a `|` to escape needs a parse. */
function writtenAt<Item extends Pick<Suggestion, "insert" | "replaceLink">>(
  state: EditorState,
  pos: number,
  item: Item,
): Item {
  return item.insert.includes("|") && isInTableCell(state, pos)
    ? inRow(item)
    : item;
}

/** The edit for a suggestion picked inside an existing link (`retarget`). */
function retargetedEdit(
  state: EditorState,
  picked: {
    range: { from: number; to: number };
    item: Pick<Suggestion, "replaceLink">;
    inside: Retarget;
    tab: boolean;
  },
): TransactionSpec {
  const { range, item, inside, tab } = picked;
  const from = item.replaceLink ? wikiOpening(state, range.from) : range.from;
  const edit = {
    changes: { from, to: range.to + inside.replaced, insert: inside.insert },
    // A Markdown link has no display text after a `|` to leave selected.
    selection:
      tab && !item.replaceLink
        ? tabSelection(from, inside.insert)
        : { anchor: from + inside.insert.length },
    userEvent: "input.complete",
  };
  return item.replaceLink ? inEmptyText(edit, inside.insert) : edit;
}

/**
 * The edit for an accepted suggestion, as Obsidian makes it: Enter finishes
 * a link (`]]`, or `)` inside a Markdown link) or adds the space after a tag;
 * Tab only takes the text; the row for a text with no match keeps what was
 * typed and only finishes the link. Inside an existing link, see `retarget`.
 */
export function acceptedEdit(
  state: EditorState,
  accepted: {
    range: { from: number; to: number };
    item: Pick<
      Suggestion,
      | "insert"
      | "replaceLink"
      | "keepTyped"
      | "markdown"
      | "destination"
      | "namesHeading"
      | "draft"
    >;
    trigger: SuggestionTrigger;
    tab: boolean;
  },
): TransactionSpec {
  const { range, trigger, tab } = accepted;
  if (accepted.item.markdown) {
    const { insert, destination, namesHeading } = accepted.item;
    const alias =
      destination === undefined ? undefined : { text: insert, destination };
    return markdownTypedEdit(state, range.to, { alias, namesHeading });
  }
  const item = writtenAt(state, range.to, accepted.item);
  const closer = trigger.destination ? ")" : "]]";
  // The text after the caret, when the caret may be inside a wikilink.
  const after =
    trigger.closeLink && !trigger.destination
      ? state.sliceDoc(range.to, state.doc.lineAt(range.to).to)
      : "";
  if (item.keepTyped) {
    return keptTypedEdit(state, range.to, {
      after,
      close: !tab && trigger.closeLink,
      tab,
    });
  }
  const inside = retarget(after, item, !tab);
  if (tab && trigger.kind === "display") {
    return takenDisplayText(range, item.insert, after);
  }
  if (inside) {
    return retargetedEdit(state, { range, item, inside, tab });
  }
  if (tab && !item.replaceLink) {
    return takenText(state, range, { insert: item.insert, trigger, after });
  }
  const edit = completionEdit(state, range, item.insert, {
    close: item.replaceLink ? "replace" : trigger.closeLink,
    closer,
    spaceAfter: trigger.spaceAfter === true,
  });
  return item.replaceLink ? inEmptyText(edit, item.insert) : edit;
}
