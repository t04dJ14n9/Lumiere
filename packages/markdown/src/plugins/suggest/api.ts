import type { EditorState, TransactionSpec } from "@codemirror/state";
import type { Disposer } from "@workshop/core";
import type { Query } from "./protocol";
export interface SuggestionContext {
  state: EditorState;
  pos: number;
}
export interface SuggestionTrigger extends Query {
  from: number;
  closeLink: boolean;
  /** Accepting with Enter adds a space after, as Obsidian does for a tag. */
  spaceAfter?: boolean;
  /**
   * With Use Wikilinks off: Shift+Enter writes a Markdown link. The trigger
   * says so, as the key can come before the host has answered with a list.
   */
  markdown?: boolean;
}
/** One entry of a list the webview makes itself. */
export interface LocalSuggestion {
  label: string;
  /** Build the acceptance edit from the current document and completion range. */
  apply: (
    state: EditorState,
    range: { from: number; to: number },
  ) => TransactionSpec;
  /** A swatch of this highlight colour (`default` too) before the label. */
  swatch?: string;
}
/**
 * A list the webview makes itself, with no request to the host (highlight
 * colours after `==`). Tab does not take an entry, as in Obsidian.
 */
export interface LocalSuggestions {
  at: number;
  options: readonly LocalSuggestion[];
}
export type SuggestionSource = (
  context: SuggestionContext,
) => SuggestionTrigger | LocalSuggestions | undefined;
/** A field's whole text and caret once a suggestion is accepted. */
export interface FieldEdit {
  text: string;
  caret: number;
}
export interface FieldSuggestion {
  label: string;
  detail: string;
  /** As Enter accepts it in the editor, and as Tab does. */
  enter: FieldEdit;
  tab: FieldEdit;
}
export interface Suggest {
  register(source: SuggestionSource): Disposer;
  /** The editor's list for `text` typed in a field outside the note's text. */
  complete(text: string, caret: number): Promise<readonly FieldSuggestion[]>;
}
declare module "@workshop/core" {
  interface Services {
    suggest: Suggest;
  }
  interface Events {
    /** @mode bail */ "suggest/trigger": SuggestionSource;
  }
}
