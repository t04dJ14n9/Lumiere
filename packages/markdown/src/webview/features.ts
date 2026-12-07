import type {} from "../plugins/editor/api";
import type {} from "../plugins/render/api";
import type { BaseContext, Infer, Logger, Plugin } from "@workshop/core";
import type { featureSettings } from "../shared/features";
import { PluginSwitch, type WantedPlugin } from "../shared/plugin-switch";
import {
  features as editorFeatures,
  workbenchFeatures,
} from "../plugins/catalog";
import {
  CHROME_FEATURE_IDS,
  PAINT_FEATURE_IDS,
  RENDER_AFFECTING_FEATURE_IDS,
} from "../shared/first-view";
import type { Manifest } from "../shared/manifest";

type FeatureSettings = Infer<typeof featureSettings>;

/**
 * Every feature with a webview half: the editor features, and the few
 * window-level ones that report from the note (Markdown Outline follows
 * its scrolling).
 */
const features: readonly Manifest[] = [
  ...editorFeatures,
  ...workbenchFeatures.filter((manifest) =>
    manifest.surfaces.includes("webview"),
  ),
];

/**
 * Dynamic loaders for every catalog feature that has a webview half. Keeps the
 * editor entry free of Vim, MathJax wiring, Mermaid registration, online-video
 * parsers and other feature modules until they are enabled.
 */
const WEBVIEW_LOADERS: Record<string, () => Promise<Plugin<unknown>>> = {
  autoPair: () =>
    import("../plugins/autoPair/webview").then((m) => m.autoPairWebview),
  callouts: () =>
    import("../plugins/callouts/webview").then((m) => m.calloutsWebview),
  codeBlocks: () =>
    import("../plugins/codeBlocks/webview").then((m) => m.codeBlocksWebview),
  agentBridge: () =>
    import("../plugins/agentBridge/webview").then((m) => m.agentBridgeWebview),
  cursorBridge: () =>
    import("../plugins/cursorBridge/webview").then(
      (m) => m.cursorBridgeWebview,
    ),
  diagrams: () =>
    import("../plugins/diagrams/webview").then((m) => m.diagramsWebview),
  embeds: () =>
    import("../plugins/embeds/webview").then((m) => m.embedsWebview),
  folding: () =>
    import("../plugins/folding/webview").then((m) => m.foldingWebview),
  footnotes: () =>
    import("../plugins/footnotes/webview").then((m) => m.footnotesWebview),
  formatting: () =>
    import("../plugins/formatting/webview").then((m) => m.formattingWebview),
  gitGutter: () =>
    import("../plugins/gitGutter/webview").then((m) => m.gitGutterWebview),
  gitInline: () =>
    import("../plugins/gitInline/webview").then((m) => m.gitInlineWebview),
  gitBlame: () =>
    import("../plugins/gitBlame/webview").then((m) => m.gitBlameWebview),
  indentGuides: () =>
    import("../plugins/indentGuides/webview").then(
      (m) => m.indentGuidesWebview,
    ),
  stickyScroll: () =>
    import("../plugins/stickyScroll/webview").then(
      (m) => m.stickyScrollWebview,
    ),
  scrollAxisLock: () =>
    import("../plugins/scrollAxisLock/webview").then(
      (m) => m.scrollAxisLockWebview,
    ),
  inlineTitle: () =>
    import("../plugins/inlineTitle/webview").then((m) => m.inlineTitleWebview),
  lineNumbers: () =>
    import("../plugins/lineNumbers/webview").then((m) => m.lineNumbersWebview),
  links: () => import("../plugins/links/webview").then((m) => m.linksWebview),
  lookUp: () =>
    import("../plugins/lookUp/webview").then((m) => m.lookUpWebview),
  math: () => import("../plugins/math/webview").then((m) => m.mathWebview),
  outline: () =>
    import("../plugins/outline/webview").then((m) => m.outlineWebview),
  onlineVideos: () =>
    import("../plugins/onlineVideos/webview").then(
      (m) => m.onlineVideosWebview,
    ),
  pagePreview: () =>
    import("../plugins/pagePreview/webview").then((m) => m.pagePreviewWebview),
  pasteHtml: () =>
    import("../plugins/pasteHtml/webview").then((m) => m.pasteHtmlWebview),
  attachments: () =>
    import("../plugins/attachments/webview").then((m) => m.attachmentsWebview),
  properties: () =>
    import("../plugins/properties/webview").then((m) => m.propertiesWebview),
  search: () =>
    import("../plugins/search/webview").then((m) => m.searchWebview),
  smartLists: () =>
    import("../plugins/smartLists/webview").then((m) => m.smartListsWebview),
  spellcheck: () =>
    import("../plugins/spellcheck/webview").then((m) => m.spellcheckWebview),
  suggest: () =>
    import("../plugins/suggest/webview").then((m) => m.suggestWebview),
  tables: () =>
    import("../plugins/tables/webview").then((m) => m.tablesWebview),
  tags: () => import("../plugins/tags/webview").then((m) => m.tagsWebview),
  tasks: () => import("../plugins/tasks/webview").then((m) => m.tasksWebview),
  vim: () => import("../plugins/vim/webview").then((m) => m.vimWebview),
};

