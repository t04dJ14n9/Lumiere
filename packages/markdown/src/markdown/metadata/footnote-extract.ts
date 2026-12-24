import { lowerBound } from "../../shared/positions";
import type { Tree } from "@lezer/common";
import { markdownParser as language, parseMarkdown } from "../dialect/parser";
import type { ChangeDesc, Text } from "@codemirror/state";
import { definitionOnLine, footnoteDefinitions } from "./footnote-definitions";
import {
  collectFootnoteCandidates,
  type FootnoteCandidate,
} from "./footnote-candidates";

export interface Footnote {
  label: string;
  from: number;
  marker: number;
  to: number;
  text: string;
  number?: number;
  references: number[];
  segments?: { from: number; to: number; offset: number }[];
  /** Written inside a quote or callout. */
  quoted?: true;
}
export interface Footnotes {
  definitions: Footnote[];
  references: Map<number, Footnote>;
}

const unresolved = new WeakMap<Footnotes, FootnoteCandidate[]>();
const definitionKeys = new WeakMap<Footnotes, string>();

export function definitionKey(registry: Footnotes): string {
  let key = definitionKeys.get(registry);
  if (key === undefined) {
    key = registry.definitions.length
      ? JSON.stringify(
          registry.definitions.map((note) => [
            note.label,
            note.number,
            note.text,
          ]),
        )
      : "";
    definitionKeys.set(registry, key);
  }
  return key;
}

const registries = new WeakMap<Text, Footnotes>();
const partialRegistries = new WeakMap<
  Text,
  { length: number; registry: Footnotes }
>();

/**
 * `extractFootnotes`, once per document (shared by metadata and Live
 * Preview). Given a tree that covers only the start of a large note (Live
 * Preview's, while the rest parses in the background), it uses that tree
 * instead of parsing the whole note at once: references there are numbered
 * exactly (a number depends only on the references before it), and
 * definitions are found line by line as always (the tree only rules out
 * those in code). Such a registry is not kept as the document's.
 */
export function footnoteRegistry(doc: Text, existingTree?: Tree): Footnotes {
  const complete = registries.get(doc);
  if (complete) {
    return complete;
  }
  if (existingTree && existingTree.length < doc.length) {
    const partial = partialRegistries.get(doc);
    if (partial && partial.length >= existingTree.length) {
      return partial.registry;
    }
    const registry = extractFootnotes(doc, existingTree);
    partialRegistries.set(doc, { length: existingTree.length, registry });
    return registry;
  }
  const registry = extractFootnotes(doc, existingTree);
  registries.set(doc, registry);
  return registry;
}

/**
 * Hand `from`'s footnotes on to `to`, the next version of the document,
 * through an edit that changed none of them: the same footnotes, numbered
 * the same, at positions moved by `map`. Nothing happens if `from` has none
 * yet or `to` already has some.
 */
export function carryFootnotes(
  from: Text,
  to: Text,
  map: (position: number) => number,
): void {
  const complete = registries.get(from);
  if (complete && !registries.has(to)) {
    registries.set(to, mapFootnotes(complete, map));
    return;
  }
  const partial = partialRegistries.get(from);
  if (partial && !registries.has(to) && !partialRegistries.has(to)) {
    partialRegistries.set(to, {
      length: map(partial.length),
      registry: mapFootnotes(partial.registry, map),
    });
  }
}

/** The footnotes known for `doc`, complete or not, without extracting any. */
export function knownFootnotes(doc: Text): Footnotes | undefined {
  return registries.get(doc) ?? partialRegistries.get(doc)?.registry;
}

/** `registry` with every position moved by `map`, each footnote once. */
export function mapFootnotes(
  registry: Footnotes,
  map: (position: number) => number,
): Footnotes {
  const moved = new Map<Footnote, Footnote>();
  const move = (note: Footnote): Footnote => {
    let next = moved.get(note);
    if (!next) {
      next = {
        ...note,
        from: map(note.from),
        marker: map(note.marker),
        to: map(note.to),
        references: note.references.map(map),
        ...(note.segments && {
          segments: note.segments.map((segment) => ({
            ...segment,
            from: map(segment.from),
            to: map(segment.to),
          })),
        }),
      };
      moved.set(note, next);
    }
    return next;
  };
  const next = {
    definitions: registry.definitions.map(move),
    references: new Map(
      [...registry.references].map(([at, note]) => [map(at), move(note)]),
    ),
  };
  const missing = unresolved.get(registry);
  if (missing) {
    unresolved.set(
      next,
      missing.map((c) => ({ ...c, from: map(c.from), to: map(c.to) })),
    );
  }
  const key = definitionKeys.get(registry);
  if (key !== undefined) {
    definitionKeys.set(next, key);
  }
  return next;
}

export function extractFootnotes(doc: Text, existingTree?: Tree): Footnotes {
  const source = doc.toString();
  if (!source.includes("[^") && !source.includes("^[")) {
    const empty: Footnotes = { definitions: [], references: new Map() };

    return empty;
  }
  const tree = existingTree ?? parseMarkdown(doc);
  const definitions = footnoteDefinitions(doc, tree);
  return numberedRegistry(definitions, candidatesIn(source, tree, definitions));
}

