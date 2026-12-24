import { fuzzyMatch } from "../../shared/fuzzy";
import type { PickItem } from "../../shared/host";
import {
  folderOf,
  isMarkdownPath,
  nameOf,
  withoutNoteExtension,
} from "../../shared/vault-path";
import type { VaultFile, VaultIndex } from "../vault/api";
import { versionStamp } from "../../shared/version-stamp";
import { t } from "@workshop/l10n";

export type SwitcherTarget =
  | { kind: "note"; file: VaultFile }
  | { kind: "unresolved"; linkpath: string }
  | { kind: "create"; name: string };

interface Candidate {
  item: PickItem<SwitcherTarget>;
  /** Texts matched against the query, best first; later ones score lower. */
  texts: string[];
  mtime: number;
  /** Aliases are found by search but not listed for an empty query. */
  isAlias?: boolean;
  /** Listed for an empty query only when recently opened. */
  isAttachment?: boolean;
  /** An excluded file ranks 10 points lower, as in Obsidian. */
  penalty: number;
}

/** A match on a note's path is a point lower than one on its name. */
const PATH_PENALTY = 1;

/**
 * Files Obsidian's switcher lists besides notes, with its default "Show
 * attachments": images, audio, video, PDFs, canvases and bases.
 */
const ATTACHMENTS = new Set([
  ...["bmp", "png", "jpg", "jpeg", "gif", "svg", "webp", "avif"],
  ...["mp3", "wav", "m4a", "3gp", "flac", "ogg", "oga", "opus"],
  ...["mp4", "webm", "ogv", "mov", "mkv", "pdf", "canvas", "base"],
]);

export interface SwitcherOptions {
  limit?: number;
  /** Recently opened file URIs (or vault paths), newest first. */
  recent?: readonly string[];
  /** URI of the note or PDF in front; an empty query does not list it first. */
  active?: string | undefined;
  /** Also list files of types Obsidian cannot open (`vault.showUnsupportedFiles`). */
  showUnsupportedFiles?: boolean;
}

/**
 * Quick switcher items for a query, as Obsidian's switcher: notes and
 * attachments by name, then by path, notes' aliases, and links whose note
 * does not exist yet, best match first (excluded files 10 points lower). An
 * empty query lists recently **opened** notes and attachments (`recent`),
 * then, by mtime, notes never opened in this workspace; the file in front goes
 * second, so Enter goes back. A query that names no note
 * offers to create it. With `showUnsupportedFiles` every file of the vault is
 * found, not only the types Obsidian can open.
 */
export function switcherItems(
  index: VaultIndex,
  query: string,
  {
    limit = 50,
    recent = [],
    active,
    showUnsupportedFiles,
  }: SwitcherOptions = {},
): PickItem<SwitcherTarget>[] {
  const trimmed = query.trim();
  const candidates = candidatesOf(
    index,
    showUnsupportedFiles === true,
    isMarkdownPath(trimmed),
  );
  if (!trimmed) {
    return recentCandidates(candidates, recent, active)
      .slice(0, limit)
      .map((candidate) => candidate.item);
  }
  const ranked = candidates
    .map((candidate) => ({
      candidate,
      score: bestScore(trimmed, candidate.texts, candidate.penalty),
    }))
    .filter(
      (entry): entry is { candidate: Candidate; score: number } =>
        entry.score !== undefined,
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ candidate }) => candidate.item);
  return hasNoteNamed(index, trimmed)
    ? ranked
    : [...ranked, createItem(trimmed)];
}

/** What an empty query lists, in order. */
function recentCandidates(
  candidates: readonly Candidate[],
  recent: readonly string[],
  active: string | undefined,
): Candidate[] {
  const order = recentRank(recent);
  const listed = candidates
    .filter(
      (candidate) =>
        candidate.item.value.kind === "note" &&
        !candidate.isAlias &&
        candidate.penalty === 0 &&
        (!candidate.isAttachment ||
          noteRecentRank(candidate, order) !== Number.POSITIVE_INFINITY),
    )
    .sort((a, b) => {
      const ar = noteRecentRank(a, order);
      const br = noteRecentRank(b, order);
      if (ar !== br) {
        return ar - br;
      }
      return b.mtime - a.mtime;
    });
  const [first, second, ...rest] = listed;
  const target = first?.item.value;
  if (second && target?.kind === "note" && target.file.uri === active) {
    return [second, first!, ...rest];
  }
  return listed;
}

/**
 * Asked on every keystroke of the picker, and the vault seldom changes while
 * it is open: the candidates are kept while the files, aliases and links
 * they were made from stand still.
 */
