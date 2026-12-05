/**
 * macOS Look Up for the PDF viewer: which word is under the pointer, and how
 * it is handed to the system Dictionary. Pure helpers; the wiring is in
 * webview/look-up.ts (events) and extension/plugins/pdfLookUp (the lookup).
 */

/** Longest word sent to the dictionary; anything longer is not a word. */
export const MAX_LOOK_UP_LENGTH = 100;

/**
 * The word inside what was read from the PDF: surrounding punctuation is
 * dropped, apostrophes and hyphens inside it stay ("don’t", "state-of-the-art").
 * Empty when there are no letters or digits.
 */
export function coreWord(text: string): string {
  const word = text
    .normalize("NFC")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  return /[\p{L}\p{N}]/u.test(word) && word.length <= MAX_LOOK_UP_LENGTH
    ? word
    : "";
}

/** Whether a message from the viewer carries a word the host may look up. */
export function isLookUpWord(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_LOOK_UP_LENGTH &&
    // eslint-disable-next-line no-control-regex -- one word: no control characters or line breaks
    !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

/** The Dictionary app's URL for a word: it opens the app at the entry. */
export function lookUpUrl(word: string): string {
  return `dict://${encodeURIComponent(word)}`;
}

/**
 * The parts of `navigator` that name the OS a page runs on. Both are read
 * because neither is everywhere: `userAgentData.platform` is Chromium's
 * ("macOS"), `platform` is the older one ("MacIntel", also on Apple silicon).
 */
export interface ClientPlatform {
  readonly platform?: string;
  readonly userAgentData?: { readonly platform?: string };
}

/** Whether the viewer runs on macOS, where the Dictionary app is. */
export function isMacClient(client: ClientPlatform): boolean {
  return [client.userAgentData?.platform, client.platform].some((name) =>
    /^mac/iu.test(name ?? ""),
  );
}

/**
 * Whether Look Up applies: the setting is on, and the viewer runs on macOS
 * or the extension host itself does. The viewer's OS is what matters,
 * because VS Code opens the Dictionary URL on the machine that shows the
 * viewer; in a remote window (SSH, a container) the extension host is
 * Linux while the viewer is on the reader's Mac. A Mac host counts too, so a
 * local Mac does not depend on the viewer's report.
 */
export function lookUpEnabled(where: {
  /** The OS the extension host runs on, as Node's `process.platform` names it. */
  hostPlatform: string;
  /** Whether the viewer says it runs on macOS (`ready`). */
  clientIsMac: boolean;
  setting: boolean;
}): boolean {
  return (
    where.setting && (where.clientIsMac || where.hostPlatform === "darwin")
  );
}