function candidatesIn(
  source: string,
  tree: Tree,
  definitions: Footnote[],
  range?: { from: number; to: number },
) {
  const candidates = collectFootnoteCandidates({
    ...(range && { range }),
    text: source,
    syntax: tree,
    definitions,
    position: (at) => at,
  });
  for (const note of definitions) {
    if (!note.text.includes("[^") && !note.text.includes("^[")) {
      continue;
    }
    candidates.push(
      ...collectFootnoteCandidates({
        text: note.text,
        syntax: language.parse(note.text),
        definitions,
        inDefinition: true,
        position: (at) => definitionPosition(note.segments, at),
      }),
    );
  }
  return candidates;
}

/**
 * The definition each label stands for: the note's own before a quoted one
 * (a clipped excerpt brings its labels along), otherwise the last.
 */
export function definitionsByLabel(
  definitions: readonly Footnote[],
): Map<string, Footnote> {
  const quotedFirst = [...definitions].sort(
    (a, b) => Number(b.quoted ?? false) - Number(a.quoted ?? false),
  );
  return new Map(quotedFirst.map((note) => [note.label, note]));
}

function numberedRegistry(
  definitions: Footnote[],
  candidates: FootnoteCandidate[],
): Footnotes {
  const labels = definitionsByLabel(definitions);
  const references = new Map<number, Footnote>();
  const missing: FootnoteCandidate[] = [];
  let count = 0;
  for (const candidate of candidates.sort((a, b) => a.from - b.from)) {
    if (candidate.text !== undefined) {
      const note: Footnote = {
        label: "",
        from: candidate.from,
        marker: candidate.from,
        to: candidate.to,
        text: candidate.text,
        number: ++count,
        references: [candidate.from],
      };
      references.set(candidate.from, note);
      continue;
    }
    const note = labels.get(candidate.label!);
    if (!note) {
      missing.push(candidate);
      continue;
    }
    note.number ??= ++count;
    note.references.push(candidate.from);
    references.set(candidate.from, note);
  }
  const result = { definitions, references };
  if (missing.length) {
    unresolved.set(result, missing);
  }
  return result;
}

export function definitionPosition(
  segments: Footnote["segments"],
  at: number,
): number | undefined {
  const segment = segments?.find(
    (segment) =>
      at >= segment.offset && at <= segment.offset + segment.to - segment.from,
  );
  return segment ? segment.from + at - segment.offset : undefined;
}

/** Re-extract whole changed blocks, then resolve and number references in
 * document order. Even previously unresolved labels may now have a definition.
 * A definition can continue across Markdown block boundaries. When its old
 * or new extent straddles the slice, the full extractor handles the edit.
 */
export function updateFootnoteBlocks(options: {
  before: Text;
  after: Text;
  tree: Tree;
  changes: ChangeDesc;
  region: { from: number; to: number };
}): void {
  const { before, after, tree, changes, region } = options;
  const previous = registries.get(before);
  if (!previous || registries.has(after)) {
    return;
  }
  const back = changes.invertedDesc;
  const start = back.mapPos(region.from, -1);
  const end = back.mapPos(region.to, 1);
  const above =
    previous.definitions[
      lowerBound(
        previous.definitions.map((note) => note.from),
        start,
      ) - 1
    ];
  if (
    above &&
    (above.to >= start ||
      definitionOnLine(after, after.lineAt(above.from).number)?.to !== above.to)
  ) {
    return;
  }
  const changed = footnoteDefinitions(after, tree, region);
  if (
    changed.some((note) => note.to > region.to) ||
    previous.definitions.some((note) => note.from <= end && note.to > end)
  ) {
    return;
  }
  const outside = (at: number) => at < start || at > end;
  const map = (at: number) => changes.mapPos(at);
  const definitions = unchangedDefinitions(previous, outside, map);
  const candidates = candidatesIn(
    after.sliceString(region.from, region.to),
    tree,
    changed,
    region,
  );
  registries.set(
    after,
    numberedRegistry(
      [...definitions, ...changed].sort((a, b) => a.from - b.from),
      candidates.concat(unchangedCandidates(previous, outside, map)),
    ),
  );
}

function unchangedDefinitions(
  previous: Footnotes,
  outside: (position: number) => boolean,
  map: (position: number) => number,
): Footnote[] {
  return previous.definitions
    .filter((note) => outside(note.from))
    .map((note) => {
      const rest = { ...note };
      delete rest.number;
      return {
        ...rest,
        from: map(note.from),
        marker: map(note.marker),
        to: map(note.to),
        references: [],
        ...(note.segments && {
          segments: note.segments.map((segment) => ({
            ...segment,
            from: map(segment.from),
            to: map(segment.to),
          })),
        }),
      };
    });
}

function unchangedCandidates(
  previous: Footnotes,
  outside: (position: number) => boolean,
  map: (position: number) => number,
): FootnoteCandidate[] {
  const candidates: FootnoteCandidate[] = [];
  for (const [at, note] of previous.references) {
    if (outside(at)) {
      candidates.push(
        note.label
          ? {
              from: map(at),
              to: map(at + note.label.length + 3),
              label: note.label,
            }
          : { from: map(at), to: map(note.to), text: note.text },
      );
    }
  }
  for (const missing of unresolved.get(previous) ?? []) {
    if (outside(missing.from)) {
      candidates.push({
        ...missing,
        from: map(missing.from),
        to: map(missing.to),
      });
    }
  }
  return candidates;
}
