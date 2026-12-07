// Checks on the built extension (scripts/build.mjs), apart so tests can run
// them on samples of both builds: `pnpm build` writes readable code and
// `pnpm package` minified code, and a check must hold for both.

/**
 * Whether Follow Link still creates notes from basename Markdown links
 * (`create: request.wiki || …`), which a wrong `@workshop/markdown`
 * resolution or a stale worktree drops.
 * @param {string} extensionJs
 */
export function keepsBasenameCreate(extensionJs) {
  return /create:\s*[\w$]+\.wiki\s*\|\|/.test(extensionJs);
}

/**
 * Editor-only CodeMirror packages the extension host must not bundle: they
 * load at activation in every window, and `@codemirror/language` builds its
 * language objects when the module runs. (`@codemirror/state` and
 * `@codemirror/collab` are the host's own.)
 */
export const hostExcludedPackages = [
  "@codemirror/view",
  "@codemirror/language",
  "@codemirror/lang-markdown",
];

/**
 * The import chain from `entry` to a file of a package in
 * `hostExcludedPackages` that the host bundle contains, or null when it has
 * none. A file is in the bundle when the output holds code from it
 * (`bundled`, the output's `inputs` in the esbuild metafile): a package that
 * is imported but tree-shaken away costs nothing and passes. `inputs`, the
 * metafile's `inputs`, is the whole import graph (whose import paths are keys
 * of the same map), used only to show how the file was reached.
 * @param {Record<string, { imports: { path: string }[] }>} inputs
 * @param {string} entry
 * @param {Record<string, { bytesInOutput: number }>} bundled
 * @returns {string[] | null}
 */
export function hostExcludedImportChain(inputs, entry, bundled) {
  return excludedImportChain({
    inputs,
    entry,
    bundled,
    packages: hostExcludedPackages,
  });
}

/**
 * The packages the File Properties view's page must not bundle: it shows
 * the Properties sheet without an editor, and loads when its view is shown.
 */
export const sidePageExcludedPackages = ["@codemirror"];

/**
 * As `hostExcludedImportChain`, for any entry and list of packages (a scope
 * such as `@codemirror` names all of its packages).
 * @param {{
 *   inputs: Record<string, { imports: { path: string }[] }>,
 *   entry: string,
 *   bundled: Record<string, { bytesInOutput: number }>,
 *   packages: readonly string[],
 * }} options
 * @returns {string[] | null}
 */
export function excludedImportChain({ inputs, entry, bundled, packages }) {
  const isExcluded = (file) => {
    const normalized = file.replaceAll("\\", "/");
    return packages.some((name) =>
      normalized.includes(`node_modules/${name}/`),
    );
  };
  const offenders = Object.keys(bundled).filter(
    (file) => bundled[file].bytesInOutput > 0 && isExcluded(file),
  );
  if (offenders.length === 0) {
    return null;
  }
  const cameFrom = new Map([[entry, null]]);
  const queue = [entry];
  for (const file of queue) {
    if (offenders.includes(file)) {
      const chain = [];
      for (let step = file; step !== null; step = cameFrom.get(step)) {
        chain.unshift(step);
      }
      return chain;
    }
    for (const { path: imported } of inputs[file]?.imports ?? []) {
      if (!cameFrom.has(imported)) {
        cameFrom.set(imported, file);
        queue.push(imported);
      }
    }
  }
  // The bundle holds it but the graph does not lead to it (not expected).
  return [offenders[0]];
}

/**
 * Rows of the bundle size report (scripts/bundle-size.mjs) whose growth over
 * the tolerance fails the package job: what every note pays for when it opens
 * (the webview entry) and every window at activation (the extension host).
 * The other rows only warn, since a deliberate feature may add a lazy chunk.
 */
export const gatedBundleRows = ["webview entry (editor.js)", "extension host"];

/**
 * Rows that grew by more than `tolerance` (0.1 is 10%) over the baseline,
 * split into failures (`gatedBundleRows`) and warnings. Counts, and rows
 * without a baseline, are reported but never judged.
 * @param {Record<string, number>} current
 * @param {Record<string, number>} baseline
 * @param {number} tolerance
 */
export function bundleGrowth(current, baseline, tolerance) {
  const failures = [];
  const warnings = [];
  for (const [name, now] of Object.entries(current)) {
    const before = baseline[name];
    if (name.endsWith("(count)") || !before) {
      continue;
    }
    if (now > before * (1 + tolerance)) {
      const row = { name, before, now };
      (gatedBundleRows.includes(name) ? failures : warnings).push(row);
    }
  }
  return { failures, warnings };
}
