import type { Context, Plugin } from "@workshop/core";
import { RecentlyUsed } from "../../shared/recently-used";
import {
  folderOf,
  splitLinktext,
  type LinkSyntax,
} from "../../shared/vault-path";
import type { BaseEntries, BaseNoteEntry, Resource } from "./api";
import type { FileScope } from "../../markdown/bases/file-scope";
import { decodeFiles } from "./base-file-columns";
import { protocol } from "./protocol";
import { PageBaseSnapshot } from "./page-base-snapshot";

const RESOURCE_CACHE_LIMIT = 256;

function isCacheableResource(resource: Resource): boolean {
  return resource.kind !== "note" && resource.kind !== "base";
}

function makeResourceKey(
  target: string,
  source?: string,
  syntax?: LinkSyntax,
): string {
  return `${syntax ?? "markdown"}\0${source ?? ""}\0${target}`;
}

export const resourcesWebview: Plugin = {
  name: "resources",
  inject: { required: ["rpc"] },
  provides: ["resources"],
  apply(ctx) {
    const cache = new RecentlyUsed<string, Resource>(RESOURCE_CACHE_LIMIT);
    const loads = sharedLoads(ctx);
    const forget = () => {
      cache.clear();
      loads.clear();
    };

    ctx.effect(() => forget);
    // Each URL carries the file's mtime when it was resolved (`?v=`), so a
    // rewritten file needs resolving again to show.
    ctx.on("resources/changed", forget);
    // Nothing that failed was cached, so there is nothing to drop.
    ctx.effect(() =>
      ctx.rpc.on(protocol, "found", () => ctx.emit("resources/found")),
    );
    // A changed image has a new `?v=` mtime: what was resolved is stale.
    ctx.effect(() =>
      ctx.rpc.on(protocol, "changed", ({ sources }) => {
        forget();
        ctx.emit("resources/modified", sources);
      }),
    );

    ctx.provide("resources", {
      peek: (target, source, syntax) =>
        cache.get(makeResourceKey(target, source, syntax)),
      bases: (source) => loads.bases(source),
      baseFiles: (scope) => loads.baseFiles(scope),
      picture: async (target, note) => {
        // A link is found from its note's folder: the rows of a folder that
        // name one picture share what was found.
        const key = `picture\0${folderOf(note)}\0${target}`;
        const picture =
          cache.get(key) ?? (await loads.picture(key, { target, note }));
        cache.set(key, picture);
        return picture;
      },
      load: async (target, source, syntax) => {
        const key = makeResourceKey(target, source, syntax);
        const cached = cache.get(key);
        if (cached !== undefined) {
          return cached;
        }
        const resolved = await loads.load(target, source, syntax);
        if (isCacheableResource(resolved)) {
          cache.set(key, resolved);
        }
        return resolved;
      },
    });
  },
};

/**
 * Loads of the same file share one request while it runs: twenty
 * `![[Big#Section]]` embeds ask for Big's text once. The host answers by
 * the link's file, whatever its heading or block, and the embed picks its
 * section from the text.
 */
function sharedLoads(ctx: Context) {
  const running = new Map<string, Promise<Resource>>();
  // Every base embed of this panel shares one copy of the vault snapshot.
  const bases = new PageBaseSnapshot();
  const baseLoads = new Map<string, Promise<BaseEntries>>();
  const files = new PageBaseSnapshot();
  const fileLoads = new Map<string, Promise<BaseNoteEntry[]>>();
  const pictures = new Map<string, Promise<Resource>>();
  return {
    picture(key: string, params: { target: string; note: string }) {
      return shareWhileRunning(pictures, key, () =>
        ctx.rpc.call(protocol, "picture", params),
      );
    },
    load(target: string, source?: string, syntax?: LinkSyntax) {
      const key = makeResourceKey(splitLinktext(target).path, source, syntax);
      return shareWhileRunning(running, key, () => {
        const snapshot = bases.have;
        return ctx.rpc
          .call(protocol, "load", {
            target,
            ...(source === undefined ? {} : { source }),
            ...(syntax === undefined ? {} : { syntax }),
            ...(snapshot === undefined ? {} : { snapshot }),
          })
          .then((resource) => bases.take(resource));
      });
    },
    /**
     * The snapshot for a note's `base` blocks: its blocks share one request
     * while it runs, and the page's copy of the snapshot with `.base` embeds.
     */
    bases(source?: string): Promise<BaseEntries> {
      return shareWhileRunning(baseLoads, source ?? "", () => {
        const snapshot = bases.have;
        return ctx.rpc
          .call(protocol, "bases", {
            ...(source === undefined ? {} : { source }),
            ...(snapshot === undefined ? {} : { snapshot }),
          })
          .then(({ thisEntry, ...reply }) => ({
            entries: bases.entriesAfter(reply),
            ...(thisEntry && { thisEntry }),
          }));
      });
    },
    /** The page's copy of the files that are not notes, brought up to date. */
    baseFiles(scope: FileScope): Promise<BaseNoteEntry[]> {
      return shareWhileRunning(fileLoads, JSON.stringify(scope), () => {
        const snapshot = files.have;
        return ctx.rpc
          .call(protocol, "baseFiles", {
            scope,
            ...(snapshot === undefined ? {} : { snapshot }),
          })
          .then((reply) => files.entriesAfter(decodeFiles(reply)));
      });
    },
    /** A file changed: a load already running may answer its old version. */
    clear: () => {
      running.clear();
      baseLoads.clear();
      fileLoads.clear();
      pictures.clear();
    },
  };
}

/** The load running for `key`, or a new one `start` begins, kept while it runs. */
function shareWhileRunning<T>(
  running: Map<string, Promise<T>>,
  key: string,
  start: () => Promise<T>,
): Promise<T> {
  const shared = running.get(key);
  if (shared) {
    return shared;
  }
  const load = start();
  running.set(key, load);
  const settle = () => {
    if (running.get(key) === load) {
      running.delete(key);
    }
  };
  load.then(settle, settle);
  return load;
}
