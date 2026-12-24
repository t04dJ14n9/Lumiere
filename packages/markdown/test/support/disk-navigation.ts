import Module, { createRequire } from "node:module";
import {
  mkdir,
  readFile,
  readdir,
  stat as fsStat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type * as HostNavigation from "../../src/host/navigation";
import type { Configuration } from "../../src/shared/configuration";
import { forgetModules } from "./module-cache";

/**
 * Load `host/navigation` against the test's own `vscode` fake. Each test
 * brings its own fake, so the host modules are loaded again for it.
 */
export function loadNavigation(vscode: unknown) {
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  forgetModules(require, "/src/host/", "/src/shared/");
  try {
    return require("../../src/host/navigation.ts") as typeof HostNavigation;
  } finally {
    loader._load = originalLoad;
  }
}

/** Settings that read as their defaults, with nothing to prepare. */
const defaultSettings = {
  get: (_key: string, fallback: unknown) => fallback,
  prepare: async () => {},
} as unknown as Configuration;

/**
 * The real navigation (`host/navigation.ts`, which resolves, makes and opens
 * notes) over a `vscode` fake whose file system is the real disk, so a test
 * can resolve and create links in a temporary vault.
 */
export function diskNavigation(
  options: {
    /** Settings, which read as their defaults when absent. */
    configuration?: Configuration;
    /** Told the path of each file system `stat`, to count the places asked. */
    onStat?: (fsPath: string) => void;
    /** Told each `vscode.commands.executeCommand` call, such as a reveal in the Explorer. */
    onCommand?: (command: string, ...args: unknown[]) => void;
    /** Report folders as folders; without it every path that exists reads as a file. */
    folders?: boolean;
    /** Unsaved text of the documents open in the editor, by URI. */
    open?: Readonly<Record<string, string>>;
    /** VS Code's display language. */
    language?: string;
    /** Told each warning and its buttons; answers with the button chosen. */
    onWarning?: (message: string, ...buttons: string[]) => string | undefined;
  } = {},
) {
  const {
    configuration = defaultSettings,
    onStat,
    onCommand,
    folders = false,
    open = {},
    language = "en",
    onWarning,
  } = options;
  class FileSystemError extends Error {
    constructor(
      message: string,
      readonly code: string,
    ) {
      super(message);
    }
  }
  function fileUri(fsPath: string) {
    const href = pathToFileURL(fsPath).href;
    const url = new URL(href);
    return {
      scheme: url.protocol.slice(0, -1),
      authority: url.host,
      path: decodeURIComponent(url.pathname),
      fsPath,
      toString: () => href,
      with({ path: next }: { path: string }) {
        // `next` is a URI path (/C:/... on Windows), not a file system path.
        const moved = new URL(href);
        moved.pathname = next;
        return fileUri(fileURLToPath(moved));
      },
    };
  }
  type Uri = ReturnType<typeof fileUri>;
  interface CreateOptions {
    ignoreIfExists?: boolean;
    contents?: Uint8Array;
  }
  class WorkspaceEdit {
    creates: { uri: Uri; options?: CreateOptions }[] = [];
    createFile(uri: Uri, options?: CreateOptions) {
      this.creates.push({ uri, ...(options ? { options } : {}) });
    }
  }
  const { createNavigation } = loadNavigation({
    Uri: {
      parse: (value: string) => fileUri(fileURLToPath(value)),
      joinPath: (base: Uri, ...parts: string[]) =>
        fileUri(join(base.fsPath, ...parts)),
    },
    WorkspaceEdit,
    FileSystemError,
    FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
    env: { appName: "Cursor", uriScheme: "vscode", language },
    window: {
      tabGroups: { activeTabGroup: { viewColumn: 1 } },
      async showWarningMessage(message: string, ...buttons: string[]) {
        return onWarning?.(message, ...buttons);
      },
    },
    workspace: {
      getConfiguration: () => ({ get: () => "on" }),
      textDocuments: Object.entries(open).map(([uri, text]) => ({
        uri: { toString: () => uri },
        getText: () => text,
      })),
      fs: {
        readFile: (uri: Uri) => readFile(uri.fsPath),
        // Only the names are read from a listing.
        readDirectory: async (uri: Uri) =>
          (await readdir(uri.fsPath)).map((name) => [name, 1]),
        async stat(uri: Uri) {
          onStat?.(uri.fsPath);
          try {
            const found = await fsStat(uri.fsPath);
            return { type: folders && found.isDirectory() ? 2 : 1 };
          } catch {
            throw new FileSystemError("missing", "FileNotFound");
          }
        },
      },
      async applyEdit(edit: WorkspaceEdit) {
        for (const { uri, options } of edit.creates) {
          await mkdir(join(uri.fsPath, ".."), { recursive: true });
          // As VS Code: with `ignoreIfExists` a file that is there is left be.
          await writeFile(uri.fsPath, options?.contents ?? "", {
            flag: options?.ignoreIfExists ? "wx" : "w",
          }).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "EEXIST") {
              throw error;
            }
          });
        }
        return true;
      },
    },
    commands: {
      async executeCommand(command: string, ...args: unknown[]) {
        onCommand?.(command, ...args);
      },
    },
  });
  return createNavigation(() => [], configuration);
}
