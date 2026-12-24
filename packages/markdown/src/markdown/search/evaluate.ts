import { withoutCarriageReturns } from "../metadata/source-offsets";
import { tagsPropertyKey } from "../tags/grammar";
import {
  canvasCards,
  noteProperties,
  noteTagPlaces,
  type NoteTag,
} from "./note-content";
import { queryRequirements } from "./plan";
import {
  parseSearch,
  listsFiles,
  matchesEveryFile,
  type SearchQuery,
} from "./query";
import {
  SearchComparison,
  type Range,
  type SearchContext,
  type Span,
} from "./compare";
import { shownValue } from "./property-values";
import { findProperties, type PropertyTerm } from "./property-terms";
import { regions, type Region, type Regions } from "./structure";
import { allOf, anyOf, type Found, type Hit } from "./places";

export type { Hit };

export interface SearchDocument {
  path: string;
  text: string;
  kind?: "markdown" | "canvas" | "base" | "file";
  metadata?: { tags: string[]; properties: Record<string, unknown> };
}

type TextTerm = Extract<SearchQuery, { kind: "text" | "regex" }>;
type ScopeTerm = Extract<SearchQuery, { kind: "scope" }>;

/** What a matching document matched. */
export interface SearchMatch {
  /** Whether it matched at all: an empty list is a match with no places. */
  hits: Hit[];
  /** The content `text` hits point into, with `\n` line breaks. */
  text: string;
  /** An offset in `text` as an offset in the file. */
  toSource(offset: number): number;
  /** Where the file's name starts in its path, which `name` hits are within. */
  nameStart: number;
  /** A tag row needs the note's text, which was not given. */
  needsText: boolean;
}

/** What every document of one search shares. */
interface CompiledQuery {
  query: SearchQuery;
  comparison: SearchComparison;
  readsText: boolean;
}

/** A stretch a plain term looks in. */
interface Place {
  at: "text" | "name" | "path";
  text(): Span;
}

/**
 * A query ready for documents: the places of a match, or undefined. A document
 * is asked first whether it matches, so one that does not costs no more than
 * the question. User-supplied regex evaluation must run in a cancellable
 * worker, not the host UI thread.
 */
export function findMatches(
  source: string | SearchQuery,
): (document: SearchDocument) => SearchMatch | undefined {
  const query = typeof source === "string" ? parseSearch(source) : source;
  const comparison = new SearchComparison();
  const includesFiles = listsFiles(query);
  const readsText = queryRequirements(query).text;
  return (document: SearchDocument) => {
    const search = new DocumentSearch(document, {
      query,
      comparison,
      readsText,
    });
    const isLeftOut = search.kind === "file" && !includesFiles;
    if (isLeftOut || !search.run(false)) {
      return undefined;
    }
    // The same search again, over what it has already read and parsed.
    return search.match(search.run(true)!);
  };
}

/** A context without a tag, property or name mode. */
function plain(context: SearchContext, text: () => Span): SearchContext {
  return {
    text,
    sensitive: context.sensitive,
    allowed: context.allowed,
    collect: context.collect,
  };
}

/** `span`'s own stretch `region`, as a span of the content. */
function within(span: Span, region: Region): Span {
  let text = span.text.slice(region.from, region.to);
  // Blanked, not cut, so that a match keeps its place; with line breaks,
  // which no word of a query holds.
  for (const gap of region.gaps ?? []) {
    const from = gap.from - region.from;
    const to = gap.to - region.from;
    text = text.slice(0, from) + "\n".repeat(to - from) + text.slice(to);
  }
  return { from: span.from + region.from, text };
}

/** Scope evaluation owns only one document's lazy content and metadata caches. */
class DocumentSearch {
  readonly kind: NonNullable<SearchDocument["kind"]>;
  private readonly fileName: string;
  private prepared?: {
    text: string;
    toSource: (offset: number) => number;
    cards: Span[];
  };
  private tags: NoteTag[] | undefined;
  private metadata: Record<string, unknown> | undefined;
  private needsText = false;
  private readonly structure = new Map<string, Regions>();
  /** Whether no card of a canvas holds an excluded term. */
  private readonly absentFromCards = new Map<SearchQuery, boolean>();

  constructor(
    private readonly document: SearchDocument,
    private readonly compiled: CompiledQuery,
  ) {
    this.kind = document.kind ?? documentKind(document.path);
    this.fileName = document.path.split("/").at(-1)!;
    this.metadata = document.metadata?.properties;
    this.tags = document.metadata?.tags.map((name) => ({ name }));
  }

