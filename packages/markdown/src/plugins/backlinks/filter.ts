import type { SearchDocument } from "../../markdown/search/evaluate";
import type { MentionLine } from "../../markdown/mentions";
import { SearchTimeoutError, type SearchVerdict } from "../search/api";

/** What evaluates a query against one document: the search worker. */
export interface LineEvaluator {
  /** Settles once the query is compiled; rejects for a query that is not valid. */
  readonly ready: Promise<void>;
  matches(document: SearchDocument): Promise<SearchVerdict>;
  dispose(): Promise<void>;
}

/**
 * A Backlinks search filter (Obsidian's "Show search filter"). Each mention
 * line is matched as a one-line note with the linking note's path, so a query
 * that matches the note's name keeps all of its lines, and one that matches
 * its text keeps the lines that match. Lines are matched in the search
 * worker, since the query may hold the user's regular expressions.
 */
export class MentionFilter {
  /** Each line's verdict, so a refresh of the view sends no line twice. */
  private readonly verdicts = new Map<string, Promise<boolean>>();

  constructor(
    readonly query: string,
    private readonly evaluator: LineEvaluator,
  ) {}

  /** The lines of the note at `path` that the query keeps. */
  async kept(
    path: string,
    lines: readonly MentionLine[],
  ): Promise<MentionLine[]> {
    const verdicts = await Promise.all(
      lines.map((line) => this.matches(path, line.whole)),
    );
    return lines.filter((_, index) => verdicts[index]);
  }

  dispose(): Promise<void> {
    return this.evaluator.dispose();
  }

  private matches(path: string, whole: string): Promise<boolean> {
    const key = `${path}\n${whole}`;
    const known = this.verdicts.get(key);
    if (known) {
      return known;
    }
    // A line past its deadline counts as no match. Another line's timeout
    // also fails the lines in flight with it: those are sent once more, to the
    // worker's fresh channel. What failed is not remembered.
    const send = () => this.evaluator.matches({ path, text: whole });
    const verdict = send()
      .catch((error: unknown) => {
        if (error instanceof SearchTimeoutError) {
          throw error;
        }
        return send();
      })
      .then(
        (result) => result.matched,
        () => {
          this.verdicts.delete(key);
          return false;
        },
      );
    this.verdicts.set(key, verdict);
    return verdict;
  }
}

/**
 * The notes among `paths` that `filter` keeps, each with its kept lines, in
 * the order given. Stops when `isCurrent` turns false: the view has moved on
 * to another note or query, and will not show what this found.
 */
export async function keptMentions(
  filter: MentionFilter,
  paths: readonly string[],
  scan: {
    linesOf(path: string): Promise<readonly MentionLine[]>;
    isCurrent(): boolean;
  },
): Promise<Map<string, MentionLine[]>> {
  const kept = new Map<string, MentionLine[]>();
  for (const path of paths) {
    const lines = await filter.kept(path, await scan.linesOf(path));
    if (!scan.isCurrent()) {
      break;
    }
    if (lines.length > 0) {
      kept.set(path, lines);
    }
  }
  return kept;
}
