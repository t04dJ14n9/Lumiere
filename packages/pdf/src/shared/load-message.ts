/**
 * The host's `load` message, checked where the viewer receives it. The viewer
 * acts on a load at once (it retires the old inbox, starts a new load and
 * replaces the reading settings), so a load missing a required field is refused
 * as a whole: the document, the inbox generation and the settings stay as they
 * were. An optional field that is malformed is dropped, which is what the
 * viewer did with it before: the PDF still opens, with its defaults.
 */
import type { HostMessage } from "./messages";
import { parseReadingPosition } from "./reading-position";
import { parseSidePanelState } from "./side-panel";
import { standaloneBuffer } from "./standalone-buffer";

export type LoadMessage = Extract<HostMessage, { type: "load" }>;

const SHA256_HEX = /^[0-9a-f]{64}$/u;

/** The load with its optional fields checked, or `undefined` when a required one is not well-formed. */
export function parseLoadMessage(value: unknown): LoadMessage | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const message = value as Record<string, unknown>;
  const data = loadBytes(message.data);
  if (message.type !== "load" || !data || !hasRequiredFields(message)) {
    return undefined;
  }
  return {
    ...message,
    data,
    annotations:
      typeof message.annotations === "string" ? message.annotations : undefined,
    position: parseReadingPosition(message.position),
    sidePanel: parseSidePanelState(message.sidePanel),
  } as LoadMessage;
}

function hasRequiredFields(message: Record<string, unknown>): boolean {
  return (
    Number.isSafeInteger(message.load) &&
    (message.load as number) >= 1 &&
    typeof message.sha256 === "string" &&
    SHA256_HEX.test(message.sha256) &&
    typeof message.settings === "object" &&
    message.settings !== null
  );
}

/** The PDF's bytes as an ArrayBuffer holding exactly them. */
function loadBytes(value: unknown): ArrayBuffer | undefined {
  if (value instanceof ArrayBuffer) {
    return value;
  }
  return ArrayBuffer.isView(value)
    ? standaloneBuffer(
        new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
      )
    : undefined;
}