const loaded = new Map<string, Plugin<unknown>>();

async function loadWebviewPlugin(
  id: string,
): Promise<Plugin<unknown> | undefined> {
  const cached = loaded.get(id);
  if (cached) {
    return cached;
  }
  const loader = WEBVIEW_LOADERS[id];
  if (!loader) {
    return undefined;
  }
  const plugin = await loader();
  loaded.set(id, plugin);
  return plugin;
}

type LoadPlugin = (id: string) => Promise<Plugin<unknown> | undefined>;

/**
 * Load each feature's chunk, by id. One that fails to load (a dropped
 * request, a missing file) is reported and left out: the others still run.
 */
async function loadEach(
  ids: readonly string[],
  load: LoadPlugin,
  logger: Logger,
): Promise<ReadonlyMap<string, Plugin<unknown>>> {
  const results = await Promise.allSettled(ids.map((id) => load(id)));
  const plugins = new Map<string, Plugin<unknown>>();
  results.forEach((result, index) => {
    const id = ids[index]!;
    if (result.status === "rejected") {
      logger.error(`The ${id} feature could not be loaded`, result.reason);
    } else if (result.value) {
      plugins.set(id, result.value);
    }
  });
  return plugins;
}

/** Fetch chunks ahead of use; the feature switch reports any that fail. */
function preload(ids: readonly string[]): Promise<void> {
  return Promise.allSettled(ids.map((id) => loadWebviewPlugin(id))).then(
    () => undefined,
  );
}

const WEBVIEW_FEATURE_IDS = features
  .filter((manifest) => manifest.surfaces.includes("webview"))
  .map((manifest) => manifest.id);

const CHROME_MANAGED_IDS = WEBVIEW_FEATURE_IDS.filter((id) =>
  CHROME_FEATURE_IDS.has(id),
);

const PAINT_MANAGED_IDS = WEBVIEW_FEATURE_IDS.filter((id) =>
  PAINT_FEATURE_IDS.has(id),
);

export type FeaturePhase = "chrome" | "paint" | "all";

/**
 * Ids whose chunks are worth fetching during the settle window. Without a
 * frontmatter fence the Properties sheet is left out: it drags in the YAML
 * runtime and markdown-it, and there is no sheet to paint on the first frame.
 */
export function chromePreloadIds(withProperties: boolean): readonly string[] {
  return withProperties
    ? [...CHROME_FEATURE_IDS]
    : [...CHROME_FEATURE_IDS].filter((id) => id !== "properties");
}

/**
 * The settings a phase applies. A note without a frontmatter fence turns the
 * Properties sheet on only in the "all" phase: its chunks are not hinted for
 * such a note, and the first view's features (Smart Lists' Enter among them)
 * must not wait for their download.
 */
export function phaseSettings(
  settings: FeatureSettings,
  phase: FeaturePhase,
  hasFrontmatter: boolean,
): FeatureSettings {
  if (phase === "all" || hasFrontmatter) {
    return settings;
  }
  return {
    ...settings,
    properties: { enabled: false, config: settings.properties?.config ?? {} },
  };
}

/**
 * Chrome chunks for the settle window. The line-number gutter is small
 * geometry needed on the first frame. The Properties sheet pulls the YAML
 * runtime and markdown-it (~490 KB) with it; only a note with a frontmatter
 * fence needs that graph before first paint. For every other note the chrome
 * configure fetches Properties after `mw:first-paint`, so those chunks cannot
 * compete with the entry's static graph for the resource loader.
 */
export function preloadChromeFeatures(withProperties: boolean): Promise<void> {
  return preload(chromePreloadIds(withProperties));
}

