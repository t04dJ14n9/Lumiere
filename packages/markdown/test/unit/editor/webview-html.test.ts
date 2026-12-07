import assert from "node:assert/strict";
import test from "node:test";
import { webviewHTML } from "../../../src/plugins/editor/webview-html";
import { parseTweet } from "../../../src/plugins/onlineVideos/parse";
import { embedUrl } from "../../../src/plugins/onlineVideos/tweet-embed";
import type { PanelShell } from "../../../src/shared/host";

function shell(trusted: boolean): PanelShell {
  return {
    cspSource: "vscode-resource:",
    trusted,
    asset: (relative: string) => `vscode-resource:/${relative}`,
  } as unknown as PanelShell;
}
function policy(
  trusted: boolean,
  extra: Partial<PanelShell> = {},
): Map<string, string> {
  const html = webviewHTML({ ...shell(trusted), ...extra } as PanelShell);
  const content = /Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1];
  assert.ok(content);
  const directives = new Map<string, string>();
  for (const part of content.replaceAll("&amp;", "&").split(";")) {
    const [name, ...values] = part.trim().split(" ");
    if (name) {
      directives.set(name, values.join(" "));
    }
  }
  return directives;
}

test("the webview CSP matches DESIGN §19 in a trusted workspace", () => {
  const csp = policy(true);
  assert.equal(csp.get("default-src"), "'none'");
  assert.match(
    csp.get("script-src") ?? "",
    /^'nonce-[^']+' 'wasm-unsafe-eval' vscode-resource:$/,
  );
  assert.equal(csp.get("img-src"), "vscode-resource: data: blob: https:");
  assert.equal(csp.get("media-src"), "vscode-resource: blob: https:");
  assert.equal(csp.get("frame-src"), "https:");
  assert.equal(csp.get("font-src"), "vscode-resource: data:");
  assert.equal(csp.get("connect-src"), "vscode-resource: blob:");
});

test("a host that asks for it gets scripts by nonce only; other files still come from its source", () => {
  const csp = policy(true, {
    cspSource: "'self' ws://127.0.0.1:4000",
    scriptsByNonceOnly: true,
  });
  assert.match(
    csp.get("script-src") ?? "",
    /^'nonce-[^']+' 'wasm-unsafe-eval'$/,
  );
  assert.equal(csp.get("connect-src"), "'self' ws://127.0.0.1:4000 blob:");
  assert.equal(
    csp.get("style-src"),
    "'self' ws://127.0.0.1:4000 'unsafe-inline'",
  );
});

test("an untrusted workspace drops remote images, media and frames", () => {
  const csp = policy(false);
  assert.equal(csp.get("img-src"), "vscode-resource: data: blob:");
  assert.equal(csp.get("media-src"), "vscode-resource: blob:");
  assert.equal(csp.get("frame-src"), "'none'");
  assert.equal(csp.get("connect-src"), "vscode-resource: blob:");
});

test("each page gets a fresh script nonce", () => {
  assert.notEqual(
    policy(true).get("script-src"),
    policy(true).get("script-src"),
  );
});

test("the page lists the files the host says it will fetch as modulepreload hints", () => {
  const html = webviewHTML({
    ...shell(true),
    preload: ["webview/editor.js", "webview/chunk-A.js"],
  } as unknown as PanelShell);
  assert.deepEqual(
    [
      ...html.matchAll(
        /<link rel="modulepreload" nonce="([^"]*)" href="([^"]*)">/g,
      ),
    ].map((match) => match[2]),
    [
      "vscode-resource:/webview/editor.js",
      "vscode-resource:/webview/chunk-A.js",
    ],
  );
  assert.ok(
    html.indexOf("modulepreload") < html.indexOf('<script type="module"'),
  );
  // Under a nonce-only policy a hint without the page's nonce would fail,
  // and so would the import of the module it names.
  const nonce = /<script type="module" nonce="([^"]+)"/.exec(html)?.[1];
  assert.ok(nonce);
  for (const match of html.matchAll(
    /<link rel="modulepreload" nonce="([^"]*)"/g,
  )) {
    assert.equal(match[1], nonce);
  }
});

const hints = (html: string) =>
  [
    ...html.matchAll(
      /<link rel="modulepreload"[^>]*href="vscode-resource:\/([^"]*)"/g,
    ),
  ].map((match) => match[1]);

