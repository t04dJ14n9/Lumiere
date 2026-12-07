/** Legacy global Allow and the prefix for scoped choices in trusted workspaces. */
export const MERMAID_TRUST_KEY = "lumiere.mermaid-vault-trust";

export interface MermaidTrust {
  isTrusted(): boolean;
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
 * Restricted Mode retains the original global storage key.
 */
export function createMermaidTrust(
  {
    workspaceTrusted,
    workspace,
    documentUri,
    storage = defaultStorage(),
  }: MermaidTrustOptions = { workspaceTrusted: false, workspace: "" },
): MermaidTrust {
  const scope = workspace || (documentUri && `note:${documentUri}`);
  const key =
    workspaceTrusted && scope
      ? `${MERMAID_TRUST_KEY}:${scope}`
      : MERMAID_TRUST_KEY;
  let memory = false;
  return {
    isTrusted() {
      if (memory) {
        return true;
      }
      try {
        return (
          storage?.getItem(MERMAID_TRUST_KEY) === "1" ||
          storage?.getItem(key) === "1"
        );
      } catch {
        return false;
      }
    },
    allow() {
      memory = true;
      try {
        if (!workspaceTrusted || scope) {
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
