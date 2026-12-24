/**
 * Every message the extension sends the viewer, checked once where the viewer
 * receives it (`webview/receive-message.ts`), before anything acts on it: an
 * invalid message changes no state, and is reported (see `shared/messages.ts`
 * for the conversation, and `load-message.ts` for the load).
 *
 * What a bad field does follows what the viewer did with it before:
 *
 * - A field the viewer reads with a default keeps that default (the toolbar,
 *   the view settings, the side panel, the page colours and the backlinks),
 *   because the same normalisers run here.
 * - A box or an offset in a `goTo` that is unusable is dropped: the page still
 *   opens.
 * - Anything else, which has no default (a number that names a request, a
 *   flag, a mode), makes the whole message invalid. A bad `token` must not
 *   turn "cancel this restore" into "cancel any".
 *
 * A key set to `undefined` is a key that is not there: the extension builds
 * messages from optional parts.
 */
import { ANNOTATION_HOST_PARSERS } from "./annotation-messages";
import {
  parseNotePreview,
  parsePdfBacklinksMessage,
} from "./backlink-messages";
import { parseLoadMessage } from "./load-message";
import { parseNoteTextRequest } from "./note-text-messages";
import type { HostMessage } from "./messages";
import { parsePageColors } from "./page-colors";
import { parsePdfLocation } from "./pdf-location";
import { isPageOffset, parseReadingPosition } from "./reading-position";
import { SIDE_PANEL_HOST_PARSERS } from "./side-panel-messages";
import { parseToolbarSettings } from "./toolbar-settings";
import { parseViewerAction } from "./view-state";
import { parseViewSettings } from "./view-settings";

type Fields = Record<string, unknown>;
type Parser = (message: Fields) => HostMessage | undefined;

/**
 * One parser per host message type: a new type without one fails the type
 * check. Each reads only the fields its message carries.
 */
const HOST_PARSERS: { readonly [K in HostMessage["type"]]: Parser } = {
  load: (message) => parseLoadMessage(message),
  goTo: parseGoTo,
  historyState: (message) =>
    typeof message.back === "boolean" && typeof message.forward === "boolean"
      ? {
          type: "historyState",
          back: message.back,
          forward: message.forward,
        }
      : undefined,
  historyCapture: (message) =>
    isRequest(message.token)
      ? { type: "historyCapture", token: message.token }
      : undefined,
  historyCancel: parseHistoryCancel,
  historyRestore: parseHistoryRestore,
  action: (message) => {
    const action = parseViewerAction(message.action);
    return action ? { type: "action", action } : undefined;
  },
  toolbar: (message) =>
    isRecord(message.toolbar)
      ? { type: "toolbar", toolbar: parseToolbarSettings(message.toolbar) }
      : undefined,
  lookUp: (message) =>
    typeof message.enabled === "boolean"
      ? { type: "lookUp", enabled: message.enabled }
      : undefined,
  lookUpRequest: () => ({ type: "lookUpRequest" }),
  reportSelection: () => ({ type: "reportSelection" }),
  noteText: parseNoteTextRequest,
  zen: (message) =>
    typeof message.on === "boolean"
      ? { type: "zen", on: message.on }
      : undefined,
  refocused: () => ({ type: "refocused" }),
  viewSettings: (message) =>
    isRecord(message.settings)
      ? { type: "viewSettings", settings: parseViewSettings(message.settings) }
      : undefined,
  pageColors: parsePageColorsMessage,
  ...ANNOTATION_HOST_PARSERS,
  ...SIDE_PANEL_HOST_PARSERS,
  pdfBacklinks: parsePdfBacklinksMessage,
  notePreview: parseNotePreview,
};

/** Whether `type` names a message the extension sends (not `constructor`, not a stranger's). */
export function isHostMessageType(type: unknown): type is HostMessage["type"] {
  return typeof type === "string" && Object.hasOwn(HOST_PARSERS, type);
}

/** The message, with every field checked, or `undefined` when it is not a well-formed message of the extension's. */
export function parseHostMessage(value: unknown): HostMessage | undefined {
  if (!isRecord(value) || !isHostMessageType(value.type)) {
    return undefined;
  }
  return HOST_PARSERS[value.type](value);
}

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The number of a request the host made: 1, 2, 3…. */
function isRequest(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

/** A count that starts at 0, such as the reader's intent. */
function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Whether an optional field is there, and not a usable `check`. */
function isBad(value: unknown, check: (value: unknown) => boolean): boolean {
  return value !== undefined && !check(value);
}

function parseGoTo(message: Fields): HostMessage | undefined {
  const location = parsePdfLocation(message.location);
  const { top, left, requestId, expectedIntent } = message;
  if (
    !isRecord(message.location) ||
    !location ||
    isBad(requestId, isRequest) ||
    isBad(expectedIntent, isCount)
  ) {
    return undefined;
  }
  return {
    type: "goTo",
    location,
    ...(isPageOffset(top) ? { top } : {}),
    ...(isPageOffset(left) ? { left } : {}),
    ...(requestId === undefined ? {} : { requestId: requestId as number }),
    ...(expectedIntent === undefined
      ? {}
      : { expectedIntent: expectedIntent as number }),
  };
}

function parseHistoryCancel(message: Fields): HostMessage | undefined {
  const { token } = message;
  if (isBad(token, isRequest)) {
    return undefined;
  }
  return token === undefined
    ? { type: "historyCancel" }
    : { type: "historyCancel", token: token as number };
}

function parseHistoryRestore(message: Fields): HostMessage | undefined {
  const position = parseReadingPosition(message.position);
  const { token, expectedIntent } = message;
  return position && isRequest(token) && isCount(expectedIntent)
    ? { type: "historyRestore", token, position, expectedIntent }
    : undefined;
}

function parsePageColorsMessage(message: Fields): HostMessage | undefined {
  const { effective, setting } = message;
  if (effective !== "normal" && effective !== "dark") {
    return undefined;
  }
  return {
    type: "pageColors",
    effective,
    ...(setting === undefined ? {} : { setting: parsePageColors(setting) }),
  };
}
