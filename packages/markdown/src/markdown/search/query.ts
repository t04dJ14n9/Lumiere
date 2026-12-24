import { t } from "@workshop/l10n";
export type SearchQuery =
  | { kind: "text"; value: string; quoted?: boolean }
  | { kind: "regex"; value: string; flags: string }
  | { kind: "and" | "or"; terms: SearchQuery[] }
  | { kind: "not"; term: SearchQuery }
  | { kind: "scope"; scope: string; term: SearchQuery }
  | { kind: "property"; name: SearchQuery; value?: SearchQuery };

const searchScopes = new Set([
  "file",
  "path",
  "content",
  "tag",
  "match-case",
  "ignore-case",
  "line",
  "block",
  "section",
  "task",
  "task-todo",
  "task-done",
]);
/**
 * Whether files the app cannot search the text of can be results: the query
 * names `file:` or `path:`, only excludes, or is an empty phrase that every
 * file holds.
 */
export function listsFiles(term: SearchQuery): boolean {
  return searchesFiles(term) || onlyExcludes(term) || matchesEveryFile(term);
}

/**
 * `""`, by itself or in `line:` or `content:`, which matches every file there
 * is, images among them.
 */
export function matchesEveryFile(term: SearchQuery): boolean {
  switch (term.kind) {
    case "text":
      return term.quoted === true && term.value === "";
    case "scope":
      return (
        ["line", "content", "match-case", "ignore-case"].includes(term.scope) &&
        matchesEveryFile(term.term)
      );
    case "and":
      return term.terms.every(matchesEveryFile);
    case "or":
      return term.terms.some(matchesEveryFile);
    default:
      return false;
  }
}
function onlyExcludes(term: SearchQuery): boolean {
  switch (term.kind) {
    case "not":
      return true;
    case "and":
      return term.terms.every(onlyExcludes);
    case "or":
      return term.terms.some(onlyExcludes);
    default:
      return false;
  }
}
export function searchesFiles(term: SearchQuery): boolean {
  switch (term.kind) {
    case "scope":
      return (
        term.scope === "file" ||
        term.scope === "path" ||
        searchesFiles(term.term)
      );
    case "and":
    case "or":
      return term.terms.some(searchesFiles);
    case "not":
      return searchesFiles(term.term);
    default:
      return false;
  }
}

/** Parse query syntax separately from document evaluation and result rendering. */
export function parseSearch(source: string): SearchQuery {
  return new SearchParser(source).parse();
}

class SearchParser {
  private at = 0;
  constructor(private readonly source: string) {}

