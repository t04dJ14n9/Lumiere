import type { PropertyEdit } from "../../markdown/properties";
import { propertyEditedText } from "../../markdown/properties/edited-text";

/** What a refused edit's input held, to put back where it was typed. */
export interface Draft {
  /** The row the input was in. */
  key: string;
  /** The attribute naming the input's role: value, list item or name. */
  role: string;
  text: string;
}

/** One edit the view made, as the host is to apply it. */
export interface SentEdit {
  token: number;
  expected: string;
  operation: PropertyEdit;
  displayed: readonly string[];
}

interface QueuedEdit {
  operation: PropertyEdit;
  displayed: readonly string[];
  draft: Draft | undefined;
}

/** One note's edits: what the host confirmed and what waits on top of it. */
interface NoteEdits {
  token: number;
  /** The frontmatter the host last sent or acknowledged. */
  confirmed: string;
  queue: QueuedEdit[];
}

export interface LedgerEvents {
  /** Send one edit; resolves to the host's frontmatter after it, applied or not. */
  send(edit: SentEdit): Promise<{ applied: boolean; header: string }>;
  /** What the view shows changed: draw the sheet from `source()` again. */
  changed(): void;
  /**
   * The host refused an edit to the note `token` names, and the edits made
   * after it: these were their drafts. The view shows the host's text.
   */
  refused(token: number, drafts: readonly Draft[]): void;
}

/**
 * The File Properties view's edits until the host acknowledges them. The
 * sheet commits synchronously, so an edit is accepted here at once and
 * shown on top of the frontmatter the host last confirmed; it is sent when
 * the edit before it is acknowledged, with that confirmed frontmatter as
 * what the host must still find. One edit is in flight at a time, so the
 * host never judges an edit against a prediction made here. A refusal drops
 * the note's edits still queued, since each was made on top of the refused
 * one, and hands their drafts back. Edits made to a note before another
 * came to the front still go to it.
 */
export class EditLedger {
  private current: NoteEdits | undefined;
  /** Notes that left the front with edits still to send, oldest first. */
  private readonly leaving: NoteEdits[] = [];
  private isSending = false;
  private idleWaiters: (() => void)[] = [];

  constructor(private readonly events: LedgerEvents) {}

  /** The note the view shows, by the host's token; undefined for none. */
  get target(): number | undefined {
    return this.current?.token;
  }

  /** Another note, or none, is in front. */
  show(token: number | undefined, header: string): void {
    if (this.current?.queue.length) {
      this.leaving.push(this.current);
    }
    this.current =
      token === undefined ? undefined : { token, confirmed: header, queue: [] };
    this.events.changed();
  }

  /** The frontmatter as the view shows it: confirmed, with queued edits on top. */
  source(): string {
    const note = this.current;
    if (!note) {
      return "";
    }
    let text = note.confirmed;
    for (const edit of note.queue) {
      text =
        propertyEditedText({
          source: text,
          expected: text,
          operation: edit.operation,
          displayed: edit.displayed,
        }) ?? text;
    }
    return text;
  }

  /**
   * Accept an edit the sheet made against `expected`, the frontmatter it
   * showed. False, as the inline sheet answers, when that is no longer what
   * the view shows or the edit cannot apply to it.
   */
  edit(
    expected: string,
    operation: PropertyEdit,
    options: { displayed: readonly string[]; draft?: Draft },
  ): boolean {
    const note = this.current;
    if (!note) {
      return false;
    }
    const shown = this.source();
    const next = propertyEditedText({
      source: shown,
      expected,
      operation,
      displayed: options.displayed,
    });
    if (next === undefined) {
      return false;
    }
    if (next === shown) {
      return true;
    }
    note.queue.push({
      operation,
      displayed: options.displayed,
      draft: options.draft,
    });
    this.events.changed();
    this.sendNext();
    return true;
  }

  /** The host's frontmatter changed outside this view. */
  external(token: number, header: string): void {
    const note = this.current;
    if (note?.token !== token) {
      return;
    }
    note.confirmed = header;
    // A queued edit's acknowledgement carries the newer text, or its refusal
    // hands its draft back; until then the view keeps showing the edits.
    if (note.queue.length === 0) {
      this.events.changed();
    }
  }

  /** Resolves once every accepted edit has been acknowledged or refused. */
  idle(): Promise<void> {
    if (!this.next()) {
      return Promise.resolve();
    }
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** The note whose first queued edit goes next. */
  private next(): NoteEdits | undefined {
    while (this.leaving[0] && this.leaving[0].queue.length === 0) {
      this.leaving.shift();
    }
    return (
      this.leaving[0] ?? (this.current?.queue.length ? this.current : undefined)
    );
  }

  private sendNext(): void {
    if (this.isSending) {
      return;
    }
    const note = this.next();
    const edit = note?.queue[0];
    if (!note || !edit) {
      for (const resolve of this.idleWaiters.splice(0)) {
        resolve();
      }
      return;
    }
    this.isSending = true;
    const expected = note.confirmed;
    void this.events
      .send({
        token: note.token,
        expected,
        operation: edit.operation,
        displayed: edit.displayed,
      })
      .then(
        (answer) => this.answered(note, edit, answer),
        () => this.answered(note, edit, { applied: false, header: expected }),
      );
  }

  private answered(
    note: NoteEdits,
    edit: QueuedEdit,
    answer: { applied: boolean; header: string },
  ): void {
    this.isSending = false;
    if (note.queue[0] !== edit) {
      this.sendNext();
      return;
    }
    note.confirmed = answer.header;
    const isShown = note === this.current;
    if (answer.applied) {
      note.queue.shift();
      if (isShown && note.queue.length === 0) {
        this.events.changed();
      }
    } else {
      const drafts = note.queue.flatMap((queued) =>
        queued.draft ? [queued.draft] : [],
      );
      note.queue.length = 0;
      if (isShown) {
        this.events.changed();
      }
      this.events.refused(note.token, drafts);
    }
    this.sendNext();
  }
}
