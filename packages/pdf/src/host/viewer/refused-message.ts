/**
 * A viewer message, or nothing and a log line when it is not well-formed. The
 * viewer shows untrusted PDFs, so the line names the message's type if that is
 * a plain word, else `unknown`, and never carries what the message held; and
 * the reader is not told (a refused message each frame would be a
 * notification each frame).
 */
import { parseViewerMessage, type ViewerMessage } from "../../shared/messages";

export function parseOrLog(
  raw: unknown,
  log: ((message: string) => void) | undefined,
): ViewerMessage | undefined {
  const message = parseViewerMessage(raw);
  if (!message) {
    const type = (raw as { type?: unknown } | null | undefined)?.type;
    const named =
      typeof type === "string" && /^[A-Za-z]{1,40}$/u.test(type)
        ? type
        : "unknown";
    log?.(`Refused a viewer message: ${named}`);
  }
  return message;
}
