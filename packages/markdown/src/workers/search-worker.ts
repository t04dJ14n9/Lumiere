import { queryRequirements } from "../markdown/search/plan";
import {
  documentKind,
  findMatches,
  type SearchDocument,
} from "../markdown/search/evaluate";
import {
  parseSearch,
  listsFiles,
  type SearchQuery,
} from "../markdown/search/query";
import {
  startup,
  submission,
  workerReply,
} from "../plugins/search/worker-protocol";
import { resultDetails } from "../plugins/search/match-lines";
import type { SearchVerdict } from "../plugins/search/runner";
import { errorMessage } from "../shared/errors";
import type { WorkerPort } from "../shared/workers";

/**
 * Whether a document matches, with a hit's rows. Both run the user's regular
 * expressions, so both run here, under the worker's deadline.
 */
export function searchVerdict(
  query: SearchQuery,
  document: SearchDocument,
  find = findMatches(query),
): SearchVerdict {
  const match = find(document);
  if (!match) {
    return { matched: false };
  }
  if (match.needsText) {
    return { matched: true, needsText: true };
  }
  const kind = document.kind ?? documentKind(document.path);
  return { matched: true, details: resultDetails(match, kind) };
}

/** One query per worker: the query arrives as the start data. */
export function serveSearch(port: WorkerPort): void {
  const send = (value: unknown) => port.post(workerReply(value));
  try {
    const query = parseSearch(startup.parse(port.data).query);
    const find = findMatches(query);
    port.onMessage((value: unknown) => {
      let request;
      try {
        request = submission.parse(value);
      } catch {
        send({ type: "error", message: "Invalid search submission" });
        return;
      }
      try {
        const verdict = searchVerdict(query, request.document, find);
        send({ type: "result", id: request.id, ...verdict });
      } catch (error) {
        send({
          type: "rejected",
          id: request.id,
          message: errorMessage(error),
        });
      }
    });
    const needs = queryRequirements(query);
    send({
      type: "ready",
      files: listsFiles(query),
      content: needs.text,
      metadata: needs.metadata,
    });
  } catch (error) {
    send({ type: "error", message: errorMessage(error) });
    port.close();
  }
}
