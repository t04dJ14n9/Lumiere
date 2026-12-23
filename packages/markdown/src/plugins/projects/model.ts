import type { VaultFile } from "../vault/api";

export interface Project {
  name: string;
  files: string[];
}

export interface ProjectMap {
  resources?: string;
  projects: Project[];
  archives: Project[];
}

const RESOURCE_MAP = "resources/moc.md";
const PROJECT_FILES = [
  "overview.md",
  "moc.md",
  "tasks.md",
  "todo.md",
  "log.md",
  "decisions.md",
  "facts.md",
];
const NAME_ORDER = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
});

/** One vault at a time. Keep paths relative to the index that supplied them. */
export function projectMap(
  files: readonly Pick<VaultFile, "path" | "excluded">[],
): ProjectMap {
  const result: ProjectMap = { projects: [], archives: [] };
  const folders = new Map<string, Set<string>>();
  for (const { path, excluded } of files) {
    if (excluded) {
      continue;
    }
    if (path === RESOURCE_MAP) {
      result.resources = path;
      continue;
    }
    const match = /^(?:projects|archives)\/[^./\\][^/\\]*\/([^/]+)$/.exec(path);
    if (!match?.[1] || !PROJECT_FILES.includes(match[1])) {
      continue;
    }
    const folder = path.slice(0, path.lastIndexOf("/"));
    const names = folders.get(folder) ?? new Set<string>();
    names.add(match[1]);
    folders.set(folder, names);
  }

  for (const [folder, names] of folders) {
    // A tasks.md alone is common outside a knowledge vault.
    if (
      !result.resources &&
      !names.has("overview.md") &&
      !names.has("moc.md")
    ) {
      continue;
    }
    const group = folder.startsWith("projects/")
      ? result.projects
      : result.archives;
    group.push({
      name: folder.slice(folder.indexOf("/") + 1),
      files: PROJECT_FILES.filter((file) => names.has(file)).map(
        (file) => folder + "/" + file,
      ),
    });
  }

  result.projects.sort(compareProjects);
  result.archives.sort(compareProjects);
  return result;
}

function compareProjects(a: Project, b: Project): number {
  return NAME_ORDER.compare(a.name, b.name) || a.name.localeCompare(b.name);
}
