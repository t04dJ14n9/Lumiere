import { saveDocument } from "./save";
import { Authority } from "../../shared/document/authority";
import { hostTextDocument } from "../../shared/document/wire";
import type { Prepared } from "../../shared/document/authority";
import type { Text } from "@codemirror/state";
import type {
  HostDocument,
  HostServices,
  SourceEdit,
  TextEdit,
} from "../../shared/host";
import { RpcError, type Endpoint } from "../../shared/rpc/endpoint";
import { UNDO_STEP_LIMIT, UndoGroups } from "./undo-groups";
import { protocol } from "./protocol";
import type { DocumentSession } from "./api";
import { UnsavedNotice } from "./unsaved-notice";
/**
 * How long panels may take to answer a flush, in all. VS Code gives every
 * listener of a save one 1.5 s budget, skips those after one that overruns
 * and stops calling a listener that overruns three times.
 */
const FLUSH_BUDGET_MS = 1200;

/** The moment a flush that starts now must be done by. */
export function flushDeadline(): number {
  return Date.now() + FLUSH_BUDGET_MS;
}

/**
 * `sent`: the last revision broadcast to the panel; `acked`: the last one it
 * applied; `queued`: the base revisions of its pushes not yet prepared. A
 * queued push still needs its base revision, so the log keeps it.
 */
interface PanelClient {
  rpc: Endpoint;
  sent: number;
  acked: number;
  queued: number[];
}

