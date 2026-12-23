import { t } from "@workshop/l10n";
import type { TreeNode, TreeSource } from "../../shared/host";
import { nameOf } from "../../shared/vault-path";
import type { VaultIndex } from "../vault/api";
import { OPEN_COMMAND } from "./manifest";
import { projectMap, type Project } from "./model";

function label(path: string): string {
  switch (nameOf(path)) {
    case "overview.md":
      return t("Overview");
    case "moc.md":
      return t("Map");
    case "tasks.md":
      return t("Tasks");
    case "todo.md":
      return t("Todo");
    case "log.md":
      return t("Log");
    case "decisions.md":
      return t("Decisions");
    case "facts.md":
      return t("Facts");
    default:
      return nameOf(path);
  }
}

function vaultName(root: string): string {
  try {
    return decodeURIComponent(nameOf(root)) || root;
  } catch {
    return root;
  }
}

/** The open command takes a row id. Only the current tree can supply a file. */
export class ProjectsTree implements TreeSource {
  private readonly branches = new Map<string, TreeNode[]>();
  private readonly targets = new Map<
    string,
    { index: VaultIndex; path: string }
  >();
  private readonly versions = new Map<VaultIndex, number>();
  private rows: TreeNode[] = [];

  roots(): TreeNode[] {
    return this.rows;
  }
  children(node: TreeNode): TreeNode[] {
    return this.branches.get(node.id) ?? [];
  }

  target(id: unknown): string | undefined {
    const item = typeof id === "string" && this.targets.get(id);
    if (!item) {
      return undefined;
    }
    const file = item.index.file(item.path);
    return file?.excluded ? undefined : file?.uri;
  }

  /** Edits to a note's body do not change any of the paths in this view. */
  update(indexes: VaultIndex[]): boolean {
    if (
      this.versions.size === indexes.length &&
      indexes.every(
        (index) => this.versions.get(index) === index.versions.paths,
      )
    ) {
      return false;
    }
    this.versions.clear();
    this.branches.clear();
    this.targets.clear();
    const groups: TreeNode[] = [];
    for (const index of indexes) {
      this.versions.set(index, index.versions.paths);
      const children = this.vaultRows(index);
      if (children.length) {
        const id = index.root;
        this.branches.set(id, children);
        groups.push({
          id,
          label: vaultName(id),
          tooltip: id,
          icon: "root-folder",
          expanded: true,
        });
      }
    }
    this.rows = groups.length === 1 ? this.children(groups[0]!) : groups;
    return true;
  }

  private vaultRows(index: VaultIndex): TreeNode[] {
    const map = projectMap(index.files());
    const rows: TreeNode[] = [];
    if (map.resources) {
      rows.push(this.note(index, map.resources, t("Resources")));
    }
    rows.push(...map.projects.map((project) => this.project(index, project)));
    if (map.archives.length) {
      const id = JSON.stringify([index.root, "archives"]);
      this.branches.set(
        id,
        map.archives.map((project) => this.project(index, project)),
      );
      rows.push({ id, label: t("Archives"), icon: "archive", expanded: false });
    }
    return rows;
  }

  private project(index: VaultIndex, project: Project): TreeNode {
    const id = JSON.stringify([
      index.root,
      project.files[0]!.split("/")[0],
      project.name,
    ]);
    this.branches.set(
      id,
      project.files.map((path) => this.note(index, path, label(path))),
    );
    return { id, label: project.name, icon: "folder", expanded: false };
  }

  private note(index: VaultIndex, path: string, title: string): TreeNode {
    const id = JSON.stringify([index.root, path]);
    this.targets.set(id, { index, path });
    return {
      id,
      label: title,
      tooltip: path,
      icon: path.endsWith("/moc.md") ? "map" : "markdown",
      command: { id: OPEN_COMMAND, args: [id] },
    };
  }
}
