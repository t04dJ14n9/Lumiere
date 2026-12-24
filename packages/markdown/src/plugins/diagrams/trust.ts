/** Restricted Mode's Allow, and the prefix of a trusted workspace's. */
export const MERMAID_TRUST_KEY = "vscodian.mermaid-vault-trust";

export interface MermaidTrust {
  isTrusted(): boolean;
  allow(): void;
}

export interface MermaidTrustOptions {
  workspaceTrusted: boolean;
  workspace: string;
  documentUri?: string;
  storage?: Pick<Storage, "getItem" | "setItem"> | undefined;
}

/**
 * Webview localStorage mirror of Obsidian's loadLocalStorage/saveLocalStorage.
 * Restricted Mode has one Allow for every note. A trusted workspace has one per
 * workspace, or per note outside any; with neither, Allow lasts for the panel.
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
  const scopedKey = scope ? `${MERMAID_TRUST_KEY}:${scope}` : undefined;
  const key = workspaceTrusted ? scopedKey : MERMAID_TRUST_KEY;
  let memory = false;
  return {
    isTrusted() {
      if (memory) {
        return true;
      }
      try {
        return key !== undefined && storage?.getItem(key) === "1";
      } catch {
        return false;
      }
    },
    allow() {
      memory = true;
      try {
        if (key !== undefined) {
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