export class Session implements DocumentSession {
  readonly authority: Authority;
  private readonly clients = new Map<string, PanelClient>();
  private queue: Promise<unknown> = Promise.resolve();
  private actions: Promise<unknown> = Promise.resolve();
  private expected?: Prepared;
  /**
   * Undo checkpoints name the note's text by its immutable `Text`, compared
   * by content only when Undo or Redo runs: typing hashes nothing. The
   * authority's successive texts share their unchanged parts, so a
   * checkpoint keeps little more than what its step changed, and comparing
   * two of them skips what they share.
   */
  private readonly groups = new UndoGroups<Text>(
    (left, right) => left.eq(right),
    UNDO_STEP_LIMIT,
  );
  private historyAction = false;
  private readonly notice: UnsavedNotice;
  private saveEcho?: string;
  private saving = false;
  constructor(
    readonly document: HostDocument,
    private readonly host: HostServices,
  ) {
    this.authority = new Authority(document.getText());
    this.notice = new UnsavedNotice(document.uri, host.dialogs);
  }
  markSaved(text: string): void {
    this.saveEcho = text;
    this.saving = false;
  }
  /** A save has begun; until it ends no panel may hold typing. */
  beginSave(): void {
    this.saving = true;
  }
  /**
   * A panel may hold typing only while a close would still ask to save it:
   * the note is dirty, no save is under way, and this is its only tab.
   */
  private mayHold(): boolean {
    return this.document.isDirty && !this.saving && this.document.tabs === 1;
  }
  async save(write?: () => Promise<boolean>): Promise<boolean> {
    const ok = await saveDocument(this.document, this.host, write);
    if (ok) {
      this.markSaved(this.document.getText());
    }
    return ok;
  }
  withAction<T>(action: () => Promise<T>): Promise<T> {
    const result = this.actions.then(action);
    this.actions = result.catch(() => {});
    return result;
  }
  get text(): string {
    return this.authority.doc.toString();
  }
  get version(): number {
    return this.authority.version;
  }
  mapOffsets(version: number, offsets: readonly number[]): readonly number[] {
    return this.authority.mapOffsets(version, offsets);
  }
  attach(id: string, rpc: Endpoint) {
    if (this.clients.has(id)) {
      throw new Error("Duplicate panel");
    }
    // readyAnswer builds the panel's first version right after this call, so
    // the panel starts at this version, already applied.
    const client: PanelClient = {
      rpc,
      sent: this.version,
      acked: this.version,
      queued: [],
    };
    this.clients.set(id, client);
    const stopAck = rpc.on(protocol, "ack", ({ version }) =>
      this.acknowledge(client, version),
    );
    const stopUnsaved = rpc.on(protocol, "unsaved", ({ unsaved }) =>
      this.notice.setUnsaved(id, unsaved),
    );
    const stop = rpc.handle(protocol, "push", (params) =>
      this.submitPush(id, client, params),
    );
    const stopCatchUp = this.serveCatchUp(client);
    return async () => {
      this.clients.delete(id);
      this.notice.setUnsaved(id, false);
      await stopUnsaved();
      await stopAck();
      this.compact();
      await stopCatchUp();
      await stop();
    };
  }
  /** A panel's edit, applied to the host once the edits before it are. */
  private submitPush(
    id: string,
    client: PanelClient,
    params: { version: number; changes: unknown[]; group?: string },
  ): Promise<boolean> {
    this.acknowledge(client, params.version);
    client.queued.push(params.version);
    const request = this.queue.then(async () => {
      let prepared: Prepared | undefined;
      try {
        prepared = this.authority.prepare(params.version, params.changes, id);
      } finally {
        client.queued.splice(client.queued.indexOf(params.version), 1);
      }
      if (!prepared) {
        return false;
      }
      const before = this.authority.doc;
      if (prepared.text.eq(this.authority.doc)) {
        this.authority.record(this.document.getText(), prepared);
        this.broadcast();
        return false;
      }
      const edits = this.hostEdits(prepared);
      this.expected = prepared;
      try {
        if (!(await this.host.hostDocuments.apply(this.document, edits))) {
          // The panel keeps the edit and sends it again (sync.ts).
          throw new RpcError(
            "ApplyRefused",
            "The host could not apply the edit.",
          );
        }
        // Real workbenches fire change before apply resolves. Fakes may not.
        if (this.expected) {
          this.changed();
        }
        this.groups.record(
          before,
          this.authority.doc,
          params.group === undefined ? undefined : `${id}/${params.group}`,
        );
      } finally {
        delete this.expected;
      }
      return this.mayHold();
    });
    this.queue = request.catch(() => {});
    return request;
  }
  /** The prepared changes as edits to the host document, in its line endings. */
  private hostEdits(prepared: Prepared): TextEdit[] {
    const edits: TextEdit[] = [];
    prepared.changes.iterChanges((...change) => {
      const [from, to, , , insert] = change;
      edits.push({
        from,
        to,
        insert: insert.sliceString(0, insert.length, this.document.eol),
      });
    });
    return edits;
  }
  /**
   * A panel whose version differs from `client.sent` missed a broadcast, and
   * only the revision log can tell which of its unsent edits the host already
   * has. The answer covers everything up to now, so broadcasts resume from there.
   */
  private serveCatchUp(client: PanelClient) {
    return client.rpc.handle(protocol, "catchUp", ({ version }) => {
      const updates = this.authority.since(version);
      client.sent = this.version;
      this.acknowledge(client, version);
      return { version, updates };
    });
  }

  /**
   * A panel has applied revision `version` (its push or catch-up says so, and
   * its ack notification after every update). Revisions that every panel has
   * applied are no longer needed for catch-up, so the log can drop them.
   */
  private acknowledge(client: PanelClient, version: number): void {
    client.acked = Math.max(client.acked, Math.min(version, this.version));
    this.compact();
  }