  parse(): SearchQuery {
    this.space();
    if (this.at === this.source.length) {
      return this.fail(t("Search query is empty"));
    }
    const result = this.expression("", true);
    this.space();
    if (this.at !== this.source.length) {
      return this.fail(t("Unexpected query character"));
    }
    return result;
  }
  private fail(message: string): never {
    throw new Error(t("{0} at character {1}.", message, this.at + 1));
  }
  private space(): void {
    while (
      /\s/.test(this.source[this.at] ?? "") &&
      this.at < this.source.length
    ) {
      this.at++;
    }
  }
  private or(): boolean {
    return (
      this.source.slice(this.at, this.at + 2) === "OR" &&
      (this.at + 2 === this.source.length ||
        /[\s()[\]]/.test(this.source[this.at + 2]!))
    );
  }
  private quoted(): string {
    this.at++;
    let text = "";
    while (this.at < this.source.length) {
      const char = this.source[this.at++]!;
      if (char === '"') {
        return text;
      }
      if (char === "\\" && this.at < this.source.length) {
        text += this.source[this.at++]!;
      } else {
        text += char;
      }
    }
    return this.fail(t("Unclosed quoted phrase"));
  }
  private regex(): SearchQuery {
    this.at++;
    let pattern = "";
    let bracket = false;
    while (this.at < this.source.length) {
      const char = this.source[this.at++]!;
      if (char === "\\" && this.at < this.source.length) {
        pattern += char + this.source[this.at++]!;
        continue;
      }
      if (char === "[") {
        bracket = true;
      }
      if (char === "]") {
        bracket = false;
      }
      if (char === "/" && !bracket) {
        const flags = /^[imsu]*/.exec(this.source.slice(this.at))![0];
        this.at += flags.length;
        try {
          new RegExp(pattern, flags);
        } catch {
          return this.fail(t("Invalid regular expression"));
        }
        return { kind: "regex", value: pattern, flags };
      }
      pattern += char;
    }
    return this.fail(t("Unclosed regular expression"));
  }
  private expression(
    stops: string,
    scopes: boolean,
    propertyValue = false,
  ): SearchQuery {
    const alternatives: SearchQuery[] = [];
    while (true) {
      const terms: SearchQuery[] = [];
      this.space();
      while (
        this.at < this.source.length &&
        !stops.includes(this.source[this.at]!) &&
        !this.or()
      ) {
        terms.push(this.unary(stops, scopes, propertyValue));
        this.space();
      }
      if (!terms.length) {
        return this.fail(t("Expected a search term"));
      }
      alternatives.push(
        terms.length === 1 ? terms[0]! : { kind: "and", terms },
      );
      if (!this.or()) {
        break;
      }
      this.at += 2;
      this.space();
    }
    return alternatives.length === 1
      ? alternatives[0]!
      : { kind: "or", terms: alternatives };
  }
  private unary(
    stops: string,
    scopes: boolean,
    propertyValue: boolean,
  ): SearchQuery {
    this.space();
    if (
      this.source[this.at] === "-" &&
      !(propertyValue && /^-\d/.test(this.source.slice(this.at)))
    ) {
      this.at++;
      return { kind: "not", term: this.unary(stops, scopes, propertyValue) };
    }
    if (this.source[this.at] === "(") {
      return this.group(scopes, propertyValue);
    }
    if (this.source[this.at] === "[" && scopes) {
      return this.property();
    }
    const operator = scopes ? this.operator() : undefined;
    if (operator !== undefined) {
      if (searchScopes.has(operator)) {
        return {
          kind: "scope",
          scope: operator,
          term: this.unary(stops, scopes, propertyValue),
        };
      }
      return {
        kind: "property",
        name: { kind: "text", value: operator },
        value: this.unary(stops, false, true),
      };
    }
    if (this.source[this.at] === '"') {
      return { kind: "text", value: this.quoted(), quoted: true };
    }
    if (this.source[this.at] === "/") {
      return this.regex();
    }
    return this.unquoted(stops);
  }

  /** Takes a leading `name:`: a search scope or the property shorthand. */
  private operator(): string | undefined {
    const match = /^([a-zA-Z_][a-zA-Z0-9_-]*):/.exec(
      this.source.slice(this.at),
    );
    if (!match) {
      return undefined;
    }
    const name = match[1]!;
    // A URL, `std::vector` or `C:\dir` is text that happens to hold a colon.
    const rest = this.source.slice(this.at + match[0].length);
    const isDrive = name.length === 1 && rest.startsWith("\\");
    if (!searchScopes.has(name) && (isDrive || /^(?:\/\/|:)/.test(rest))) {
      return undefined;
    }
    this.at += match[0].length;
    return name;
  }

  private unquoted(stops: string): SearchQuery {
    const start = this.at;
    while (
      this.at < this.source.length &&
      !/\s|[()[\]]/.test(this.source[this.at]!) &&
      !stops.includes(this.source[this.at]!)
    ) {
      this.at++;
    }
    if (this.at === start) {
      return this.fail(t("Expected a search term"));
    }
    return { kind: "text", value: this.source.slice(start, this.at) };
  }
  private group(scopes: boolean, propertyValue: boolean): SearchQuery {
    this.at++;
    const result = this.expression(")", scopes, propertyValue);
    if (this.source[this.at] !== ")") {
      return this.fail(t("Unclosed group"));
    }
    this.at++;
    return result;
  }

  private property(): SearchQuery {
    this.at++;
    const name = this.expression(":]", false);
    let value: SearchQuery | undefined;
    if (this.source[this.at] === ":") {
      this.at++;
      this.space();
      // `[name:]` is `[name]`.
      if (this.source[this.at] !== "]") {
        value = this.expression("]", false, true);
      }
    }
    if (this.source[this.at] !== "]") {
      return this.fail(t("Unclosed property filter"));
    }
    this.at++;
    return value
      ? { kind: "property", name, value }
      : { kind: "property", name };
  }
}
