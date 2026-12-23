import {
  getSyncedVersion,
  receiveUpdates,
  sendableUpdates,
} from "@codemirror/collab";
import { ChangeSet, EditorState, StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { RpcError, type Endpoint } from "../../shared/rpc/endpoint";
import type { Cancellation } from "../../shared/rpc/lifecycle";
import { protocol } from "./protocol";
import { editGroup } from "./input-annotation";
import { TypedBurst } from "./typed-burst";
import { uprightSelection } from "../../webview/ui/upright-selection";
import { t } from "@workshop/l10n";

/** A function: the text is translated when shown, not when the module loads. */
const revisionMismatch = () =>
  t(
    "Document revisions differ. Keep this tab open and copy your edits before reopening.",
  );

/**
 * Failures that say nothing about the two documents: the host did not answer
 * in time (a busy extension host) or the workbench refused one edit. The
 * unconfirmed updates are still in the editor's collab state, and the host
 * drops any it already took (by client id), so sending again is safe.
 * Anything else (a revision the host does not know, an edit that does not fit
 * its revision) means the two have diverged, and retrying cannot fix that.
 */
function isTransient(error: unknown): boolean {
  return (
    error instanceof RpcError && (error.code === "Timeout" || isRefusal(error))
  );
}

function isRefusal(error: unknown): boolean {
  return error instanceof RpcError && error.code === "ApplyRefused";
}

/**
 * How many pushes in a row the host may refuse before the panel gives up: with
 * the back-off below, about 30 s. A refusal has no cause the panel can learn
 * or wait out (a read-only note, a closed document), so past this the typing
 * is going nowhere. A host that is only slow (`Timeout`) is never given up on:
 * it answers again when it is no longer busy.
 */
const MAX_REFUSALS = 8;

/** Wait before the next try: 0.5 s, doubling up to 8 s. */
function backoff(attempt: number): number {
  return Math.min(500 * 2 ** attempt, 8_000);
}

type UpdatesMessage = {
  version: number;
  updates: { clientID: string; changes: unknown }[];
};

export class Synchronizer {
  private sending = false;
  private stopped = false;
  /**
   * Set while the host's revision log is being fetched after a version skew.
   * Updates that arrive meanwhile wait in `held`: the fetched log may or may
   * not already contain them, and `receive` sorts that out once it lands.
   */
  private catchUp?: { held: UpdatesMessage[] };
  error?: string;
  /** Pending while a transient failure waits for its retry. */
  private retry?: ReturnType<typeof setTimeout>;
  private failures = 0;
  /** Pushes the host refused since one last went through. */
  private refusals = 0;
  /**
   * Set when the host's deadline cut a flush short with edits still unapplied,
   * until they land. The host is told, and shows it in VS Code.
   */
  private unsaved = false;
  private readonly waiting: { resolve(): void; reject(error: Error): void }[] =
    [];
  private readonly burst = new TypedBurst(() => this.pump());
  constructor(
    private readonly view: EditorView,
    private readonly rpc: Endpoint,
    private readonly status: (message: string) => void,
    private readonly retryDelay: (attempt: number) => number = backoff,
  ) {}
  /** Vim insert groups still being typed are held back (see TypedBurst). */
  holdTyping(isTyping: (group: string) => boolean): void {
    this.burst.isTyping = isTyping;
  }
  receive(message: UpdatesMessage): void {
    if (this.catchUp) {
      this.catchUp.held.push(message);
      return;
    }
    const synced = getSyncedVersion(this.view.state);
    if (message.version === synced) {
      this.applyUpdates(message);
      queueMicrotask(() => this.pump());
      return;
    }
    // A catch-up already replayed this message's revisions.
    if (message.version + message.updates.length <= synced || this.error) {
      return;
    }
    this.startCatchUp(synced, message);
  }
  /**
   * This panel's version differs from the one the host broadcast against, so
   * revisions in between were never applied here (a notification sent before
   * the webview was listening). Never replace the document: ask the host for
   * its log from our synced version and let the collab rules rebase the unsent
   * local edits over it. Replaying the log also confirms any edit the host
   * already took (matched by client id), where a full-text reset could not tell
   * an echo from a new edit and either dropped or duplicated typing.
   */
  private startCatchUp(version: number, message: UpdatesMessage): void {
    this.catchUp = { held: [message] };
    this.showSyncing();
    this.requestCatchUp(version);
  }
  /**
   * "Syncing…" while the panel is sending. Not after the host's deadline cut a
   * flush short: the edit is then reported as unsaved, and the panel must not
   * claim it is still syncing, even on a retry or a later push.
   */
  private showSyncing(): void {
    this.status(this.unsaved ? "" : t("Syncing…"));
  }
  private requestCatchUp(version: number): void {
    const held = this.catchUp!.held;
    void this.rpc.call(protocol, "catchUp", { version }).then(
      (log) => this.finishCatchUp(version, log, held),
      (error) => this.retryOrFail(error, () => this.requestCatchUp(version)),
    );
  }
  private finishCatchUp(
    requested: number,
    log: UpdatesMessage,
    held: UpdatesMessage[],
  ): void {
    if (this.stopped || this.error) {
      return;
    }
    delete this.catchUp;
    this.failures = 0;
    // An empty log cannot explain the skew that triggered the request.
    if (log.version !== requested || !log.updates.length) {
      this.fail(new Error(revisionMismatch()));
      return;
    }
    if (!this.applyUpdates(log)) {
      return;
    }
    this.status("");
    for (const message of held) {
      this.receive(message);
    }
    queueMicrotask(() => this.pump());
  }
  private applyUpdates(message: UpdatesMessage): boolean {
    try {
      const received = receiveUpdates(
        this.view.state,
        message.updates.map((update) => ({
          clientID: update.clientID,
          changes: ChangeSet.fromJSON(update.changes),
        })),
      );
      const { selection } = received.state;
      const upright = uprightSelection(selection);
      // In the same view update, so nothing draws or reads the inverted one.
      // An array: separate arguments would be merged as specs of one edit.
      if (upright === selection) {
        this.view.dispatch(received);
      } else {
        this.view.dispatch([
          received,
          received.state.update({ selection: upright }),
        ]);
      }
    } catch (error) {
      this.fail(error);
      return false;
    }
    this.acknowledge();
    return true;
  }
  /**
   * Tell the host which revision this panel has applied, so it can drop the
   * ones every panel has. Coalesced: only the latest value matters.
   */
  private acknowledge(): void {
    if (!this.stopped) {
      this.rpc.notify(
        protocol,
        "ack",
        { version: getSyncedVersion(this.view.state) },
        { coalesce: true },
      );
    }
  }
  pump(): void {
    if (
      this.stopped ||
      this.error ||
      this.catchUp ||
      this.retry ||
      this.view.composing ||
      this.sending
    ) {
      return;
    }
    const updates = sendableUpdates(this.view.state);
    if (!updates.length) {
      this.status("");
      this.landed();
      // A flush may be a save, which leaves the note clean. The next key must
      // then dirty it at once, not wait in a burst that a close would drop.
      if (this.waiting.length) {
        this.burst.markSent(undefined);
      }
      for (const pending of this.waiting.splice(0)) {
        pending.resolve();
      }
      return;
    }
    const group = updates[0]!.origin.annotation(editGroup);
    if (!this.waiting.length && this.burst.holds(updates, group)) {
      return;
    }
    this.sending = true;
    this.showSyncing();
    const end = updates.findIndex(
      (update) => update.origin.annotation(editGroup) !== group,
    );
    const batch = updates.slice(
      0,
      Math.min(512, end < 0 ? updates.length : end),
    );
    void this.rpc
      .call(protocol, "push", {
        version: getSyncedVersion(this.view.state),
        changes: batch.map((update) => update.changes.toJSON() as unknown[]),
        ...(group === undefined ? {} : { group }),
      })
      .then(
        (hold) => {
          this.sending = false;
          this.failures = 0;
          this.refusals = 0;
          // Only a push that landed, and that the host lets hold the typing
          // after it, marks its group sent: a refused first push is retried at
          // once, and so is the next key when a close would not ask to save.
          this.burst.markSent(hold ? group : undefined);
          this.pump();
        },
        (error) => {
          this.sending = false;
          this.retryOrFail(error, () => this.pump());
        },
      );
  }
  /**
   * Keep the typing and try again later after a transient failure; stop for
   * good after any other, or after `MAX_REFUSALS` refusals in a row. Waiting
   * flushes fail now with the reason, so a save reports it instead of timing
   * out, while the retry goes on behind it.
   */
  private retryOrFail(error: unknown, again: () => void): void {
    if (this.stopped || this.error) {
      return;
    }
    if (!isTransient(error)) {
      this.fail(error);
      return;
    }
    if (isRefusal(error) && ++this.refusals >= MAX_REFUSALS) {
      this.fail(
        new Error(
          t(
            "The host refused the edit {0} times in a row ({1}). Keep this tab open and copy your edits before reopening.",
            this.refusals,
            String(error),
          ),
        ),
      );
      return;
    }
    const reason = t("Not synced yet ({0}). Retrying…", String(error));
    this.status(reason);
    for (const pending of this.waiting.splice(0)) {
      pending.reject(new Error(reason));
    }
    this.retry = setTimeout(() => {
      delete this.retry;
      if (!this.stopped && !this.error) {
        again();
      }
    }, this.retryDelay(this.failures++));
  }
  /**
   * Resolves once the host has applied every edit so far. The host cancels
   * this call (`token`) when its save deadline passes. The save then goes on
   * without the pending edits, so the panel stops showing Syncing and tells
   * the host that they are not saved yet.
   */
  flush(token?: Cancellation): Promise<void> {
    if (this.error || this.stopped) {
      return Promise.reject(new Error(this.error ?? "Document closed"));
    }
    return new Promise((resolve, reject) => {
      const pending = {
        resolve() {
          void stopWatching?.();
          resolve();
        },
        reject(error: Error) {
          void stopWatching?.();
          reject(error);
        },
      };
      const stopWatching = token?.onCancel(() => {
        if (this.waiting.includes(pending)) {
          this.overrun();
        }
      });
      this.waiting.push(pending);
      this.pump();
    });
  }
  /**
   * The host gave up on a flush while edits were still unapplied. The save has
   * gone on without them, so the panel must not claim to be syncing.
   */
  private overrun(): void {
    if (this.unsaved || this.stopped) {
      return;
    }
    this.unsaved = true;
    // Only a "Syncing…" a push or catch-up is showing is stale now. A retry's
    // "Not synced yet…" is still true, so it stays.
    if (this.sending || this.catchUp) {
      this.status("");
    }
    this.reportUnsaved();
  }
  /** Every edit so far is applied, so what the host was told is no longer true. */
  private landed(): void {
    if (!this.unsaved) {
      return;
    }
    this.unsaved = false;
    this.reportUnsaved();
  }
  private reportUnsaved(): void {
    if (!this.stopped) {
      this.rpc.notify(protocol, "unsaved", { unsaved: this.unsaved });
    }
  }
  dispose(): void {
    clearTimeout(this.retry);
    delete this.retry;
    this.burst.cancel();
    this.stopped = true;
    this.error = "Document closed";
    for (const pending of this.waiting.splice(0)) {
      pending.reject(new Error(this.error));
    }
  }
  /**
   * Stop for good. The editor turns read-only: typing here would never reach
   * the note, and the status line already says to copy the unsent edits.
   */
  private fail(error: unknown): void {
    delete this.catchUp;
    this.burst.cancel();
    this.error = String(error);
    this.sending = false;
    this.status(this.error);
    for (const pending of this.waiting.splice(0)) {
      pending.reject(new Error(this.error));
    }
    // Not inside the dispatch whose failure may have brought us here.
    queueMicrotask(() =>
      this.view.dispatch({
        effects: StateEffect.appendConfig.of(EditorState.readOnly.of(true)),
      }),
    );
  }
}
