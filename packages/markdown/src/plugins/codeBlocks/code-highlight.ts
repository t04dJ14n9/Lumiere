import { TreeFragment, type ChangedRange, type Tree } from "@lezer/common";
import { highlightTree } from "@lezer/highlight";
import Prism, { languageAliases, languageLoaders } from "prism-languages";
import { createLanguageLoader } from "./language-loader";
import {
  LEZER_ALIASES,
  lezerLoaders,
  lezerTagHighlighter,
  loadedLezer,
  normalizeLanguageName,
  resolveLezerId,
  type LezerLanguageSpec,
} from "./lezer-languages";
import { collectAstOverrides } from "./lezer-overrides";

export interface CodeTokenRange {
  from: number;
  to: number;
  classes: string;
}

const ensureLezerLanguage = createLanguageLoader(lezerLoaders, LEZER_ALIASES);
const ensurePrismLanguage = createLanguageLoader(
  languageLoaders,
  languageAliases,
);

/** Rendered Markdown code can itself contain fences in arbitrary languages. */
export async function loadLanguage(
  language: string,
  source = "",
): Promise<void> {
  const lezerId = resolveLezerId(language);
  if (lezerId) {
    await ensureLezerLanguage(lezerId);
    if (lezerId === "markdown" && source) {
      await loadEmbeddedMarkdownLanguages(source);
    }
    return;
  }
  await ensurePrismLanguage(normalizeLanguageName(language));
}

async function loadEmbeddedMarkdownLanguages(source: string): Promise<void> {
  const embedded = extractMarkdownFenceLanguages(source);
  await Promise.all(
    embedded.map((lang) => {
      const embeddedLezer = resolveLezerId(lang);
      return embeddedLezer
        ? ensureLezerLanguage(embeddedLezer)
        : ensurePrismLanguage(normalizeLanguageName(lang));
    }),
  );
}

function extractMarkdownFenceLanguages(source: string): string[] {
  const found = new Set<string>();
  const regex = /^[ \t]*(?:```+|~~~+)[ \t]*([^\s`~]+)/gm;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    const label = match[1]?.trim();
    if (label) {
      found.add(label);
    }
  }
  return [...found];
}

export function highlight(element: HTMLElement): void {
  const language = /language-([\w-]+)/.exec(element.className)?.[1];
  if (!language) {
    return;
  }
  const source = element.textContent ?? "";
  const lezerId = resolveLezerId(language);
  if (lezerId) {
    const spec = loadedLezer.get(lezerId);
    if (spec) {
      element.innerHTML = renderRangesToHtml(
        source,
        tokenRanges(source, language),
      );
    }
    return;
  }
  const normalized = normalizeLanguageName(language);
  const grammar = Prism.languages[language] ?? Prism.languages[normalized];
  if (grammar) {
    element.innerHTML = Prism.highlight(source, grammar, normalized);
  }
}

/** A block's code, parsed once and coloured a part at a time. */
export interface HighlightedCode {
  /**
   * The tokens in `from..to`, as UTF-16 offsets into the code. A token that
   * runs over an end of the range may be cut there.
   */
  tokens(from: number, to: number): CodeTokenRange[];
  /** Whether an edited block can be parsed again only around the edit. */
  readonly incremental: boolean;
}

/**
 * `previous` is the same block before an edit: a Lezer language then parses
 * again only around what changed.
 */
export function highlightSource(
  source: string,
  language: string,
  previous?: HighlightedCode,
): HighlightedCode {
  const lezerId = resolveLezerId(language);
  if (lezerId) {
    const spec = loadedLezer.get(lezerId);
    if (spec) {
      return new ParsedCode(
        source,
        spec,
        previous instanceof ParsedCode ? previous : undefined,
      );
    }
    return prismHighlight([]);
  }
  const normalized = normalizeLanguageName(language);
  const grammar = Prism.languages[language] ?? Prism.languages[normalized];
  return prismHighlight(grammar ? prismTokenRanges(source, grammar) : []);
}

export function tokenRanges(
  source: string,
  language: string,
): CodeTokenRange[] {
  return source
    ? highlightSource(source, language).tokens(0, source.length)
    : [];
}

/** Prism reads the whole code at once, so its tokens are only picked from. */
function prismHighlight(all: CodeTokenRange[]): HighlightedCode {
  return {
    incremental: false,
    tokens: (from, to) =>
      all.filter((token) => token.to > from && token.from < to),
  };
}

class ParsedCode implements HighlightedCode {
  readonly incremental = true;
  private readonly tree: Tree;
  /** A Markdown fence parsed before a language arrived has it uncoloured. */
  private readonly parsers = loadedLezer.size;
  /** The part last asked for: moving the caret asks for it again. */
  private last?: { from: number; to: number; tokens: CodeTokenRange[] };