  /**
   * Drop the revisions every attached panel still has use for: those it has
   * applied, and those its queued pushes are based on (none attached: all).
   */
  private compact(): void {
    const floors = [...this.clients.values()].map((client) =>
      Math.min(client.acked, ...client.queued),
    );
    this.authority.compact(Math.min(this.version, ...floors));
  }
  /**
   * The host's text changed. `edits` are VS Code's ranges for the change when
   * it reported them; without them the text is diffed.
   */
  changed(edits?: readonly SourceEdit[]): void {
    const native = edits && { edits, eol: this.document.eol };
    const hostText = this.document.getText();
    // Built once: on a large note each build is a pass over the whole text.
    const hostDocument = hostTextDocument(
      hostText,
      this.document.eol,
      this.expected?.text,
    );
    // A change event with no new text (a dirty-state change; Cursor can send
    // one before an edit lands) must not consume the expected panel edit.
    if (hostDocument.eq(this.authority.doc)) {
      if (this.saveEcho !== undefined && hostText === this.saveEcho) {
        delete this.saveEcho;
      }
      return;
    }
    // Own save can echo as a host rewrite of the same bytes. Record without
    // wiping undo grouping.
    if (this.saveEcho !== undefined && hostText === this.saveEcho) {
      delete this.saveEcho;
      this.authority.record(hostDocument, this.expected, native);
      delete this.expected;
      this.broadcast();
      return;
    }
    if (this.expected || this.historyAction) {
      this.authority.record(hostDocument, this.expected, native);
      delete this.expected;
      this.broadcast();
      return;
    }
    // Real host rewrite (agent / git / reload). Drop any armed saveEcho so a
    // later identical echo cannot false-match after this external rewrite.
    if (!this.document.isDirty) {
      delete this.saveEcho;
      this.authority.record(hostDocument, undefined, native);
      this.broadcast();
      return; // keep UndoGroups
    }
    // The document changed under unsaved edits, and its text is the whole
    // truth: a formatter, an agent or another extension edited the live buffer
    // (VS Code), or a host that owns its files merged an outside rewrite of
    // the file into the unsaved text (`mergeDiskChange`). Either way the
    // unsaved text is already in it, so merging here again would undo the
    // other change wherever the two overlap. VS Code never reloads a dirty
    // note from disk (it reports a conflict on save), so a rewrite of the file
    // never reaches this branch there. The groups do not know this edit, so grouping starts afresh.
    delete this.saveEcho;
    this.groups.clear();
    this.authority.record(hostDocument, undefined, native);
    this.broadcast();
  }
  private broadcast(): void {
    for (const client of this.clients.values()) {
      if (client.sent === this.version) {
        continue;
      }
      client.rpc.notify(protocol, "updates", {
        version: client.sent,
        updates: this.authority.since(client.sent),
      });
      client.sent = this.version;
    }
  }
  /**
   * Bring in every panel's unsent typing. Only the failure of `origin`, the
   * panel asking, rejects on its own: another panel of the note that cannot
   * answer (busy, or stopped syncing) must not make Save, Undo or Redo fail in
   * this one. Panels and the host's pending edits share one `deadline` (a
   * `flushDeadline()`), so flushes that follow each other can share one. When
   * the deadline passes with a host edit still pending, an explicit flush
   * (`origin` given) rejects; a native save resolves (see `drained`).
   */
  async flush(origin?: string, deadline = flushDeadline()): Promise<void> {
    // The panels are asked together, so they share what time is left.
    const timeout = Math.max(deadline - Date.now(), 0);
    await Promise.all(
      [...this.clients].map(([id, client]) => {
        const flushed = client.rpc.call(protocol, "flush", {}, { timeout });
        return id === origin ? flushed : flushed.catch(() => false);
      }),
    );
    await this.drained(deadline, origin !== undefined);
  }

  /**
   * Wait until the host has applied the edits already sent, but not past
   * `deadline`: a host edit that is still being applied must not hold a save
   * beyond its budget. Past it, an explicit Save or Undo fails, so the user
   * learns the edit is not synced. A native save goes on without it, and the
   * panel keeps the edit pending; nothing reports it as saved.
   */
  private async drained(deadline: number, explicit: boolean): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<void>((resolve, reject) => {
      const ms = Math.max(deadline - Date.now(), 0);
      timer = setTimeout(() => {
        if (explicit) {
          reject(
            new RpcError(
              "Timeout",
              `the host did not apply the edit within ${ms} ms`,
            ),
          );
        } else {
          resolve();
        }
      }, ms);
    });
    try {
      await Promise.race([this.queue, expired]);
    } finally {
      clearTimeout(timer);
    }
  }
  async history(action: "undo" | "redo"): Promise<void> {
    this.historyAction = true;
    try {
      await this.groups.run(
        action,
        () => this.authority.doc,
        () => this.host.hostCommands.execute(action),
      );
    } finally {
      this.historyAction = false;
    }
  }
}
