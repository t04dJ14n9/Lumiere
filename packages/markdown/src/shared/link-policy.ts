import { t } from "@workshop/l10n";
import type { HostWorkspace, Navigation, NavigationIntent } from "./host";
import { relativeFilePath, walksSymbolicLink } from "./workspace-path";

/**
 * Split a link into its path and `#fragment` before the host resolves it.
 * Markdown destinations are percent-decoded once and rejected when the path
 * is ambiguous (`bad%`, an encoded slash). Wikilink paths are not
 * percent-encoded: a colon or a bare `%` is part of the name.
 */
export function linkParts(
  href: string,
  wiki = false,
): { path: string; fragment: string } {
  const clean = href.split("|")[0]!;
  const hash = clean.indexOf("#");
  const raw = hash < 0 ? clean : clean.slice(0, hash);
  const path = wiki ? raw : decodeURIComponent(raw);
  const fragment = hash < 0 ? "" : clean.slice(hash + 1);
  if (
    [...path].some((char) => char.charCodeAt(0) < 32 || char === "\\") ||
    (!wiki && /%2f|%5c/i.test(path))
  ) {
    throw new Error("Invalid link path");
  }
  return { path, fragment };
}
export function externalScheme(href: string): string | undefined {
  return /^([a-z][a-z\d+.-]*):/i.exec(href)?.[1]?.toLowerCase();
}

/**
 * Whether an editor's own URL asks it to open a file, a folder or a remote
 * workspace: `vscode://file/etc/passwd`, `cursor://vscode-remote/ssh-remote+x`.
 * The editor's URL handler takes those two first segments as "open this path"
 * for any path on disk. File targets require a separate containment check.
 * `productScheme` is the running editor's own scheme. Other apps' links (`figma://file/...`) are not editor links.
 */
function opensEditorPath(href: string, productScheme: string): boolean {
  // The handler sees the string as written; a tab or a space in it must not
  // hide the segment from this check.
  const compact = Array.from(href)
    .filter((char) => char.charCodeAt(0) > 32)
    .join("");
  const parts = /^([a-z][a-z\d+.-]*):\/*([^/?#]*)/i.exec(compact);
  if (!parts) {
    return false;
  }
  const scheme = parts[1]!.toLowerCase();
  if (scheme === "vscode-remote") {
    return true;
  }
  const isEditor =
    scheme === productScheme ||
    scheme.startsWith("vscode") ||
    scheme.startsWith("cursor");
  if (!isEditor) {
    return false;
  }
  let first = parts[2]!;
  try {
    first = decodeURIComponent(first);
  } catch {
    // An undecodable segment is compared as written.
  }
  const host = first.slice(first.lastIndexOf("@") + 1).split(":")[0]!;
  return ["file", "vscode-remote"].includes(host.toLowerCase());
}

/** Check the file the editor will open, excluding the optional line and column. */
async function workspaceFileLink(
  href: string,
  workspace: HostWorkspace,
): Promise<boolean> {
  const match = /^[a-z][a-z\d+.-]*:\/\/file(\/[^?#]*)/i.exec(href);
  if (!match) {
    return false;
  }
  const raw = match[1]!;
  if (/%(?:2f|5c)/i.test(raw)) {
    return false;
  }
  try {
    const path = decodeURIComponent(raw).replace(/:\d+(?::\d+)?$/, "");
    if (
      path.startsWith("//") ||
      path.includes("\\") ||
      [...path].some((char) => char.charCodeAt(0) < 32)
    ) {
      return false;
    }
    const uri = "file://" + path.split("/").map(encodeURIComponent).join("/");
    for (const root of workspace.folders()) {
      // VS Code serializes a Windows drive letter in lower case.
      const folder = normalizeDrive(root);
      const target = normalizeDrive(uri);
      if (folder.replace(/\/$/, "") === target.replace(/\/$/, "")) {
        return true;
      }
      const relative = relativeFilePath(target, folder);
      if (relative !== undefined) {
        return workspace.realContains
          ? await workspace.realContains(root, uri)
          : !(await walksSymbolicLink(relative, root, (file) =>
              workspace.files.isSymbolicLink(file),
            ));
      }
    }
  } catch {
    // Malformed escapes or a path the host could not resolve.
  }
  return false;
}

function normalizeDrive(uri: string): string {
  return uri.replace(
    /^file:\/\/\/([a-z])(?::|%3a)(?=\/|$)/i,
    (_, drive: string) => "file:///" + drive.toLowerCase() + "%3A",
  );
}

export async function openExternal(
  navigation: Navigation,
  link: { scheme: string; href: string; workspace: HostWorkspace },
  intent?: NavigationIntent,
): Promise<boolean> {
  const { scheme, href } = link;
  if (
    ["javascript", "data", "command", "file"].includes(scheme) ||
    (!link.workspace.isTrusted() &&
      opensEditorPath(href, navigation.scheme) &&
      (scheme === "vscode-remote" ||
        !(await workspaceFileLink(href, link.workspace))))
  ) {
    throw new Error("Unsafe link scheme");
  }
  // The editor's own links (`vscode://extension.id/...`) reach other
  // extensions' URI handlers: they open without asking only where the
  // reader trusts the workspace the note came from.
  const isWebOrMail = ["http", "https", "mailto"].includes(scheme);
  const isOwnApp = scheme === navigation.scheme && link.workspace.isTrusted();
  if (
    !isWebOrMail &&
    !isOwnApp &&
    !(await navigation.confirm(t("Open {0} application link?", scheme)))
  ) {
    return false;
  }
  if (intent?.token.cancelled) {
    return false;
  }
  return navigation.external(href);
}
