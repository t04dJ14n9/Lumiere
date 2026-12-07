/**
 * Obsidian vault key `mermaid-vault-trust`: Allow persists across reloads.
 * The webview's storage is shared by every window of the application (VS Code
 * gives a custom editor one origin for all of them), so the choice is kept
 * under this key plus the workspace folder or standalone note URI.
 */
export const MERMAID_TRUST_KEY = "lumiere.mermaid-vault-trust";

export interface MermaidTrust {
  isTrusted(): boolean;
  /**
   * Whether Allow can be offered: only a trusted workspace may turn HTML
   * labels on. Left out, it can.
   */
  canAllow?(): boolean;
  allow(): void;
}

export interface MermaidTrustOptions {
  /** The workspace is trusted (VS Code's Restricted Mode is off). */
  workspaceTrusted: boolean;
  /** The workspace folder the note is in; "" outside every folder. */
  workspace: string;
  /** The note URI scopes Allow when there is no workspace folder. */
  documentUri?: string;
  storage?: Pick<Storage, "getItem" | "setItem"> | undefined;
}

/**
 * Webview localStorage mirror of Obsidian's loadLocalStorage/saveLocalStorage.
 * Workspace trust gates both reading and saving the choice.
 */
export function createMermaidTrust({
  workspaceTrusted,
  workspace,
  documentUri,
  storage = defaultStorage(),
}: MermaidTrustOptions): MermaidTrust {
  const scope = workspace || (documentUri && `note:${documentUri}`);
  const key = `${MERMAID_TRUST_KEY}:${scope}`;
  let memory = false;
  return {
    isTrusted() {
      if (!workspaceTrusted) {
        return false;
      }
      if (memory) {
        return true;
      }
      try {
        if (workspace && storage?.getItem(MERMAID_TRUST_KEY) === "1") {
          // The old choice named no folder. Bind it to the first trusted one.
          storage.setItem(key, "1");
          storage.setItem(MERMAID_TRUST_KEY, "0");
        }
        return Boolean(scope) && storage?.getItem(key) === "1";
      } catch {
        return false;
      }
    },
    canAllow: () => workspaceTrusted,
    allow() {
      if (!workspaceTrusted) {
        return;
      }
      memory = true;
      try {
        if (scope) {
          storage?.setItem(key, "1");
        }
      } catch {
        /* private mode / missing storage */
      }
    },
  };
}

function defaultStorage(): Pick<Storage, "getItem" | "setItem"> | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
