import type { BaseContext, Plugin } from "@workshop/core";
import type { Manifest } from "../shared/manifest";
import type { ActiveEditor, HostSettings } from "../shared/host";
import { PluginSwitch } from "../shared/plugin-switch";

export interface WorkbenchEntry {
  manifest: Manifest;
  plugin: Plugin;
  config?: unknown;
}

export interface WorkbenchStartOptions {
  /** Plugins that start on the first `editor/ready`. */
  defer?: readonly string[];
  /**
   * Deferred plugins that also start when a PDF is in front, which no
   * `editor/ready` announces: a window that only reads PDFs has no VSCodian
   * editor. Only these start then; the other deferred plugins wait for a note.
   */
  startForPdf?: {
    names: readonly string[];
    editor: Pick<ActiveEditor, "pdf" | "onNoteChanged">;
  };
}

/**
 * Window-level plugins (views, status bar, quick switcher, link updates)
 * follow their `vscodian.markdown.plugins.<id>.enabled` setting and the
 * preset, like editor plugins follow theirs per panel.
 *
 * `defer` entries start on the first `editor/ready`, so activation and the
 * first note's ready handshake are not blocked by graph/marp/backlinks and
 * similar work.
 */
export function workbenchFeatures(
  root: BaseContext,
  settings: HostSettings,
  entries: readonly WorkbenchEntry[],
  options: WorkbenchStartOptions = {},
): void {
  const deferredNames = new Set(options.defer ?? []);
  const urgent = entries.filter(
    (entry) => !deferredNames.has(entry.plugin.name),
  );
  const deferred = entries.filter((entry) =>
    deferredNames.has(entry.plugin.name),
  );

  bindSwitch(root, settings, urgent);

  if (deferred.length === 0) {
    return;
  }

  const forPdf = new Set(options.startForPdf?.names);
  const startWithPdf = once(() =>
    bindSwitch(
      root,
      settings,
      deferred.filter((entry) => forPdf.has(entry.plugin.name)),
    ),
  );
  const startWithNote = once(() =>
    bindSwitch(
      root,
      settings,
      deferred.filter((entry) => !forPdf.has(entry.plugin.name)),
    ),
  );
  root.on("editor/ready", () => {
    startWithPdf();
    startWithNote();
  });
  if (options.startForPdf && forPdf.size > 0) {
    startOnPdf(root, options.startForPdf.editor, startWithPdf);
  }
}

function once(run: () => void): () => void {
  let isDone = false;
  return () => {
    if (!isDone) {
      isDone = true;
      run();
    }
  };
}

/**
 * Calls `start` when a PDF is in front or comes to the front, never inside
 * activation, which is timed and must not grow: a PDF already in front is
 * looked at once the plugins starting now are up and a turn has passed, and
 * the tab changes before then are left for that look.
 */
function startOnPdf(
  root: BaseContext,
  editor: Pick<ActiveEditor, "pdf" | "onNoteChanged">,
  start: () => void,
): void {
  let hasActivated = false;
  const check = () => {
    if (hasActivated && editor.pdf() !== undefined) {
      start();
    }
  };
  root.effect(() => editor.onNoteChanged(check));
  let timer: ReturnType<typeof setTimeout> | undefined;
  root.effect(() => () => clearTimeout(timer));
  void root.settled().then(() => {
    if (root.isLive) {
      timer = setTimeout(() => {
        hasActivated = true;
        check();
      }, 0);
    }
  });
}

function bindSwitch(
  root: BaseContext,
  settings: HostSettings,
  entries: readonly WorkbenchEntry[],
): void {
  if (entries.length === 0) {
    return;
  }
  const plugins = new PluginSwitch(root);
  const names = entries.map(({ plugin }) => plugin.name);
  const refresh = () => {
    void plugins.update(names, () => {
      if (settings.get<string>("preset", "obsidian") === "minimal") {
        return [];
      }
      return entries.filter(({ manifest }) =>
        settings.get(`plugins.${manifest.id}.enabled`, manifest.defaultEnabled),
      );
    });
  };
  root.effect(() => settings.onChange(refresh));
  root.on("editor/configure", refresh);
  refresh();
}
