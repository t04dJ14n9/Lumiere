import { Text } from "@codemirror/state";
import type { VaultIndex, VaultFile } from "../vault/api";
import { parseMarkdown } from "../../markdown/dialect/parser";
import { withoutCarriageReturns } from "../../markdown/metadata/source-offsets";
import type { Cancellation } from "../../shared/rpc/lifecycle";
import { RpcError } from "../../shared/rpc/lifecycle";
import { stemOf } from "../../shared/vault-path";
import { NAME_ORDER } from "../../shared/name-order";
import {
  SearchTimeoutError,
  type SearchEvaluator,
  type SearchVerdict,
} from "./runner";
import type { SearchResponse, SearchResult } from "./protocol";
import {
  SEARCH_RESULT_LIMIT,
  SEARCH_ROW_LIMIT,
  SEARCH_SKIP_LIMIT,
} from "./limits";
import {
  documentKind,
  type SearchDocument,
} from "../../markdown/search/evaluate";
import { readAhead } from "./read-ahead";
export interface SearchInput {
  vault: VaultIndex;
  /** The note holding the query block: its own query blocks are not searched. */
  source: string;
  /** Evaluates the query, and finds a hit's rows, in a worker. */
  worker: SearchEvaluator;
  token: Cancellation;
  read(uri: string): Promise<string>;
  /** Called with the matches found since the last call, as files are scored (throttled). */
  onPartial?: (snapshot: SearchResponse) => void;
}
/** Minimum gap between partial snapshots; final sort still arrives via the RPC result. */
const PARTIAL_INTERVAL_MS = 32;
/**
 * Notes read ahead of the one being evaluated. Reads overlap, so a vault on
 * a slow disk is not searched one round trip at a time; evaluation stays in
 * order, one document at a time, so each keeps its own worker deadline.
 */
const READ_AHEAD = 8;

/** A file's search document, or why it has none. */
type Prepared =
  | { kind: "document"; document: SearchDocument }
  | { kind: "skip" }
  | { kind: "failed"; error: unknown };

export async function searchVault(input: SearchInput): Promise<SearchResponse> {
  const { vault, source, worker, token } = input;
  const origin = vault.files().find((file) => file.uri === source);
  if (!origin) {
    throw new Error("Unknown search source");
  }
  await worker.ready;
  const results: SearchResponse["results"] = [];
  const skipped: string[] = [];
  let unreadable = 0;
  let stopped: Stop | undefined;
  let rowsLeft = SEARCH_ROW_LIMIT;
  const emit = createPartialEmitter(results, input.onPartial);
  const files = vault
    .files()
    .filter((file) => !file.excluded)
    .sort((a, b) => byNumberedName(a.path, b.path));
  const documents = readAhead(
    files,
    (file) => prepareDocument(input, origin.path, file),
    READ_AHEAD,
  );
  for (const file of files) {
    stopped = stopBefore(results, skipped);
    if (stopped) {
      break;
    }
    const prepared = token.cancelled ? undefined : await documents.next();
    const outcome = prepared
      ? await evaluateDocument(input, { origin, file, prepared })
      : "cancel";
    if (outcome === "cancel") {
      emit.flush();
      throw new RpcError("Cancelled", "Search cancelled");
    }
    if (outcome === "unreadable") {
      emit.push(++unreadable);
    } else if (outcome === "timeout") {
      skipped.push(file.path);
    } else if (outcome !== "skip") {
      results.push(withinRowLimit(outcome, rowsLeft));
      rowsLeft -= results.at(-1)!.rows?.length ?? 0;
      emit.push(unreadable);
    }
  }
  emit.flush();
  results.sort(
    (a, b) =>
      byNumberedName(stemOf(a.path), stemOf(b.path)) ||
      byNumberedName(a.path, b.path),
  );
  return {
    results,
    unreadable,
    ...(skipped.length > 0 ? { skipped } : {}),
    ...(stopped ? { [stopped]: true } : {}),
  };
}

function byNumberedName(a: string, b: string): number {
  return NAME_ORDER.compare(a, b) || a.localeCompare(b);
}

/** `result` with no more rows than the search has room for. */
function withinRowLimit(result: SearchResult, room: number): SearchResult {
  const rows = result.rows ?? [];
  if (rows.length <= room) {
    return result;
  }
  return {
    ...result,
    rows: rows.slice(0, room),
    hiddenRows: (result.hiddenRows ?? 0) + rows.length - room,
  };
}

/** Why a search ends before its next note: a limit it has reached. */
type Stop = "truncated" | "tooSlow";

/**
 * Checked before each note, so a search whose last note reaches a limit is
 * not reported as cut short.
 */
function stopBefore(
  results: readonly unknown[],
  skipped: readonly string[],
): Stop | undefined {
  if (results.length >= SEARCH_RESULT_LIMIT) {
    return "truncated";
  }
  return skipped.length >= SEARCH_SKIP_LIMIT ? "tooSlow" : undefined;
}

