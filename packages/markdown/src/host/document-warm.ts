import * as vscode from "vscode";
import {
  createDocumentWarmer,
  gateBackgroundWarm,
  warmMarkdownDocumentFor,
  type DocumentWarmHost,
} from "./document-warm-core";
import { markdownChangeUris } from "./document-warm-policy";

type DocumentWarmer = ReturnType<typeof createDocumentWarmer>;

export type { DocumentWarmHost } from "./document-warm-core";
export {
  createDocumentWarmer,
  warmMarkdownDocumentFor,
} from "./document-warm-core";

/** The slice of vscode.git API 1 used to find dirty Markdown notes. */
interface GitChange {
  readonly uri: vscode.Uri;
}
interface GitRepository {
  readonly rootUri: vscode.Uri;
  readonly state: {
    readonly workingTreeChanges: readonly GitChange[];
    readonly indexChanges: readonly GitChange[];
    readonly mergeChanges?: readonly GitChange[];
    readonly onDidChange: vscode.Event<void>;
  };
}
interface GitApi {
  readonly state: "uninitialized" | "initialized";
  readonly onDidChangeState: vscode.Event<"uninitialized" | "initialized">;
  readonly repositories: readonly GitRepository[];
  readonly onDidOpenRepository: vscode.Event<GitRepository>;
}
interface GitExtension {
  readonly enabled: boolean;
  getAPI(version: 1): GitApi;
}

function vscodeWarmHost(): DocumentWarmHost {
  return {
    appName: vscode.env.appName,
    warmMode(resourceUri) {
      return vscode.workspace
        .getConfiguration("vscodian.markdown", vscode.Uri.parse(resourceUri))
        .get<"auto" | "on" | "off">("editor.warmTextDocument", "auto");
    },
    openTextDocument(uri) {
      return Promise.resolve(
        vscode.workspace.openTextDocument(vscode.Uri.parse(uri)),
      ).then(() => undefined);
    },
    textDocumentUris() {
      return new Set(
        vscode.workspace.textDocuments.map((document) =>
          document.uri.toString(),
        ),
      );
    },
  };
}

const WARM_SETTING = "vscodian.markdown";

/**
 * Cursor: keep Markdown TextDocuments materialized so a custom editor open
 * does not hit Cursor's uninitialized-document assertion. Outside Cursor the
 * watcher and git sweep run only while some scope sets the setting to `on`
 * (see gateBackgroundWarm). Opens of a note always follow its own setting.
 */
export function registerDocumentWarm(): vscode.Disposable {
  const host = vscodeWarmHost();
  const { warm, warmOpenedDocument, warmGitChanges } =
    createDocumentWarmer(host);

  const stopBackground = gateBackgroundWarm({
    appName: host.appName,
    canWarmSomewhere: warmSomewhere,
    start: () => startBackgroundWarm(warm, warmGitChanges),
    onMayChange: (listener) => {
      const configuration = vscode.workspace.onDidChangeConfiguration(
        (event) => {
          if (
            event.affectsConfiguration(
              `${WARM_SETTING}.editor.warmTextDocument`,
            )
          ) {
            listener();
          }
        },
      );
      const folders = vscode.workspace.onDidChangeWorkspaceFolders(() =>
        listener(),
      );
      return () => {
        configuration.dispose();
        folders.dispose();
      };
    },
  });

  const subscriptions: vscode.Disposable[] = [
    { dispose: stopBackground },
    vscode.workspace.onDidOpenTextDocument((document) => {
      // Associations can transfer a built-in editor without our openWith path.
      warmOpenedDocument(document.uri.toString());
    }),
    vscode.workspace.onDidCreateFiles((event) => {
      for (const file of event.files) {
        warm(file.toString());
      }
    }),
  ];

  // The document that activates onLanguage:markdown may already be open.
  for (const document of vscode.workspace.textDocuments) {
    warmOpenedDocument(document.uri.toString());
  }

  return vscode.Disposable.from(...subscriptions);
}

/**
 * On for no resource, or for some workspace folder: the only scopes that can
 * warm in the background.
 */
function warmSomewhere(): boolean {
  // null, not undefined: VS Code reads it as "any resource" and warns about
  // an omitted scope for a resource-scoped setting.
  const scopes: (vscode.Uri | null)[] = [
    null,
    ...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri),
  ];
  return scopes.some(
    (scope) =>
      vscode.workspace
        .getConfiguration(WARM_SETTING, scope)
        .get<"auto" | "on" | "off">("editor.warmTextDocument", "auto") === "on",
  );
}

function startBackgroundWarm(
  warm: (uri: string) => void,
  warmGitChanges: DocumentWarmer["warmGitChanges"],
): () => void {
  const watcher =
    vscode.workspace.createFileSystemWatcher("**/*.{md,markdown}");
  const subscriptions: vscode.Disposable[] = [
    watcher,
    watcher.onDidCreate((uri) => warm(uri.toString())),
    watcher.onDidChange((uri) => warm(uri.toString())),
  ];
  const gitStop = watchGit(warmGitChanges);
  if (gitStop) {
    subscriptions.push({ dispose: gitStop });
  }
  return () => {
    for (const subscription of subscriptions) {
      subscription.dispose();
    }
  };
}

/**
 * Materialize the TextDocument before vscode.openWith to our editor. Obeys
 * the resource-scoped warm setting (including `off` and non-Cursor `auto`).
 */
export async function warmMarkdownDocument(uri: vscode.Uri): Promise<void> {
  await warmMarkdownDocumentFor(uri.toString(), vscodeWarmHost());
}

/**
 * Dirty and merge notes from every open repository, drained in batches; a
 * repository's next state change supersedes its sweep still in progress.
 */
function watchGit(
  warmGitChanges: (
    changeUris: Iterable<string>,
    live: () => boolean,
    source: string,
  ) => void,
): (() => void) | undefined {
  let live = true;
  const seen = new Set<GitRepository>();
  const subscriptions: vscode.Disposable[] = [];

  const sweep = (repository: GitRepository) => {
    const {
      workingTreeChanges,
      indexChanges,
      mergeChanges = [],
    } = repository.state;
    warmGitChanges(
      markdownChangeUris([workingTreeChanges, indexChanges, mergeChanges]),
      () => live,
      repository.rootUri.toString(),
    );
  };

  const attach = (repository: GitRepository) => {
    if (seen.has(repository)) {
      return;
    }
    seen.add(repository);
    subscriptions.push(repository.state.onDidChange(() => sweep(repository)));
    sweep(repository);
  };

  void loadGitApi().then((api) => {
    if (!live || !api) {
      return;
    }
    for (const repository of api.repositories) {
      attach(repository);
    }
    subscriptions.push(
      api.onDidOpenRepository((repository) => attach(repository)),
    );
  });

  return () => {
    live = false;
    for (const subscription of subscriptions) {
      subscription.dispose();
    }
  };
}

async function loadGitApi(): Promise<GitApi | undefined> {
  const extension = vscode.extensions.getExtension<GitExtension>("vscode.git");
  if (!extension) {
    return undefined;
  }
  const exports = extension.isActive
    ? extension.exports
    : await extension.activate();
  if (!exports?.enabled) {
    return undefined;
  }
  const api = exports.getAPI(1);
  if (api.state === "initialized") {
    return api;
  }
  await new Promise<void>((resolve) => {
    const listener = api.onDidChangeState((state) => {
      if (state === "initialized") {
        listener.dispose();
        resolve();
      }
    });
  });
  return api;
}
