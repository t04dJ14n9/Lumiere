/**
 * Obsidian vault key `mermaid-vault-trust`: Allow persists across reloads.
 * The webview's storage is shared by every window of the application (VS Code
 * gives a custom editor one origin for all of them), so the choice is kept
 * under this key plus the workspace folder it was made in.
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
  storage?: Pick<Storage, "getItem" | "setItem"> | undefined;
}

/**
 * Webview localStorage mirror of Obsidian's loadLocalStorage/saveLocalStorage.
 * HTML labels are on only in a trusted workspace the reader allowed them in:
 * a choice made in another workspace, or before the workspace was trusted,
 * does not count.
 */
export function createMermaidTrust({
  workspaceTrusted,
  workspace,
  storage = defaultStorage(),
}: MermaidTrustOptions): MermaidTrust {
  const key = `${MERMAID_TRUST_KEY}:${workspace}`;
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
        return workspace !== "" && storage?.getItem(key) === "1";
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
        if (workspace) {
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