test("a note without frontmatter gets no hint for the files only its Properties sheet needs", () => {
  const preload = {
    preload: [
      "webview/editor.js",
      "webview/properties.js",
      "webview/yaml.js",
      "webview/tables.js",
    ],
    preloadWithFrontmatter: ["webview/properties.js", "webview/yaml.js"],
  };
  const page = (hasFrontmatter?: () => boolean) =>
    hints(
      webviewHTML(
        { ...shell(true), ...preload } as unknown as PanelShell,
        "",
        hasFrontmatter,
      ),
    );
  assert.deepEqual(
    page(() => false),
    ["webview/editor.js", "webview/tables.js"],
  );
  assert.deepEqual(
    page(() => true),
    preload.preload,
  );
  // A caller that cannot tell keeps every hint, as before.
  assert.deepEqual(page(), preload.preload);
});

test("the note is not asked about when the host names no file to drop", () => {
  let asked = 0;
  webviewHTML(
    { ...shell(true), preload: ["webview/editor.js"] } as unknown as PanelShell,
    "",
    () => {
      asked++;
      return false;
    },
  );
  assert.equal(asked, 0);
});

test("a host with nothing to preload gets a page without hints", () => {
  assert.doesNotMatch(webviewHTML(shell(true)), /modulepreload/);
});

test("without a snapshot the editor is a module script, as ever", () => {
  const html = webviewHTML(shell(true));
  assert.match(
    html,
    /<main id="app"[^>]*><\/main><script type="module" nonce="[^"]+" src="vscode-resource:\/webview\/editor.js"><\/script>/,
  );
  assert.equal(html.includes("lumiereEarlyMessages"), false);
});

test("with a snapshot it is in #app and the editor loads by import()", () => {
  const html = webviewHTML(shell(true), '<div class="mw-snapshot">text</div>');
  assert.match(
    html,
    /<main id="app"[^>]*><div class="mw-snapshot">text<\/div><\/main><script nonce="([^"]+)">/,
  );
  // import() leaves the page's load event to fire at once; a module script
  // would hold it, and VS Code shows the webview only after it.
  assert.equal(html.includes('type="module"'), false);
  const nonce = /<script nonce="([^"]+)">/.exec(html)![1];
  assert.ok(html.includes(`'nonce-${nonce}'`), "the CSP allows that script");
  assert.match(html, /import\("vscode-resource:\/webview\/editor.js"\)/);
  assert.match(html, /window\.lumiereEarlyMessages=early/);
  // A failed load stops keeping messages nobody will read.
  assert.match(html, /\.catch\(\(error\)=>\{[^}]*early\.stop\(\)/);
  // A restored view opens elsewhere than the top: no snapshot over it.
  assert.match(
    html,
    /window\.lumiereVsCodeApi=api;if\(api\.getState\(\)!==undefined\)\{document\.querySelector\("\.mw-snapshot"\)\?\.remove\(\)\}/,
  );
});

test("the page names the PDF engine the host serves, else its own copy", () => {
  const engine = (html: string) => /data-pdfium-wasm="([^"]*)"/.exec(html)?.[1];
  assert.equal(
    engine(webviewHTML(shell(true))),
    "vscode-resource:/webview/embedpdf.wasm",
  );
  const shared = {
    ...shell(true),
    pdfEngine: "vscode-resource:/pdf/webview/embedpdf.wasm",
  } as unknown as PanelShell;
  assert.equal(
    engine(webviewHTML(shared)),
    "vscode-resource:/pdf/webview/embedpdf.wasm",
  );
});

test("the editor's address cannot end the inline script", () => {
  const hostile = {
    cspSource: "vscode-resource:",
    trusted: true,
    asset: (relative: string) => `vscode-resource:/${relative}?a=</script><b>`,
  } as unknown as PanelShell;
  const html = webviewHTML(hostile, "<div></div>");
  assert.equal(html.match(/<\/script>/g)?.length, 1);
  assert.equal(html.includes("<b>"), false);
});

/** Whether a CSP source list admits a URL (scheme-sources and host-sources). */
function admits(sources: string, href: string): boolean {
  const url = new URL(href);
  return sources.split(" ").some((source) => {
    if (source.endsWith(":")) {
      return url.protocol === source;
    }
    return source !== "'none'" && source === url.origin;
  });
}

test("the tweet frame's origin loads only in a trusted workspace", () => {
  const frame = embedUrl(parseTweet("https://x.com/jack/status/20")!, "dark");
  assert.equal(new URL(frame).origin, "https://platform.twitter.com");
  const trusted = policy(true).get("frame-src") ?? "";
  const untrusted = policy(false).get("frame-src") ?? "";
  assert.equal(admits(trusted, frame), true, frame);
  assert.equal(admits(untrusted, frame), false, frame);
  // Nothing wider than https: a trusted page may frame, and no http: frame.
  assert.equal(trusted, "https:");
  assert.equal(admits(trusted, "http://platform.twitter.com/embed/"), false);
});