/** Never rejects: a read that fails counts as an unreadable file. */
async function prepareDocument(
  input: SearchInput,
  originPath: string,
  file: VaultFile,
): Promise<Prepared> {
  if (documentKind(file.path) === "file" && !input.worker.includesFiles) {
    return { kind: "skip" };
  }
  try {
    const document = await searchDocument(input, file, originPath);
    return { kind: "document", document };
  } catch (error) {
    return { kind: "failed", error };
  }
}

async function evaluateDocument(
  input: SearchInput,
  target: { origin: { path: string }; file: VaultFile; prepared: Prepared },
): Promise<SearchResult | "skip" | "unreadable" | "timeout" | "cancel"> {
  const { worker, token } = input;
  const { origin, file, prepared } = target;
  if (token.cancelled) {
    return "cancel";
  }
  if (prepared.kind === "skip") {
    return "skip";
  }
  if (prepared.kind === "failed") {
    return "unreadable";
  }
  let verdict: SearchVerdict;
  try {
    verdict = await worker.matches(prepared.document);
    if (verdict.needsText) {
      // Matched on the index's tags: the rows need the note itself.
      verdict = await worker.matches(
        await searchDocument(input, file, origin.path, true),
      );
    }
  } catch (error) {
    if (worker.stopped || token.cancelled) {
      throw error;
    }
    return error instanceof SearchTimeoutError ? "timeout" : "unreadable";
  }
  if (!verdict.matched) {
    return "skip";
  }
  return { path: file.path, ...verdict.details };
}

/**
 * Streams the matches found since the last partial, at most once per
 * PARTIAL_INTERVAL_MS. It reads `results` when it sends, so a hit costs no
 * copy, and a search with n hits sends n results in all, not n²/2.
 */
function createPartialEmitter(
  results: SearchResponse["results"],
  onPartial?: (snapshot: SearchResponse) => void,
) {
  if (!onPartial) {
    return { push() {}, flush() {} };
  }
  let last = 0;
  let sent = 0;
  let unreadable = 0;
  let isPending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const send = () => {
    last = Date.now();
    isPending = false;
    const added = results.slice(sent);
    sent = results.length;
    onPartial({ results: added, unreadable });
  };
  const cancelTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    push(count: number) {
      unreadable = count;
      isPending = true;
      const now = Date.now();
      if (now - last >= PARTIAL_INTERVAL_MS) {
        cancelTimer();
        send();
        return;
      }
      timer ??= setTimeout(
        () => {
          timer = undefined;
          if (isPending) {
            send();
          }
        },
        PARTIAL_INTERVAL_MS - (now - last),
      );
    },
    flush() {
      cancelTimer();
      if (isPending) {
        send();
      }
    },
  };
}
function indexedMetadata(vault: VaultIndex, path: string) {
  const cached = vault.metadata(path);
  return (
    cached && {
      tags: cached.tags.map(({ tag }) => tag.replace(/^#/, "")),
      properties: cached.frontmatter ?? {},
    }
  );
}

async function searchDocument(
  input: Pick<SearchInput, "vault" | "worker" | "read">,
  file: VaultFile,
  originPath: string,
  withText = false,
): Promise<SearchDocument> {
  const kind = documentKind(file.path);
  const requiresText = withText || input.worker.requiresText;
  const metadata =
    input.worker.requiresMetadata && !requiresText
      ? indexedMetadata(input.vault, file.path)
      : undefined;
  const needsMetadata =
    input.worker.requiresMetadata && kind === "markdown" && !metadata;
  const isSearchable = kind === "markdown" || kind === "canvas";
  const read = isSearchable && (requiresText || needsMetadata);
  const raw = read ? await input.read(file.uri) : "";
  const text =
    kind === "markdown" && file.path === originPath
      ? blankQueryFences(raw)
      : raw;
  return {
    path: file.path,
    kind,
    text,
    ...(!read && metadata && { metadata }),
  };
}

/** The note's text with its query blocks blanked, wherever they are nested. */
function blankQueryFences(source: string): string {
  // Lezer ends lines at `\n` and would read a `\r` as part of a fence.
  const { text, toSource } = withoutCarriageReturns(source);
  let blanked = source;
  parseMarkdown(Text.of(text.split("\n"))).iterate({
    enter({ name, from, to, node }) {
      const info = name === "FencedCode" ? node.getChild("CodeInfo") : null;
      if (!info || !/^query\b/i.test(text.slice(info.from, info.to))) {
        return;
      }
      const start = toSource(from);
      const end = toSource(to);
      blanked =
        blanked.slice(0, start) +
        blanked.slice(start, end).replace(/[^\r\n]/g, " ") +
        blanked.slice(end);
    },
  });
  return blanked;
}
