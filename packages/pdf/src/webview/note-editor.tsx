import type { AnnotationRef } from "@embedpdf/react/annotation";
import type React from "react";
import { useEffect, useRef } from "react";
import { changedText } from "../shared/note-hover";
import { MAX_NOTE } from "../shared/selection";
import { t } from "@workshop/l10n";

const MAC = /Mac|iPhone|iPad/u.test(navigator.userAgent);

/**
 * A note being written. The card holds it, not the field: the field is gone
 * while its mark's page is off screen.
 */
export interface NoteDraft {
  /** The mark it is written for. */
  key: string;
  ref: AnnotationRef;
  /** The note as it was when the edit started. */
  started: string;
  text: string;
  /** Whether a field has shown it: a later one is the page coming back. */
  wasShown?: boolean;
}

export interface NoteEditorProps {
  draft: NoteDraft;
  /**
   * The edit ends: with the text to keep (Cmd/Ctrl+Enter, or the focus or
   * the pointer going elsewhere), or undefined to keep the note as it was
   * (Escape, or a text left as it started: a note changed elsewhere meanwhile
   * is not written back). The card takes the first call only.
   */
  onDone: (text: string | undefined) => void;
  /** The draft's text changed. */
  onType: () => void;
}

/**
 * A mark's note being written, in the note card: a plain field for Markdown,
 * like the input boxes of VS Code's own widgets. Keys typed here are the
 * field's: the viewer's own (paging, Find, Escape) never see them.
 */
export function NoteEditor({
  draft,
  onDone,
  onType,
}: NoteEditorProps): React.JSX.Element {
  const field = useRef<HTMLTextAreaElement>(null);
  const keep = (): void => {
    onDone(changedText(draft.started, draft.text));
  };
  useEffect(() => {
    const input = field.current;
    // A new edit takes the focus. A field mounted again must not take it from
    // Find or wherever the reader went: the next keys would go into the note.
    const isFocusFree =
      !document.activeElement || document.activeElement === document.body;
    if (!draft.wasShown || isFocusFree) {
      input?.focus({ preventScroll: true });
    }
    draft.wasShown = true;
    input?.setSelectionRange(input.value.length, input.value.length);
  }, [draft]);
  const onKeyDown = (event: React.KeyboardEvent): void => {
    event.stopPropagation();
    // An input method's key: 229 is all Chromium says for some of them.
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onDone(undefined);
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      keep();
    }
  };
  return (
    <>
      <textarea
        ref={field}
        className="note-card-input"
        aria-label={t("Note")}
        placeholder={t("Write a note in Markdown")}
        defaultValue={draft.text}
        maxLength={Math.max(MAX_NOTE, draft.started.length)}
        spellCheck
        onChange={(event) => {
          draft.text = event.currentTarget.value;
          onType();
        }}
        onKeyDown={onKeyDown}
        onBlur={keep}
      />
      <div className="note-card-hint">
        {t("{0} to save · Escape to cancel", MAC ? "⌘Enter" : "Ctrl+Enter")}
      </div>
    </>
  );
}
