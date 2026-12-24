import type { Context } from "@workshop/core";
import type { SourceRead } from "../../attachments";
import { relativeFilePath } from "../../shared/workspace-path";

type Services = Pick<Context, "workspace" | "vaults">;

/**
 * The `readFile` for a `file:` source that the note's page named. The page is
 * untrusted, so it may read only inside a workspace folder or the note's
 * vault, with symbolic links resolved: a link there could lead anywhere on
 * the disk. The check is made here rather than left to the host's own `read`,
 * which VS Code's does not contain.
 */
export function containedReader(
  services: Services,
  noteUri: string,
): SourceRead {
  return async (uri) => {
    try {
      const root = await containingRoot(services, noteUri, uri);
      if (!root || !(await services.workspace.realContains(root, uri))) {
        return undefined;
      }
      return await services.workspace.read(uri);
    } catch {
      // A file that is not there, or that the host refuses.
      return undefined;
    }
  };
}

/** The workspace folder or vault root that holds `uri` as written. */
async function containingRoot(
  { workspace, vaults }: Services,
  noteUri: string,
  uri: string,
): Promise<string | undefined> {
  // An encoded slash could name a different file to the host than to this check.
  if (/%(?:2f|5c)/iu.test(uri)) {
    return undefined;
  }
  const vault = await vaults.locate(noteUri);
  const roots = [
    ...workspace.folders(),
    ...(vault ? [vault.vault.index.root] : []),
  ];
  return roots.find((root) => relativeFilePath(uri, root) !== undefined);
}
