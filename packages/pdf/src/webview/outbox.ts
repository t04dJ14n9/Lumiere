/**
 * Batches the viewer's state reports into versioned `patch` messages (see
 * `shared/messages.ts` for the invariants the host relies on).
 *
 * `report` merges a change into the pending patch, latest value per part,
 * and schedules one send; `post` sends any other message, after the
 * pending patch; `loaded` marks the start of a new load, so later patches
 * carry the number the host gave it.
 */
import { t } from "@workshop/l10n";
import { MAX_ANNOTATION_STORE_LENGTH } from "../shared/annotation-messages";
import type { ViewerMessage, ViewerPatch } from "../shared/messages";

type HistoryMessage = Extract<
  ViewerMessage,
  {
    type:
      "historyJump" | "historyTraverse" | "historyCaptured" | "historyRestored";
  }
>;
export type OutgoingMessage =
  | Exclude<ViewerMessage, { type: "patch" } | HistoryMessage>
  | (HistoryMessage extends infer T
      ? T extends HistoryMessage
        ? Omit<T, "load">
        : never
      : never);

export interface Outbox {
  report(patch: ViewerPatch): void;
  post(message: OutgoingMessage): void;
  /** The viewer received load `number`: what was pending belongs to the old bytes. */
  loaded(number: number): void;
  flush(): void;
}

/** How long changes collect before a patch goes out: about one frame. */
const PATCH_DELAY_MS = 16;

export function createOutbox(
  send: (message: ViewerMessage) => void,
  schedule: (flush: () => void) => void = (flush) =>
    void setTimeout(flush, PATCH_DELAY_MS),
): Outbox {
  let pending: ViewerPatch | undefined;
  let version = 0;
  let load = 0;
  const flush = (): void => {
    if (!pending) {
      return;
    }
    const patch = pending;
    pending = undefined;
    send({ type: "patch", version: ++version, load, patch });
  };
  return {
    report(patch) {
      const idle = !pending;
      pending = { ...pending, ...patch };
      if (idle) {
        schedule(flush);
      }
    },
    post(message) {
      flush();
      if (
        message.type === "annotationStoreSave" &&
        message.text !== null &&
        message.text.length > MAX_ANNOTATION_STORE_LENGTH
      ) {
        send({
          type: "annotationSaveFailed",
          load: message.load,
          message: t(
            "The annotation file exceeds the {0} character limit.",
            MAX_ANNOTATION_STORE_LENGTH,
          ),
        });
        return;
      }
      send(
        message.type.startsWith("history")
          ? ({ ...message, load } as ViewerMessage)
          : (message as ViewerMessage),
      );
    },
    loaded(number) {
      flush();
      load = number;
    },
    flush,
  };
}
