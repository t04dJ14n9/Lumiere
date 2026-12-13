import {
  collectGitWarmTargets,
  documentWarmEnabled,
  isWarmableMarkdown,
  nextWarmBatch,
  shouldWarmUri,
} from "./document-warm-policy";

/**
 * Host surface used by the warmer so unit tests can assert openTextDocument
 * call counts without loading the real VS Code API.
 */
export interface DocumentWarmHost {
  readonly appName: string;
  /** Resource-scoped `editor.warmTextDocument` for the target URI. */
  warmMode(resourceUri: string): "auto" | "on" | "off";
  openTextDocument(uri: string): Promise<void>;
  textDocumentUris(): ReadonlySet<string>;
}

function enabledFor(host: DocumentWarmHost, uri: string): boolean {
  return documentWarmEnabled({
    mode: host.warmMode(uri),
    appName: host.appName,
  });
}

async function openOnce(
  host: DocumentWarmHost,
  uri: string,
  pending: Set<string>,
): Promise<void> {
  pending.add(uri);
  try {
    await host.openTextDocument(uri);
  } catch {
    // Missing or unreadable notes are skipped.
  } finally {
    pending.delete(uri);
  }
}

/**
 * Materialize one note when the resource-scoped setting allows it. Safe to
 * call from any host. Reissue the open even for a document already held by
 * Cursor's built-in Markdown editor: the failing step is the view transfer.
 */
export async function warmMarkdownDocumentFor(
  uri: string,
  host: DocumentWarmHost,
): Promise<void> {
  if (!isWarmableMarkdown(uri) || !enabledFor(host, uri)) {
    return;
  }
  try {
    await host.openTextDocument(uri);
  } catch {
    // Missing or unreadable notes still go through openWith's own errors.
  }
}

/** Drain eligible git targets in bounded concurrency batches. */
async function drainGitWarmTargets(options: {
  host: DocumentWarmHost;
  targets: readonly string[];
  gitLimit: number;
  pending: Set<string>;
  live: () => boolean;
}): Promise<void> {
  const { host, targets, gitLimit, pending, live } = options;
  let offset = 0;
  while (live() && offset < targets.length) {
    const { batch, nextOffset } = nextWarmBatch(targets, offset, gitLimit);
    offset = nextOffset;
    if (batch.length === 0) {
      break;
    }
    await Promise.all(
      batch.map(async (uri) => {
        if (!live() || pending.has(uri)) {
          return;
        }
        if (!shouldWarmUri(uri, host.textDocumentUris())) {
          return;
        }
        if (!enabledFor(host, uri)) {
          return;
        }
        await openOnce(host, uri, pending);
      }),
    );
  }
}

/**
 * Notes one git sweep warms at most. A repository with more changed notes
 * would otherwise open a TextDocument for each on every state change; the
 * rest are still warmed in the foreground, before our editor opens them.
 */
const GIT_SWEEP_CAP = 256;

/**
 * Background warmer: document opens, create/change and git sweeps. Callers
 * share the same enablement and pending-key rules.
 */
export function createDocumentWarmer(
  host: DocumentWarmHost,
  options: { gitLimit?: number; gitCap?: number } = {},
): {
  warm: (uri: string) => void;
  warmOpenedDocument: (uri: string) => void;
  /**
   * Warm one repository's changed notes. A later sweep of the same `source`
   * (the repository) supersedes this one: it stops at its next batch.
   */
  warmGitChanges: (
    changeUris: Iterable<string>,
    live: () => boolean,
    source?: string,
  ) => void;
} {
  const gitLimit = options.gitLimit ?? 64;
  const gitCap = options.gitCap ?? GIT_SWEEP_CAP;
  const pending = new Set<string>();
  const latestSweep = new Map<string, number>();
  let sweeps = 0;
  let gitDrain = Promise.resolve();

  const warmOpenedDocument = (uri: string) => {
    if (!isWarmableMarkdown(uri) || !enabledFor(host, uri)) {
      return;
    }
    if (pending.has(uri)) {
      return;
    }
    void openOnce(host, uri, pending);
  };

  const warm = (uri: string) => {
    if (shouldWarmUri(uri, host.textDocumentUris())) {
      warmOpenedDocument(uri);
    }
  };

  const warmGitChanges = (
    changeUris: Iterable<string>,
    live: () => boolean,
    source?: string,
  ) => {
    const sweep = ++sweeps;
    if (source !== undefined) {
      latestSweep.set(source, sweep);
    }
    const current = () =>
      live() && (source === undefined || latestSweep.get(source) === sweep);
    // Capped before the per-note setting is read: that read is the cost.
    const targets = collectGitWarmTargets(
      changeUris,
      host.textDocumentUris(),
      gitCap,
    ).filter((uri) => enabledFor(host, uri));
    // All repositories and change events share one concurrency budget.
    gitDrain = gitDrain.then(() =>
      drainGitWarmTargets({ host, targets, gitLimit, pending, live: current }),
    );
  };

  return { warm, warmOpenedDocument, warmGitChanges };
}

/**
 * Background warming (the watcher and the git sweep) runs at once in Cursor.
 * Elsewhere it runs only while the setting is `on` for no resource or for a
 * workspace folder; `onMayChange` re-checks that. Returns the stop.
 */
export function gateBackgroundWarm(options: {
  appName: string;
  canWarmSomewhere: () => boolean;
  start: () => () => void;
  onMayChange: (listener: () => void) => () => void;
}): () => void {
  if (documentWarmEnabled({ mode: "auto", appName: options.appName })) {
    return options.start();
  }
  let live = true;
  let stopRunning: (() => void) | undefined;
  const sync = () => {
    if (options.canWarmSomewhere()) {
      stopRunning ??= options.start();
    } else {
      stopRunning?.();
      stopRunning = undefined;
    }
  };
  const unsubscribe = options.onMayChange(sync);
  sync();
  return () => {
    if (!live) {
      return;
    }
    live = false;
    unsubscribe();
    stopRunning?.();
    stopRunning = undefined;
  };
}
