import type { Context, Plugin } from "@workshop/core";
import {
  linkRest,
  linkTrigger,
  typedMarkdownLink,
  type LinkTrigger,
} from "../../markdown/link-trigger";
import type { TextCompletion, TextCompletionProvider } from "../../shared/host";
import type { VaultIndex } from "../vault/api";
import type {} from "../../shared/pdf-outlines";
import type { Suggestion } from "./protocol";
import { inRow, retarget } from "./retarget";
import { SuggestionIndex } from "./sources";
import { noMatch } from "./insertion";

/**
 * Window half: the suggestions of `[[` in VS Code's text editor, from the
 * index, ranking and insertion text the VSCodian editor uses.
 */
export const nativeSuggestHost: Plugin = {
  name: "suggest",
  inject: {
    required: ["vaults", "settings", "hostDocuments"],
    optional: ["pdfOutlines"],
  },
  apply(ctx) {
    const complete = nativeCompletions(ctx);
    ctx.effect(() => ctx.hostDocuments.registerCompletions({ complete }));
  },
};

function nativeCompletions(ctx: Context): TextCompletionProvider["complete"] {
  const indexOf = suggestionIndexes(ctx);
  return async ({ uri, before, after }, token) => {
    const trigger = linkTrigger(before);
    if (!trigger) {
      return [];
    }
    await ctx.settings.effective.prepare(uri);
    const note = ctx.settings.forNote(await ctx.hostDocuments.open(uri));
    const links = note.features?.links;
    if (
      note.preset !== "obsidian" ||
      note.features?.suggest?.enabled === false ||
      links?.enabled === false
    ) {
      return [];
    }
    const located = await ctx.vaults.locate(uri);
    // `suggestionIndexes` registers effects, which a stopped plugin refuses.
    if (!located || token.cancelled || !ctx.isLive) {
      return [];
    }
    const index = indexOf(located.vault.index);
    await index.prepare(located.path, trigger);
    if (token.cancelled || !ctx.isLive) {
      return [];
    }
    const useWikilinks = links?.config.useWikilinks !== false;
    const items = offered(index, { located, trigger, useWikilinks });
    return writtenAt(before, items).map((item) =>
      completion(item, { trigger, before, after }),
    );
  };
}

/**
 * The items as they are written after `before`. Only the line is known here,
 * so a leading `|` marks a table row.
 */
function writtenAt(before: string, items: Suggestion[]): Suggestion[] {
  return /^[ \t>]*\|/u.test(before) ? items.map(inRow) : items;
}

/**
 * The index's suggestions; after `|`, with no alias to match, the row that
 * keeps the typed text, so Enter finishes the link as in the editor.
 */
function offered(
  index: SuggestionIndex,
  where: {
    located: { path: string; vault: { index: VaultIndex } };
    trigger: LinkTrigger;
    useWikilinks: boolean;
  },
): Suggestion[] {
  const { located, trigger, useWikilinks } = where;
  const items = index.query(located.path, trigger, useWikilinks);
  if (items.length || trigger.kind !== "display") {
    return items;
  }
  return noMatch({
    vault: located.vault.index,
    source: located.path,
    request: trigger,
    useWikilinks,
  });
}

/**
 * One index per vault, reset when the vault changes, as the panel half does.
 * It has no way to read a note's text, so it offers only the blocks that
 * already have an id: giving another block one would edit a second file.
 * A PDF's bookmarks come from `pdfOutlines` where the host has one.
 */
function suggestionIndexes(ctx: Context) {
  const indexes = new Map<VaultIndex, SuggestionIndex>();
  return (vault: VaultIndex): SuggestionIndex => {
    const known = indexes.get(vault);
    if (known) {
      return known;
    }
    const outlines = ctx.pdfOutlines;
    const index = new SuggestionIndex(
      vault,
      undefined,
      outlines && ((file) => outlines.sections(file.uri)),
    );
    ctx.effect(() => vault.onDidChange((change) => index.invalidate(change)));
    ctx.effect(() => vault.onDidResolve(() => index.invalidate()));
    indexes.set(vault, index);
    return index;
  };
}

/**
 * Accepting works as in the VSCodian editor: the link is finished with `]]`
 * (`)` inside a Markdown link), reusing one that follows the caret; inside an
 * existing link the rest of its target goes (`retarget`); a display text
 * with no alias to match stays and only the link is finished; a Markdown link replaces
 * the whole `[[…`.
 */
function completion(
  item: Suggestion,
  where: { trigger: LinkTrigger; before: string; after: string },
): TextCompletion {
  const { trigger, before, after } = where;
  if (item.markdown) {
    return markdownCompletion(item, before, after);
  }
  if (trigger.destination) {
    return {
      label: item.label,
      detail: item.detail,
      insert: `${item.insert})`,
      replaceFrom: trigger.from,
      absorbs: ")",
    };
  }
  const entry = { label: item.label, detail: item.detail, absorbs: "]]" };
  if (item.keepTyped) {
    // The typed text ends at the caret, where `from` is its start.
    const caret = before.length;
    const rest = linkRest(after);
    if (!rest) {
      return { ...entry, insert: "]]", replaceFrom: caret };
    }
    // The link's own `]]` is replaced, so any `]` after it is not the link's.
    return {
      label: item.label,
      detail: item.detail,
      insert: after.slice(0, rest.length),
      replaceFrom: caret,
      replaceAfter: rest.length,
    };
  }
  const replaceFrom = item.replaceLink
    ? before.slice(0, trigger.from).lastIndexOf("[[")
    : trigger.from;
  const inside = retarget(after, item, true);
  if (inside) {
    const { label, detail } = entry;
    const { insert, replaced } = inside;
    const edit = { label, detail, insert, replaceFrom, replaceAfter: replaced };
    return item.replaceLink ? inEmptyText(edit) : edit;
  }
  if (item.replaceLink) {
    return inEmptyText({ ...entry, insert: item.insert, replaceFrom });
  }
  return { ...entry, insert: `${item.insert}]]`, replaceFrom: trigger.from };
}

/** The `[[…` typed, as the Markdown link it says (`typedMarkdownLink`). */
function markdownCompletion(
  { label, detail, insert, destination }: Suggestion,
  before: string,
  after: string,
): TextCompletion {
  const alias =
    destination === undefined ? undefined : { text: insert, destination };
  const typed = typedMarkdownLink(before, after, { alias });
  return {
    label,
    detail,
    insert: typed.insert,
    replaceFrom: typed.from,
    ...(typed.replaceAfter
      ? { replaceAfter: typed.replaceAfter }
      : { absorbs: "]]" }),
    ...(typed.caret < typed.insert.length && { caret: typed.caret }),
  };
}

/** The caret of an accepted link goes between brackets left empty. */
function inEmptyText(completion: TextCompletion): TextCompletion {
  return completion.insert.startsWith("[](")
    ? { ...completion, caret: 1 }
    : completion;
}
