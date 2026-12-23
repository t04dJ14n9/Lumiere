import { syntaxTree } from "@codemirror/language";
import type {
  EditorState,
  Transaction,
  TransactionSpec,
} from "@codemirror/state";
import type { SuggestionTrigger } from "./api";
import type { Query, Suggestion } from "./protocol";
import { linkRest } from "../../markdown/link-trigger";
import { retarget } from "./retarget";

/**
 * Whether an edit asks for suggestions. As in Obsidian, the commands that
 * insert `[[`, `![[` or `#` mark their edits `input.autocomplete` and the list
 * opens at once; typing is left to CodeMirror's own activation.
 */
export function asksForSuggestions(
  transactions: readonly Transaction[],
): boolean {
  return transactions.some((transaction) =>
    transaction.isUserEvent("input.autocomplete"),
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
    !/^\s/u.test(state.sliceDoc(range.to, range.to + 1))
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
 * The edit for an accepted suggestion, as Obsidian makes it: Enter finishes
 * a link (`]]`, or `)` inside a Markdown link) or adds the space after a tag;
 * Tab only takes the text; with an alias typed, the typed text stays and only
 * the link is finished. Inside an existing link, see `retarget`.
 */
export function acceptedEdit(
  state: EditorState,
  accepted: {
    range: { from: number; to: number };
    item: Pick<Suggestion, "insert" | "replaceLink">;
    trigger: SuggestionTrigger;
    tab: boolean;
  },
): TransactionSpec {
  const { range, item, trigger, tab } = accepted;
  const closer = trigger.destination ? ")" : "]]";
  // The text after the caret, when the caret may be inside a wikilink.
  const after =
    trigger.closeLink && !trigger.destination
      ? state.sliceDoc(range.to, state.doc.lineAt(range.to).to)
      : "";
  if (trigger.keepTyped) {
    const rest = linkRest(after);
    if (rest && !tab) {
      return {
        selection: { anchor: range.to + rest.length },
        userEvent: "input.complete",
      };
    }
    return completionEdit(state, { from: range.to, to: range.to }, "", {
      close: !tab && trigger.closeLink,
    });
  }
  const inside = retarget(after, item, !tab);
  if (inside) {
    const from = item.replaceLink ? wikiOpening(state, range.from) : range.from;
    return {
      changes: {
        from,
        to: range.to + inside.replaced,
        insert: inside.insert,
      },
      selection: { anchor: from + inside.insert.length },
      userEvent: "input.complete",
    };
  }
  if (tab && !item.replaceLink) {
    return completionEdit(state, range, item.insert, { close: false });
  }
  return completionEdit(state, range, item.insert, {
    close: item.replaceLink ? "replace" : trigger.closeLink,
    closer,
    spaceAfter: trigger.spaceAfter === true,
  });
}
