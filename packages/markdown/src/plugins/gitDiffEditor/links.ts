import type { HostServices } from "../../shared/host";
import { isInternalDiffLink } from "../../shared/diff-panel-protocol";
import { linkParts } from "../../shared/link-policy";
import { workspaceFolderOf } from "../../shared/workspace-path";

/** The host supplies the compared side; the page can only name a destination. */
export async function openDiffLink(
  {
    navigation,
    workspace,
    git,
  }: Pick<HostServices, "navigation" | "workspace" | "git">,
  sideUri: string,
  { href, wiki }: { href: string; wiki: boolean },
): Promise<void> {
  if (!isInternalDiffLink(href, wiki)) {
    return;
  }
  const { source } = git.sourceOf(sideUri);
  const root =
    workspaceFolderOf(workspace.folders(), source) ||
    source.slice(0, source.lastIndexOf("/"));
  const { path, fragment } = linkParts(href, wiki);
  const target = await navigation.resolve({
    root,
    source,
    path,
    create: false,
    folderNote: "",
  });
  if (target) {
    await navigation.open(root, target, fragment, "tab");
  }
}
