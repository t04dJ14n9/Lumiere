import { l10nLanguage, l10nMeta } from "@workshop/l10n";
import { scriptNonce } from "../../shared/nonce";

const escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");

/** Panel document. The layout worker script is read from the extension, then started from a blob URL. */
export function graphPanelHtml(assets: {
  cspSource: string;
  script: string;
  style: string;
  worker: string;
  /** `sidebar` for the Local graph pane, which draws with its own controls. */
  surface?: "sidebar";
}): string {
  const nonce = scriptNonce();
  const policy = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' ${assets.cspSource}`,
    `style-src ${assets.cspSource} 'unsafe-inline'`,
    "worker-src blob:",
    `img-src ${assets.cspSource} data:`,
    `font-src ${assets.cspSource}`,
    `connect-src ${assets.cspSource}`,
  ].join("; ");
  return `<!doctype html><html lang="${escape(l10nLanguage())}"><head><meta charset="UTF-8">${l10nMeta()}<meta http-equiv="Content-Security-Policy" content="${escape(policy)}"><link rel="stylesheet" href="${escape(assets.style)}"></head><body data-worker="${escape(assets.worker)}"${assets.surface ? ` data-surface="${assets.surface}"` : ""}><main id="app"></main><script type="module" nonce="${nonce}" src="${escape(assets.script)}"></script></body></html>`;
}
