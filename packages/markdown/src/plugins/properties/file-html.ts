import { l10nLanguage, l10nMeta } from "@workshop/l10n";
import { scriptNonce } from "../../shared/nonce";

const escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");

/** The File Properties view's page: its script, its stylesheet and nothing else. */
export function filePropertiesHtml(assets: {
  cspSource: string;
  script: string;
  style: string;
}): string {
  const nonce = scriptNonce();
  const policy = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' ${assets.cspSource}`,
    `style-src ${assets.cspSource} 'unsafe-inline'`,
    `img-src ${assets.cspSource} data:`,
    `font-src ${assets.cspSource}`,
  ].join("; ");
  return `<!doctype html><html lang="${escape(l10nLanguage())}"><head><meta charset="UTF-8">${l10nMeta()}<meta http-equiv="Content-Security-Policy" content="${escape(policy)}"><link rel="stylesheet" href="${escape(assets.style)}"></head><body><main id="app"></main><script type="module" nonce="${nonce}" src="${escape(assets.script)}"></script></body></html>`;
}
