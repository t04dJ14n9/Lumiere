import type { Plugin } from "@workshop/core";
import type { Navigation, PanelShell } from "../../shared/host";
import { protocol } from "./protocol";
import { isLookUpPlatform, isLookUpWord, lookUpUrl } from "./words";

/** What opening a word in the Dictionary app needs from its host. */
export interface DictionaryHost {
  /** The OS the plugins run on, as Node's `process.platform` names it. */
  readonly platform: string;
  readonly navigation: Pick<Navigation, "external">;
}

/**
 * Answers a note's Look Up: the webview names the word and says whether it
 * runs on macOS, this half opens the word in macOS's Dictionary app. The
 * webview is untrusted, so the word is checked again here and the `dict:`
 * URL is built here; nothing else can be opened. What the webview claims
 * about its OS only decides whether to ask VS Code to open that URL, which
 * VS Code does on the machine that draws the note. A webview that lies about
 * it can at most have `dict:<one word>` tried there, where the system finds
 * no handler.
 */
export const lookUpHost: Plugin<{ panel: PanelShell }> = {
  name: "lookUp",
  inject: { required: ["rpc", "navigation"] },
  apply(ctx) {
    const host: DictionaryHost = {
      platform: hostPlatform(),
      navigation: ctx.navigation,
    };
    ctx.effect(() =>
      ctx.rpc.handle(protocol, "lookUp", (request) =>
        openInDictionary(request, host),
      ),
    );
  },
};

/**
 * Opens `word` in the Dictionary app; false off macOS (neither the webview
 * nor the host runs on it) or for anything but one word.
 */
export async function openInDictionary(
  request: { word: string; mac: boolean },
  host: DictionaryHost,
): Promise<boolean> {
  const where = { hostPlatform: host.platform, clientIsMac: request.mac };
  if (!isLookUpPlatform(where) || !isLookUpWord(request.word)) {
    return false;
  }
  return host.navigation.external(lookUpUrl(request.word));
}

/**
 * The OS of the process the plugins run in. VS Code's extension host is
 * Node; a host that runs the plugins in a browser has no `process` (and no
 * Dictionary app to open), so there it is "". Read through `globalThis` so
 * the plugins also compile without Node's types.
 */
function hostPlatform(): string {
  const runtime = (globalThis as unknown as { process?: { platform?: string } })
    .process;
  return runtime?.platform ?? "";
}
