import { Schema, type Infer } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";
export const query = Schema.object({
  /** `display` is the text after `|`: `note`'s aliases. */
  kind: Schema.union(["link", "heading", "block", "tag", "display"]),
  query: Schema.string().max(4096),
  note: Schema.string().max(4096).optional(),
  /** `^` typed without `#` (`[[Note^`): the link gets its `#`. */
  bare: Schema.boolean().optional(),
  /**
   * The text is typed inside a Markdown link's parentheses (`[text](`):
   * `note` names its file as a link does, and a suggestion is only the
   * destination (or the fragment), written from the vault's root after a
   * typed leading `/`, relative to the note after `./` or `../`, and in the
   * New link format otherwise.
   */
  destination: Schema.union(["format", "relative", "root"]).optional(),
  /**
   * Where the caret is in the note being edited, for `[[^^`: the block it
   * is in is not offered, as in Obsidian.
   */
  caret: Schema.number().min(0).optional(),
  /**
   * The caret's line, counted from 0, for links and tags: what is typed there
   * is told from the same name written elsewhere.
   */
  line: Schema.number().min(0).optional(),
  /** A link in a property is a wikilink whatever the setting for new links. */
  wikilinks: Schema.boolean().optional(),
});
/**
 * The id a picked block without one gets, as in Obsidian: `insert` at `at`
 * in the note at `uri`, if the text just before is still `before`. Offsets
 * are the editor's, where a CRLF line break counts once.
 */
export const blockId = Schema.object({
  uri: Schema.string().max(8192),
  at: Schema.number().min(0),
  before: Schema.string().min(1).max(64),
  // A generated id only: space or a blank line, then six hex digits.
  insert: Schema.string().pattern(/^(?: |\n\n)\^[0-9a-f]{6}$/u),
  /** The block is in the note being edited. */
  here: Schema.boolean(),
});
export const suggestion = Schema.object({
  replaceLink: Schema.boolean().optional(),
  /** Accepting keeps what was typed and only finishes the link. */
  keepTyped: Schema.boolean().optional(),
  /**
   * With Use Wikilinks off, the `[[…` typed becomes a Markdown link: of the
   * text as typed (`keepTyped`), else showing `insert`, a picked alias.
   */
  markdown: Schema.boolean().optional(),
  /** With `markdown`, a picked alias: the encoded path of its note. */
  destination: Schema.string().max(32768).optional(),
  /** With `markdown`: without a `|words`, the text is the heading's name. */
  namesHeading: Schema.boolean().optional(),
  /**
   * With Use Wikilinks off, what `#` or `^` writes for the row instead of
   * `insert`: a wikilink-shaped draft the list goes on from.
   */
  draft: Schema.string().max(32768).optional(),
  label: Schema.string().max(8192),
  insert: Schema.string().max(8192),
  detail: Schema.string().max(8192),
  blockId: blockId.optional(),
});
export type Query = Infer<typeof query>;
export type Suggestion = Infer<typeof suggestion>;
export const protocol = defineProtocol("suggest", {
  requests: {
    query: { params: query, result: Schema.array(suggestion).max(50) },
    addBlockId: { params: blockId, result: Schema.boolean() },
  },
  notifications: {
    /**
     * The block this note's own link was to get an id changed first, so no
     * link was inserted. The host tells the user, in words of its own.
     */
    blockChanged: Schema.object({}),
  },
});