/**
 * First-screen structure beyond chrome (tags, tables, callouts, …). Does not
 * include chrome ids so a pending tables download cannot gate Properties /
 * lineNumbers.
 */
export function preloadPaintFeatures(
  settings: FeatureSettings = {},
  defaults = true,
): Promise<void> {
  const structure = features.filter(
    (manifest) =>
      PAINT_FEATURE_IDS.has(manifest.id) &&
      !CHROME_FEATURE_IDS.has(manifest.id) &&
      (settings[manifest.id]?.enabled ?? (defaults && manifest.defaultEnabled)),
  );
  return preload(structure.map((manifest) => manifest.id));
}

/**
 * The webview's feature switch: runs the features `settings` turns on (or,
 * with `defaults`, those on by default), each with its parsed configuration.
 * Feature modules load in parallel the first time they are wanted.
 *
 * `phase: "chrome"` starts Properties + lineNumbers and must not wait on
 * tags or tables/callouts chunk download. `phase: "paint"` adds the rest of
 * the first-screen structure (and does not stop deferred ones that are not
 * loaded yet). `phase: "all"` (default) applies the full wanted set — used
 * after first paint and on settings changes.
 */
export function featureController(
  root: BaseContext,
  load: LoadPlugin = loadWebviewPlugin,
) {
  const switches = new PluginSwitch(root);
  // Serialize load + switch so overlapping configure calls cannot apply an
  // older wanted set after a newer one finished loading. Do not root.track
  // this queue: it awaits settled(), which would deadlock on itself.
  let updates = Promise.resolve();
  let hasMountedRenderFeatures = false;
  return (
    settings: FeatureSettings,
    defaults = false,
    phase: FeaturePhase = "all",
  ): Promise<void> => {
    const run = async () => {
      const wantedManifests = selectPhaseManifests(settings, defaults, phase);
      const plugins = await loadEach(
        wantedManifests.map((manifest) => manifest.id),
        load,
        root.logger,
      );
      const managed = managedIdsForPhase(phase);
      const hadRenderedBlocks = hasMountedRenderFeatures || phase === "all";
      const applySwitch = async () => {
        const changed = await switches.update(managed, () =>
          wantedPlugins(wantedManifests, settings, plugins),
        );
        await root.settled();
        return changed;
      };
      const affected = await ((root.bail(
        "editor/batchExtensions",
        applySwitch,
      ) as Promise<ReadonlySet<string>> | undefined) ?? applySwitch());
      if (touchesRenderFeatures(affected)) {
        hasMountedRenderFeatures = true;
        if (hadRenderedBlocks) {
          root.emit("render/changed");
        }
      }
    };
    const next = updates.catch(() => {}).then(run);
    updates = next;
    return next;
  };
}

function selectPhaseManifests(
  settings: FeatureSettings,
  defaults: boolean,
  phase: FeaturePhase,
): Manifest[] {
  return features.filter((manifest) => {
    if (!manifest.surfaces.includes("webview")) {
      return false;
    }
    if (phase === "chrome" && !CHROME_FEATURE_IDS.has(manifest.id)) {
      return false;
    }
    if (phase === "paint" && !PAINT_FEATURE_IDS.has(manifest.id)) {
      return false;
    }
    const setting = settings[manifest.id];
    return setting?.enabled ?? (defaults && manifest.defaultEnabled);
  });
}

function managedIdsForPhase(phase: FeaturePhase): readonly string[] {
  if (phase === "chrome") {
    return CHROME_MANAGED_IDS;
  }
  if (phase === "paint") {
    return PAINT_MANAGED_IDS;
  }
  return WEBVIEW_FEATURE_IDS;
}

function touchesRenderFeatures(affected: ReadonlySet<string>): boolean {
  for (const id of affected) {
    if (RENDER_AFFECTING_FEATURE_IDS.has(id)) {
      return true;
    }
  }
  return false;
}

function wantedPlugins(
  manifests: readonly Manifest[],
  settings: FeatureSettings,
  plugins: ReadonlyMap<string, Plugin<unknown>>,
): WantedPlugin[] {
  return manifests.flatMap((manifest) => {
    const plugin = plugins.get(manifest.id);
    if (!plugin) {
      return [];
    }
    const setting = settings[manifest.id];
    const config = manifest.config?.parse(setting?.config ?? {}) ?? {};
    return [{ plugin, config, signature: JSON.stringify(config) }];
  });
}
