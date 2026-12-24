import {
  findMatches,
  type SearchDocument,
} from "../../src/markdown/search/evaluate";

/** Whether a document matches `query`, for tests that ask no more. */
export function compileSearch(
  query: string,
): (document: SearchDocument) => boolean {
  const find = findMatches(query);
  return (document) => find(document) !== undefined;
}