  constructor(
    private readonly source: string,
    private readonly spec: LezerLanguageSpec,
    previous?: ParsedCode,
  ) {
    const fragments =
      previous?.spec === spec && previous.parsers === this.parsers
        ? TreeFragment.applyChanges(TreeFragment.addTree(previous.tree), [
            changedRange(previous.source, source),
          ])
        : undefined;
    this.tree = spec.parser.parse(source, fragments);
  }

  tokens(from: number, to: number): CodeTokenRange[] {
    if (this.last?.from !== from || this.last.to !== to) {
      const part = { from, to };
      const tokens = lezerTokenRanges(
        this.source,
        this.spec.id,
        this.tree,
        part,
      );
      this.last = { ...part, tokens };
    }
    return this.last.tokens;
  }
}

/** Long equal stretches are compared natively, this many characters at once. */
const COMPARED = 1024;

/** The one range that turns `before` into `after`. */
function changedRange(before: string, after: string): ChangedRange {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (
    start + COMPARED <= shorter &&
    before.slice(start, start + COMPARED) ===
      after.slice(start, start + COMPARED)
  ) {
    start += COMPARED;
  }
  while (start < shorter && before[start] === after[start]) {
    start++;
  }
  let end = 0;
  while (
    end + COMPARED <= shorter - start &&
    before.slice(-end - COMPARED, before.length - end) ===
      after.slice(-end - COMPARED, after.length - end)
  ) {
    end += COMPARED;
  }
  while (
    end < shorter - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  return {
    fromA: start,
    toA: before.length - end,
    fromB: start,
    toB: after.length - end,
  };
}

function lezerTokenRanges(
  source: string,
  languageId: string,
  tree: Tree,
  { from, to }: { from: number; to: number },
): CodeTokenRange[] {
  const baseRanges: CodeTokenRange[] = [];
  highlightTree(
    tree,
    lezerTagHighlighter,
    (start, end, classes) => {
      if (end > start) {
        baseRanges.push({
          from: start,
          to: end,
          classes: normalizeTokenClasses(classes),
        });
      }
    },
    from,
    to,
  );
  const { overrides, removeSpans } = collectAstOverrides(
    source,
    languageId,
    tree,
    { from, to, prismTokenize: prismTokenRanges },
  );
  if (overrides.length === 0 && removeSpans.length === 0) {
    return baseRanges;
  }
  const merged = new Map<string, CodeTokenRange>();
  for (const range of baseRanges) {
    const insideRemoved = removeSpans.some(
      (span) => range.from >= span.from && range.to <= span.to,
    );
    if (!insideRemoved) {
      merged.set(`${range.from}:${range.to}`, range);
    }
  }
  // Cut like the base ranges, so that an override still replaces the base
  // range of the same node.
  for (const override of overrides) {
    const start = Math.max(from, override.from);
    const end = Math.min(to, override.to);
    if (start < end) {
      merged.set(`${start}:${end}`, {
        from: start,
        to: end,
        classes: override.classes,
      });
    }
  }
  return [...merged.values()].sort((a, b) => a.from - b.from || a.to - b.to);
}

function normalizeTokenClasses(classes: string): string {
  const unique = new Set<string>(["token"]);
  for (const part of classes.split(/\s+/)) {
    if (part && part !== "token") {
      unique.add(part);
    }
  }
  return [...unique].join(" ");
}

function prismTokenRanges(
  source: string,
  grammar: Prism.Grammar,
): CodeTokenRange[] {
  const result: CodeTokenRange[] = [];
  let offset = 0;
  const visit = (tokens: Prism.TokenStream): void => {
    if (typeof tokens === "string") {
      offset += tokens.length;
    } else if (Array.isArray(tokens)) {
      tokens.forEach(visit);
    } else {
      const from = offset;
      visit(tokens.content);
      if (offset > from) {
        const aliases = tokenAliases(tokens.alias);
        result.push({
          from,
          to: offset,
          classes: ["token", tokens.type, ...aliases].join(" "),
        });
      }
    }
  };
  visit(Prism.tokenize(source, grammar));
  return result;
}

function tokenAliases(alias: string | string[] | undefined): string[] {
  if (Array.isArray(alias)) {
    return alias;
  }
  return alias ? [alias] : [];
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function renderRangesToHtml(
  source: string,
  ranges: readonly CodeTokenRange[],
): string {
  if (ranges.length === 0) {
    return escapeHtml(source);
  }
  let html = "";
  let pos = 0;
  for (const range of ranges) {
    if (range.from < pos) {
      continue;
    }
    if (range.from > pos) {
      html += escapeHtml(source.slice(pos, range.from));
    }
    html += `<span class="${range.classes}">${escapeHtml(
      source.slice(range.from, range.to),
    )}</span>`;
    pos = range.to;
  }
  if (pos < source.length) {
    html += escapeHtml(source.slice(pos));
  }
  return html;
}
