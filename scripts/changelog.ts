// Changelog entries live one file per pull request until a release, so two
// pull requests never edit the same lines of a CHANGELOG.md:
//
//   changes/<branch>.md                  the extension's CHANGELOG.md
//   packages/<package>/changes/<branch>.md   that package's CHANGELOG.md
//
// `pnpm changelog X.Y.Z [--pre-release] [--date YYYY-MM-DD]` folds them,
// the last merged first as the changelogs list entries: into a new `## X.Y.Z (…)` section of
// CHANGELOG.md (with what is left under an old `## Unreleased`), and into
// the top section of each package's CHANGELOG.md. It deletes the files it
// folded and sets package.json's version.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export interface Fragment {
  readonly file: string;
  readonly text: string;
  /** When it reached the branch (seconds); an uncommitted one sorts last. */
  readonly added: number;
}

/** The entries of `fragments`, the last merged first, as the changelogs list them. */
function entries(fragments: readonly Fragment[]): string[] {
  return [...fragments]
    .sort((a, b) => b.added - a.added || a.file.localeCompare(b.file))
    .map((fragment) => fragment.text.trim())
    .filter((text) => text !== "");
}

/**
 * The extension's changelog with a new `heading` section on top: each
 * fragment's entries, then what was under `## Unreleased` (which goes).
 */
export function release(
  changelog: string,
  heading: string,
  fragments: readonly Fragment[],
): string {
  const lines = changelog.split("\n");
  const title = lines.findIndex((line) => line.startsWith("# "));
  let rest = lines.slice(title + 1);
  const unreleased = rest.findIndex((line) => line === "## Unreleased");
  const leftover: string[] = [];
  if (unreleased !== -1) {
    const next = rest.findIndex(
      (line, i) => i > unreleased && line.startsWith("## "),
    );
    const end = next === -1 ? rest.length : next;
    const body = rest
      .slice(unreleased + 1, end)
      .join("\n")
      .trim();
    if (body !== "") {
      leftover.push(body);
    }
    rest = [...rest.slice(0, unreleased), ...rest.slice(end)];
  }
  const body = [...entries(fragments), ...leftover];
  if (body.length === 0) {
    throw new Error(
      "Nothing to release: no changes/*.md and no ## Unreleased entries",
    );
  }
  const after = rest.join("\n").trim();
  return [
    ...lines.slice(0, title + 1),
    "",
    heading,
    "",
    body.join("\n"),
    "",
    after,
    "",
  ].join("\n");
}

/** A package's changelog with the fragments' entries on top of its first section. */
export function fold(
  changelog: string,
  fragments: readonly Fragment[],
): string {
  const body = entries(fragments);
  if (body.length === 0) {
    return changelog;
  }
  const lines = changelog.split("\n");
  const section = lines.findIndex((line) => line.startsWith("## "));
  if (section === -1) {
    throw new Error("The package changelog has no ## section to add to");
  }
  const after = lines
    .slice(section + 1)
    .join("\n")
    .trim();
  return [
    ...lines.slice(0, section + 1),
    "",
    // A package's changelog keeps a blank line between its entries.
    body.join("\n\n"),
    ...(after === "" ? [] : ["", after]),
    "",
  ].join("\n");
}

function fragmentsIn(root: string, dir: string): Fragment[] {
  const folder = join(root, dir);
  if (!existsSync(folder)) {
    return [];
  }
  return readdirSync(folder)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .map((name) => {
      const file = join(dir, name);
      const added = execFileSync(
        "git",
        ["log", "--diff-filter=A", "--format=%ct", "-1", "--", file],
        { cwd: root, encoding: "utf8" },
      ).trim();
      return {
        file,
        text: readFileSync(join(root, file), "utf8"),
        added: added === "" ? Number.MAX_SAFE_INTEGER : Number(added),
      };
    });
}

function main(): void {
  const args = process.argv.slice(2);
  const version = args.find((arg) => /^\d+\.\d+\.\d+$/.test(arg));
  const dateAt = args.indexOf("--date");
  const date =
    dateAt === -1 ? new Date().toISOString().slice(0, 10) : args[dateAt + 1];
  if (!version || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(
      "Usage: pnpm changelog X.Y.Z [--pre-release] [--date YYYY-MM-DD]",
    );
  }
  const channel = args.includes("--pre-release") ? "pre-release, " : "";
  const root = new URL("..", import.meta.url).pathname;
  const folded: Fragment[] = [];

  const own = fragmentsIn(root, "changes");
  const changelog = join(root, "CHANGELOG.md");
  writeFileSync(
    changelog,
    release(
      readFileSync(changelog, "utf8"),
      `## ${version} (${channel}${date})`,
      own,
    ),
  );
  folded.push(...own);

  for (const name of readdirSync(join(root, "packages"))) {
    const fragments = fragmentsIn(root, join("packages", name, "changes"));
    const file = join(root, "packages", name, "CHANGELOG.md");
    if (fragments.length > 0) {
      writeFileSync(file, fold(readFileSync(file, "utf8"), fragments));
      folded.push(...fragments);
    }
  }

  for (const fragment of folded) {
    rmSync(join(root, fragment.file));
  }
  const manifest = join(root, "package.json");
  writeFileSync(
    manifest,
    readFileSync(manifest, "utf8").replace(
      /^ {2}"version": "[^"]*",$/m,
      `  "version": "${version}",`,
    ),
  );
  console.log(`Folded ${folded.length} change files into ${version}.`);
}

if (process.argv[1]?.endsWith("changelog.ts")) {
  main();
}
