import { Schema, type Infer } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";
import { NOTE_ROW_LIMIT, ROW_TEXT_LIMIT } from "./limits";
const mark = Schema.object({
  from: Schema.number().min(0),
  to: Schema.number().min(0),
});
const marks = Schema.array(mark).max(ROW_TEXT_LIMIT);
export const matchRow = Schema.object({
  /** A line of the note, or a property's value. */
  text: Schema.string().max(ROW_TEXT_LIMIT + 6),
  /** The stretches of `text` that matched. */
  marks: marks.optional(),
  /** Where the row's first match is in the file, for a row of its text. */
  offset: Schema.number().min(0).optional(),
  /** The property's name, for a row of the frontmatter. */
  property: Schema.string().max(8192).optional(),
});
/** What a matching file shows beside its path. */
const resultDetails = {
  /** Obsidian's count of the file's matches; absent when there is none. */
  count: Schema.number().min(1).optional(),
  rows: Schema.array(matchRow).max(NOTE_ROW_LIMIT).optional(),
  /** Rows past a safety limit. */
  hiddenRows: Schema.number().min(1).optional(),
  /** The stretches of the file's path, its name among them, that matched. */
  pathMarks: marks.optional(),
  /** `path:` matched, so the header shows the whole path. */
  wholePath: Schema.boolean().optional(),
};
export const details = Schema.object(resultDetails);
export const result = Schema.object({
  path: Schema.string().max(8192),
  ...resultDetails,
});
export const response = Schema.object({
  results: Schema.array(result).max(100000),
  unreadable: Schema.number().min(0),
  /** Notes whose evaluation ran past its deadline, so the search went on without them. */
  skipped: Schema.array(Schema.string().max(8192)).max(100000).optional(),
  /** The search stopped at the result limit, so the notes after its last match were not searched. */
  truncated: Schema.boolean().optional(),
  /** The search stopped at the skip limit, so the notes after its last skip were not searched. */
  tooSlow: Schema.boolean().optional(),
});
export type SearchResponse = Infer<typeof response>;
export type SearchResult = Infer<typeof result>;
export type ResultDetails = Infer<typeof details>;
export type MatchRow = Infer<typeof matchRow>;
export type Mark = Infer<typeof mark>;
export const openTarget = Schema.object({
  path: Schema.string().max(8192),
  offset: Schema.number().min(0).optional(),
  /** Open at this property's line. */
  property: Schema.string().max(8192).optional(),
  /** In a tab of its own (Cmd/Ctrl-click or middle click). */
  tab: Schema.boolean().optional(),
  /** Open beside (Cmd/Ctrl+Alt-click), as Obsidian does for search matches. */
  side: Schema.boolean().optional(),
});
export type OpenTarget = Infer<typeof openTarget>;
export const protocol = defineProtocol("search", {
  requests: {
    query: {
      params: Schema.object({
        query: Schema.string().max(4096),
        source: Schema.string().max(32768),
        /** Correlates partial notifications with this request; omit to skip streaming. */
        id: Schema.string().min(1).max(64).optional(),
      }),
      result: response,
    },
    /** Open a result, at a row's match or property. */
    open: { params: openTarget, result: Schema.boolean() },
  },
  notifications: {
    changed: Schema.object({}),
    /** Matches an in-flight `query` found since its last partial (Obsidian streams results). */
    partial: Schema.object({
      id: Schema.string().min(1).max(64),
      results: Schema.array(result).max(100000),
      unreadable: Schema.number().min(0),
    }),
  },
});
