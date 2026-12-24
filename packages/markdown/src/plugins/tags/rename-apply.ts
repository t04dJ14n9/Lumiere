/** Writes a tag rename into the vault's notes, as one edit. */
import { renameTagsInNote } from "../../markdown/tags/rewrite";
import { SourceCoordinates } from "../../shared/document/coordinates";
import type {
  HostDocument,
  HostDocuments,
  HostWorkspace,
  TextEdit,
} from "../../shared/host";
import type { VaultFile } from "../vault/api";

/** VS Code refuses an edit when a note moved on; this many tries, then skip it. */
const ATTEMPTS = 3;

export interface RenameRequest {
  from: string;
  to: string;
  files: readonly VaultFile[];
  report(phase: "read" | "save", done: number, total: number): void;
  isCancelled(): boolean;
}

export interface RenameOutcome {
  /** Notes rewritten. */
  changed: number;
  /** Distinct tag names below the renamed one that changed. */
  nested: number;
  /** Paths of notes left as they were. */
  failed: string[];
  /** Paths of notes rewritten that would not save. */
  unsaved: string[];
}

/** What a note's text needs: edits, `failed` when they cannot be made. */
type Change = { edits: TextEdit[]; nested: string[] } | "failed" | undefined;

interface Note {
  path: string;
  document: HostDocument;
  isReadOnly: boolean;
  /** The change to the text at one version of the document. */
  read?: { version: number; change: Change };
}

interface Plan {
  note: Note;
  edits: TextEdit[];
  nested: string[];
  version: number;
  wasClean: boolean;
}

interface Host {
  hostDocuments: HostDocuments;
  workspace: HostWorkspace;
}

function changeOf(
  { document, isReadOnly }: Note,
  { from, to }: RenameRequest,
): Change {
  try {
    const text = new SourceCoordinates(document.getText()).editor.toString();
    const change = renameTagsInNote(text, from, to);
    return change === "blocked" || (change && isReadOnly) ? "failed" : change;
  } catch {
    return "failed";
  }
}

/** The note's change from its text now, read again only when that moved on. */
function readNote(note: Note, request: RenameRequest): Change {
  const { version } = note.document;
  if (note.read?.version !== version) {
    note.read = { version, change: changeOf(note, request) };
  }
  return note.read.change;
}

/**
 * Open and read the notes one at a time, so that other work runs in between
 * and only what changes meanwhile is read again for the write.
 */
async function openNotes(
  host: Host,
  request: RenameRequest,
): Promise<{ notes: Note[]; failed: string[] }> {
  const { files, report, isCancelled } = request;
  const notes: Note[] = [];
  const failed: string[] = [];
  for (const [index, file] of files.entries()) {
    if (isCancelled()) {
      break;
    }
    report("read", index + 1, files.length);
    try {
      const note: Note = {
        path: file.path,
        isReadOnly: !(await host.workspace.isWritable(file.uri)),
        document: await host.hostDocuments.open(file.uri),
      };
      readNote(note, request);
      notes.push(note);
    } catch {
      failed.push(file.path);
    }
  }
  return { notes, failed };
}

/**
 * Apply every note's edits as one. Each try checks the notes' versions with
 * nothing awaited before the edit goes out, so no note is overwritten.
 */
async function writeNotes(
  host: Host,
  notes: readonly Note[],
  request: RenameRequest,
): Promise<{ written: Plan[]; failed: string[] }> {
  const failed: string[] = [];
  let pending = notes;
  for (let attempt = 1; ; attempt++) {
    const plans: Plan[] = [];
    for (const note of pending) {
      const change = readNote(note, request);
      if (change === "failed") {
        failed.push(note.path);
      } else if (change) {
        const { version, isDirty } = note.document;
        plans.push({ note, ...change, version, wasClean: !isDirty });
      }
    }
    if (
      plans.length === 0 ||
      (await host.hostDocuments.applyAll(changes(plans)))
    ) {
      return { written: plans, failed };
    }
    pending = plans.map((plan) => plan.note);
    if (attempt < ATTEMPTS) {
      continue;
    }
    // Leave out the notes still moving, and write the rest once more.
    const busy = plans.filter(
      (plan) => plan.note.document.version !== plan.version,
    );
    if (busy.length === 0 || attempt > ATTEMPTS) {
      failed.push(...pending.map((note) => note.path));
      return { written: [], failed };
    }
    failed.push(...busy.map((plan) => plan.note.path));
    pending = pending.filter((note) => !busy.some((p) => p.note === note));
  }
}

const changes = (plans: readonly Plan[]) =>
  plans.map(({ note, edits }) => ({ document: note.document, edits }));

/**
 * Save the notes that had no unsaved changes before the rename; the others
 * are left for their writer. Returns those that would not save.
 */
async function saveNotes(
  written: readonly Plan[],
  report: RenameRequest["report"],
): Promise<string[]> {
  const unsaved: string[] = [];
  for (const [index, { note, wasClean }] of written.entries()) {
    report("save", index + 1, written.length);
    if (wasClean && !(await note.document.save().catch(() => false))) {
      unsaved.push(note.path);
    }
  }
  return unsaved;
}

/** Undefined when cancelled, which is possible until the first write. */
export async function applyTagRename(
  host: Host,
  request: RenameRequest,
): Promise<RenameOutcome | undefined> {
  const opened = await openNotes(host, request);
  if (request.isCancelled()) {
    return undefined;
  }
  const { written, failed } = await writeNotes(host, opened.notes, request);
  return {
    changed: written.length,
    nested: new Set(written.flatMap((plan) => plan.nested)).size,
    failed: [...opened.failed, ...failed].sort(),
    unsaved: await saveNotes(written, request.report),
  };
}