  match(hits: Hit[]): SearchMatch {
    return {
      hits,
      text: this.prepared?.text ?? "",
      toSource: this.prepared?.toSource ?? ((offset) => offset),
      nameStart: this.document.path.length - this.fileName.length,
      needsText: this.needsText,
    };
  }

  run(collect: boolean): Found {
    const { query, readsText } = this.compiled;
    const context: SearchContext = {
      text: () => ({ from: 0, text: this.content().text }),
      sensitive: false,
      allowed: this.kind !== "file",
      collect,
      fileName: this.fileName,
    };
    if (this.kind !== "canvas" || !readsText) {
      return this.evaluate(query, context);
    }
    // A canvas is searched one card at a time.
    return anyOf(this.content().cards, collect, (card) =>
      this.evaluate(query, { ...context, text: () => card, isCard: true }),
    );
  }

  private content() {
    if (this.prepared) {
      return this.prepared;
    }
    if (this.kind !== "canvas") {
      this.prepared = {
        ...withoutCarriageReturns(this.document.text),
        cards: [],
      };
      return this.prepared;
    }
    const cards: Span[] = [];
    let text = "";
    for (const card of canvasCards(this.document.text)) {
      cards.push({ from: text.length, text: card });
      text += `${card}\n`;
    }
    this.prepared = {
      text,
      toSource: (offset) => offset,
      cards: cards.length ? cards : [{ from: 0, text: "" }],
    };
    return this.prepared;
  }

  private evaluate(term: SearchQuery, context: SearchContext): Found {
    switch (term.kind) {
      case "and":
        return allOf(term.terms, (child) => this.evaluate(child, context));
      case "or":
        return anyOf(term.terms, context.collect, (child) =>
          this.evaluate(child, context),
        );
      case "not":
        return this.excludes(term.term, context) ? [] : undefined;
      case "text":
      case "regex":
        return context.allowed || matchesEveryFile(term)
          ? this.evaluateText(term, context)
          : undefined;
      case "property":
        return this.evaluateProperty(term, context);
      case "scope":
        return this.evaluateScope(term, context);
    }
  }

  private excludes(term: SearchQuery, context: SearchContext): boolean {
    const asking = { ...context, collect: false };
    if (!context.isCard) {
      return !this.evaluate(term, asking);
    }
    // No card of the canvas may hold an excluded term. That is one answer for
    // all of them: asked anew by each card, a large canvas takes quadratic time.
    let isAbsent = this.absentFromCards.get(term);
    if (isAbsent === undefined) {
      isAbsent = !this.content().cards.some((card) =>
        this.evaluate(term, { ...asking, text: () => card }),
      );
      this.absentFromCards.set(term, isAbsent);
    }
    return isAbsent;
  }

  /** A term outside a tag or property matches the text, or the file's name. */
  private evaluateText(term: TextTerm, context: SearchContext): Found {
    if (context.values) {
      return anyOf(context.values, context.collect, (value, index) => {
        const ranges = this.compiled.comparison.find(term, value, context);
        if (!ranges) {
          return undefined;
        }
        const marks: Range[] = ranges.length ? ranges : [[0, 0]];
        return marks.map(([from, to]): Hit => ({
          at: "value",
          index,
          from,
          to,
        }));
      });
    }
    const places: Place[] = [{ at: context.target ?? "text", ...context }];
    const { fileName } = context;
    if (fileName !== undefined) {
      places.push({ at: "name", text: () => ({ from: 0, text: fileName }) });
    }
    return anyOf(places, context.collect, ({ at, text }) => {
      const span = text();
      const where: SearchContext =
        at === "text" ? context : { ...context, target: at };
      return this.compiled.comparison
        .find(term, span.text, where)
        ?.map(([from, to]): Hit => {
          return { at, from: span.from + from, to: span.from + to };
        });
    });
  }

  private evaluateProperty(term: PropertyTerm, context: SearchContext): Found {
    if (this.kind !== "markdown") {
      return undefined;
    }
    this.metadata ??= noteProperties(this.content().text);
    return findProperties(term, this.metadata, context, (child, where) =>
      this.evaluate(child, where),
    );
  }