function candidatesOf(
  index: VaultIndex,
  showUnsupportedFiles: boolean,
  searchByExtension: boolean,
): readonly Candidate[] {
  const stamp = versionStamp(index, "files", "aliases", "links");
  const kept = stamp === undefined ? undefined : keptCandidates.get(index);
  if (
    kept &&
    kept.stamp === stamp &&
    kept.showUnsupportedFiles === showUnsupportedFiles &&
    kept.searchByExtension === searchByExtension
  ) {
    return kept.candidates;
  }
  const candidates = [
    ...noteCandidates(index, showUnsupportedFiles, searchByExtension),
    ...unresolvedCandidates(index),
  ];
  if (stamp !== undefined) {
    keptCandidates.set(index, {
      stamp,
      showUnsupportedFiles,
      searchByExtension,
      candidates,
    });
  }
  return candidates;
}

const keptCandidates = new WeakMap<
  VaultIndex,
  {
    stamp: string;
    showUnsupportedFiles: boolean;
    searchByExtension: boolean;
    candidates: readonly Candidate[];
  }
>();

function noteCandidates(
  index: VaultIndex,
  showUnsupportedFiles: boolean,
  searchByExtension: boolean,
): Candidate[] {
  return index
    .files()
    .filter(
      (file) =>
        showUnsupportedFiles ||
        isMarkdownPath(file.path) ||
        ATTACHMENTS.has(file.extension.toLowerCase()),
    )
    .flatMap((file) => {
      const isNote = isMarkdownPath(file.path);
      const hideExtension = file.extension.toLowerCase() === "md";
      const label = hideExtension ? file.basename : nameOf(file.path);
      const penalty = file.excluded ? 10 : 0;
      const note: Candidate = {
        item: {
          label,
          description: folderOf(file.path),
          value: { kind: "note", file },
        },
        texts: [
          label,
          hideExtension && !searchByExtension
            ? withoutNoteExtension(file.path)
            : file.path,
        ],
        mtime: file.mtime,
        penalty,
        ...(!isNote && { isAttachment: true }),
      };
      if (!isNote) {
        return [note];
      }
      const aliases = (index.metadata(file.path)?.aliases ?? []).map(
        (alias) => ({
          item: {
            label: alias,
            description: `→ ${file.basename}`,
            value: { kind: "note", file } as SwitcherTarget,
          },
          texts: [alias],
          mtime: file.mtime,
          isAlias: true,
          penalty,
        }),
      );
      return [note, ...aliases];
    });
}

function unresolvedCandidates(index: VaultIndex): Candidate[] {
  const seen = new Map<string, string>();
  for (const file of index.files()) {
    for (const linkpath of index.unresolvedLinks(file.path).keys()) {
      seen.set(linkpath.toLowerCase(), linkpath);
    }
  }
  return [...seen.values()].map((linkpath) => ({
    item: {
      label: linkpath,
      description: t("Not created yet"),
      value: { kind: "unresolved", linkpath },
    },
    texts: [linkpath],
    mtime: 0,
    penalty: 0,
  }));
}

/** Lower is more recent; missing keys sort after every opened note. */
function recentRank(recent: readonly string[]): Map<string, number> {
  const order = new Map<string, number>();
  for (const [index, id] of recent.entries()) {
    if (!order.has(id)) {
      order.set(id, index);
    }
  }
  return order;
}

function noteRecentRank(
  candidate: Candidate,
  order: Map<string, number>,
): number {
  if (candidate.item.value.kind !== "note") {
    return Number.POSITIVE_INFINITY;
  }
  const file = candidate.item.value.file;
  return (
    order.get(file.uri) ?? order.get(file.path) ?? Number.POSITIVE_INFINITY
  );
}

/** The first of `texts` the query matches, each later one a point lower. */
function bestScore(
  query: string,
  texts: readonly string[],
  penalty: number,
): number | undefined {
  for (const [position, text] of texts.entries()) {
    const match = fuzzyMatch(query, text);
    if (match) {
      return match.score - position * PATH_PENALTY - penalty;
    }
  }
  return undefined;
}

function hasNoteNamed(index: VaultIndex, name: string): boolean {
  const wanted = name.toLowerCase();
  const qualified = name.includes("/");
  const explicitExtension = isMarkdownPath(name);
  return index.files().some((file) => {
    if (!isMarkdownPath(file.path)) {
      return false;
    }
    const candidate = qualified ? file.path : nameOf(file.path);
    const spelling = explicitExtension
      ? candidate
      : withoutNoteExtension(candidate);
    return spelling.toLowerCase() === wanted;
  });
}

function createItem(name: string): PickItem<SwitcherTarget> {
  return {
    label: t("$(new-file) Create “{0}”", name),
    description: t("New note"),
    value: { kind: "create", name },
  };
}
