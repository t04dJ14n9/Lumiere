import { Transaction } from "@codemirror/state";

/**
 * A typed burst is sent once the typing has paused this long, so one pause
 * ends one undo step.
 */
export const BURST_IDLE_MS = 1000;

/**
 * Held typing is sent at most this long after the previous push landed, so the
 * text reaches the document while a long insert goes on. It stays under the
 * 2 s autosave delay, so each push restarts that countdown before it ends and
 * a long insert is not saved while the typing goes on.
 */
export const BURST_LIMIT_MS = 1500;

/** How long unsent typing may still wait, in ms; 0 means send it now. */
export function burstWait(sent: number, last: number, now: number): number {
  return Math.max(
    0,
    Math.min(BURST_IDLE_MS - (now - last), BURST_LIMIT_MS - (now - sent)),
  );
}

/**
 * Each push is one `workspace.applyEdit`, which VS Code records as one undo
 * step, and `u` replays those steps one round trip each. So while a Vim insert
 * is being typed, its updates wait and go as one push. The first key of an
 * insert, and the first key after a flush (a save leaves the note clean), is
 * sent at once so the note turns dirty straight away. Held typing also goes at
 * the next pump once insert mode ends. Replace this with `undoStopBefore: false`
 * once VS Code's `workspaceEditUndoStops` API is stable.
 */
export class TypedBurst {
  private wake?: ReturnType<typeof setTimeout>;
  private sentGroup: string | undefined;
  private sentAt = 0;
  isTyping: (group: string) => boolean = () => false;
  constructor(private readonly resume: () => void) {}
  markSent(group: string | undefined): void {
    this.sentGroup = group;
    this.sentAt = Date.now();
  }
  /** True when `updates` wait; `resume` is called when they are due. */
  holds(
    updates: readonly { origin: Transaction }[],
    group: string | undefined,
  ): boolean {
    this.cancel();
    if (
      group === undefined ||
      group !== this.sentGroup ||
      !this.isTyping(group)
    ) {
      return false;
    }
    // CodeMirror stamps every transaction with its time, so this is set.
    const last = updates.at(-1)!.origin.annotation(Transaction.time)!;
    const wait = burstWait(this.sentAt, last, Date.now());
    if (wait === 0) {
      return false;
    }
    this.wake = setTimeout(this.resume, wait);
    return true;
  }
  cancel(): void {
    clearTimeout(this.wake);
    delete this.wake;
  }
}
