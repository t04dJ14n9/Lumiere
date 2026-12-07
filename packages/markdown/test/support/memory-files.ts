import type { HostWorkspace } from "../../src/shared/host";
import type { FileVersion } from "../../src/shared/workspace-files";

/**
 * An in-memory disk behind `HostWorkspace.read`, `watch` and the files that
 * `version` and `replace` need, for unit tests. Every write bumps a clock, so
 * a write between two `version` calls is always seen. `links` are symbolic
 * links: `authorize` refuses a path through one, as the host does when a link
 * leads out of the root. Node-free, like the rest of `test/support`.
 */
export function memoryFiles() {
  const files = new Map<string, { text: string; mtime: number }>();
  const folders = new Set<string>();
  const links = new Set<string>();
  const watchers = new Map<string, Set<() => void>>();
  const hooks: {
    /** Runs inside `replace`, before the rename. */
    beforeReplace?: (from: string, to: string) => void | Promise<void>;
    /** Runs inside `version`, before it looks. */
    beforeVersion?: (uri: string) => void | Promise<void>;
  } = {};
  let clock = 0;
  const notify = (uri: string) => {
    for (const listener of watchers.get(uri) ?? []) {
      listener();
    }
  };
  const put = (uri: string, text: string) => {
    files.set(uri, { text, mtime: ++clock });
    notify(uri);
  };
  const missing = () =>
    Object.assign(new Error("Missing"), { code: "FileNotFound" });

  const workspace: Partial<HostWorkspace> = {
    async read(uri) {
      const file = files.get(uri);
      if (!file) {
        throw missing();
      }
      return new TextEncoder().encode(file.text);
    },
    watch(uri, listener) {
      const listeners = watchers.get(uri) ?? new Set<() => void>();
      watchers.set(uri, listeners);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    files: {
      async authorize(root, uri) {
        const inside = uri === root || uri.startsWith(`${root}/`);
        const linked = [...links].some(
          (link) => uri === link || uri.startsWith(`${link}/`),
        );
        if (!inside || linked) {
          throw new Error("Path escapes the vault through a symlink");
        }
      },
      readText: async () => {
        throw new Error("readText hides errors and must not be used");
      },
      async writeText(uri, text) {
        put(uri, text);
      },
      async createText(uri, text) {
        if (files.has(uri)) {
          return false;
        }
        put(uri, text);
        return true;
      },
      writeBytes: async () => {},
      createBytes: async () => true,
      list: async () => [],
      async mkdir(uri) {
        folders.add(uri);
      },
      copy: async () => {},
      move: async () => {},
      async version(uri): Promise<FileVersion | undefined> {
        await hooks.beforeVersion?.(uri);
        const file = files.get(uri);
        if (file) {
          const size = new TextEncoder().encode(file.text).length;
          return { mtime: file.mtime, size, symbolicLink: links.has(uri) };
        }
        const isFolder =
          folders.has(uri) ||
          [...files.keys()].some((path) => path.startsWith(`${uri}/`));
        if (isFolder) {
          return { mtime: 0, size: 0, symbolicLink: links.has(uri) };
        }
        return undefined;
      },
      async replace(from, to) {
        await hooks.beforeReplace?.(from, to);
        const file = files.get(from);
        if (!file) {
          throw missing();
        }
        files.delete(from);
        put(to, file.text);
      },
      async remove(uri) {
        files.delete(uri);
      },
      isSymbolicLink: async (uri) => links.has(uri),
      pickFile: async () => undefined,
    },
  };
  return {
    workspace,
    files,
    folders,
    links,
    watchers,
    hooks,
    /** Another program writes `uri`. */
    write: put,
    text: (uri: string) => files.get(uri)?.text,
  };
}
