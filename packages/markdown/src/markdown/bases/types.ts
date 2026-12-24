export interface BaseNoteEntry {
  path: string;
  basename: string;
  extension: string;
  mtime: number;
  ctime: number;
  size: number;
  frontmatter?: Record<string, unknown>;
  /** With `#`, the body's first and then the `tags` property's. */
  tags: string[];
  /**
   * What the note links to, each target as written (`target#heading`): links
   * in properties, in the body, then embeds.
   */
  links: string[];
  /** What a link of `links` shows when it says so itself, by its place there. */
  linkLabels?: Record<string, string>;
  /** Paths of the files the note's links, embeds and properties resolve to. */
  resolved?: string[];
  /** The embeds' targets, which end `links`. */
  embeds: string[];
  /** Paths of the files that link here, the note itself among them. */
  backlinks: string[];
  /** Matched by the excluded files: never a row. */
  excluded?: boolean;
}

export type BaseFilter =
  | { kind: "expr"; expr: string }
  | { kind: "and"; items: BaseFilter[] }
  | { kind: "or"; items: BaseFilter[] }
  | { kind: "not"; items: BaseFilter[] };

export interface BaseSortRule {
  property: string;
  direction: "ASC" | "DESC";
}

export interface BaseViewConfig {
  /** `table`, `cards`, `list` or `map`; a view of any other shows why not. */
  type: string;
  name: string;
  filters?: BaseFilter;
  order: string[];
  sort: BaseSortRule[];
  groupBy?: BaseSortRule;
  limit?: number;
  summaries: Record<string, string>;
  /** A cards view's cover: the property that names each row's picture. */
  image?: string;
  /** How the cover fills its box; absent, it covers it. */
  imageFit?: "contain";
  /** The cover box's height over its width; absent, it is square. */
  imageAspectRatio?: number;
}

export interface BasePropertyConfig {
  displayName?: string;
}

export interface BaseDefinition {
  filters?: BaseFilter;
  formulas: Record<string, string>;
  properties: Record<string, BasePropertyConfig>;
  summaries: Record<string, string>;
  views: BaseViewConfig[];
}

export type BaseCellValue =
  | { kind: "null" }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "date"; value: string; ms: number; dateOnly: boolean }
  | { kind: "duration"; value: string }
  | {
      kind: "link";
      target: string;
      label: string;
      unresolved?: true;
      /** False where `target` is a Markdown destination: see `fileDestination`. */
      wiki?: false;
      /** What the link shows instead of its label, when that is no text. */
      display?: BaseCellValue;
    }
  | {
      kind: "url";
      target: string;
      label: string;
      display?: BaseCellValue;
    }
  | { kind: "tag"; value: string }
  | { kind: "list"; items: BaseCellValue[] }
  | { kind: "object"; value: string }
  /** `inVault`: `src` is a file's path or a link to one, never an address. */
  | { kind: "image"; src: string; inVault?: true }
  | { kind: "icon"; name: string }
  | { kind: "html"; html: string }
  | { kind: "error"; message: string };

export interface BaseColumn {
  id: string;
  displayName: string;
}

export interface BaseEvaluatedRow {
  entry: BaseNoteEntry;
  cells: Record<string, BaseCellValue>;
}

export interface BaseEvaluatedGroup {
  key?: BaseCellValue;
  rows: BaseEvaluatedRow[];
  summaries?: Record<string, string>;
}

export interface BaseEvaluatedView {
  view: BaseViewConfig;
  columns: BaseColumn[];
  rows: BaseEvaluatedRow[];
  groups: BaseEvaluatedGroup[];
  summaries: Record<string, string>;
  totalMatches: number;
  /** Formulas and filters that do not parse, and filters that failed. */
  problems: string[];
}