  private evaluateScope(term: ScopeTerm, context: SearchContext): Found {
    switch (term.scope) {
      case "match-case":
      case "ignore-case":
        return this.evaluate(term.term, {
          ...context,
          sensitive: term.scope === "match-case",
        });
      case "file":
      case "path": {
        const text = term.scope === "file" ? this.fileName : this.document.path;
        return this.evaluate(term.term, {
          ...plain(context, () => ({ from: 0, text })),
          allowed: true,
          target: term.scope === "file" ? "name" : "path",
        });
      }
      case "content":
        // An exclusion inside it still looks at every card of a canvas.
        return this.evaluate(term.term, {
          ...plain(context, context.text),
          ...(context.isCard && { isCard: true }),
        });
      case "tag":
        return this.evaluateTags(term, context);
      case "line":
        return context.allowed || matchesEveryFile(term)
          ? this.evaluateLines(term, context)
          : undefined;
      default:
        return context.allowed ? this.evaluateRegion(term, context) : undefined;
    }
  }

  private evaluateLines(term: ScopeTerm, context: SearchContext): Found {
    const span = context.text();
    let from = span.from;
    const lines = span.text.split("\n").map((text) => {
      const line = { from, text };
      from += text.length + 1;
      return line;
    });
    return anyOf(lines, context.collect, (line) =>
      this.evaluate(
        term.term,
        plain(context, () => line),
      ),
    );
  }

  private evaluateTags(term: ScopeTerm, context: SearchContext): Found {
    if (this.kind !== "markdown") {
      return undefined;
    }
    this.tags ??= noteTagPlaces(this.content().text);
    const tags = this.tags;
    const found = this.evaluate(term.term, {
      ...context,
      allowed: true,
      sensitive: false,
      mode: "tag",
      values: tags.map((tag) => tag.name),
    });
    if (!found || !context.collect) {
      return found;
    }
    return found.flatMap((hit) =>
      hit.at === "value" ? [this.tagHit(tags[hit.index]!, term)] : [],
    );
  }

  /** A tag in the text marks itself; one in `tags` shows that property. */
  private tagHit({ place }: NoteTag, term: SearchQuery): Hit {
    if (place && !place.inHeader) {
      return { at: "text", from: place.from, to: place.to };
    }
    this.needsText ||= !place;
    this.metadata ??= noteProperties(this.content().text);
    const keys = Object.keys(this.metadata);
    const name = tagsPropertyKey(keys) ?? "tags";
    return {
      at: "property",
      name,
      order: keys.indexOf(name),
      term,
      text: shownValue(this.metadata[name]).text,
      marks: [],
    };
  }

  private evaluateRegion(term: ScopeTerm, context: SearchContext): Found {
    if (this.kind !== "markdown") {
      return undefined;
    }
    const outer = term.scope === "section" ? context.subsections : undefined;
    const span = outer?.of ?? context.text();
    const scopes = this.regionsOf(span.text);
    if (term.scope === "section" && !scopes.hasHeadings) {
      return this.evaluate(term.term, {
        ...plain(context, () => span),
        fileName: this.fileName,
      });
    }
    if (!(term.scope in scopes)) {
      throw new Error(`Unsupported search operator ${term.scope}.`);
    }
    const key = term.scope as Exclude<keyof Regions, "hasHeadings">;
    return anyOf(outer?.regions ?? scopes[key], context.collect, (region) => {
      const stretch = within(span, region);
      const found = this.evaluate(term.term, {
        ...plain(context, () => stretch),
        ...(region.subsections && {
          subsections: { of: span, regions: region.subsections },
        }),
      });
      // A task that no word marks, as with `task-todo:""`, is still a row.
      const isUnmarkedTask =
        key.startsWith("task") &&
        context.collect &&
        found?.every((hit) => hit.at !== "text");
      return isUnmarkedTask
        ? [...found!, { at: "text", from: stretch.from, to: stretch.from }]
        : found;
    });
  }

  private regionsOf(text: string): Regions {
    let found = this.structure.get(text);
    if (!found) {
      found = regions(text);
      this.structure.set(text, found);
    }
    return found;
  }
}

export function documentKind(
  path: string,
): NonNullable<SearchDocument["kind"]> {
  if (/\.(md|markdown)$/i.test(path)) {
    return "markdown";
  }
  if (/\.base$/i.test(path)) {
    return "base";
  }
  return /\.canvas$/i.test(path) ? "canvas" : "file";
}
