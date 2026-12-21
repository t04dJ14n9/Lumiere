import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import {
  linkCandidatePaths,
  linkLocation,
} from "../../../src/shared/link-location";
import { diskNavigation, loadNavigation } from "../../support/disk-navigation";

/**
 * A click on a Markdown link asks the file system about places in an order
 * (`linkLocation`: the vault root and the source note's folder, each joined to
 * the link), and opens the first that exists. The order is what a backlink, a
 * rename and a deletion must agree with, so it is pinned here against the
 * order navigation had before it took its candidates from the shared
 * `linkCandidatePaths`: the oracle below is that algorithm, written out.
 */

const FILES = [
  "Top.md",
  "twin.md",
  "rootonly.png",
  ".hidden.md",
  "..notes",
  "sub/N.md",
  "a/Note.md",
  "a/twin.md",
  "a/a-only.md",
  "a/a b.md",
  "a/..notes",
  "a/sub/N.md",
  "a/sub/Deep.md",
  "a/b/Source.md",
  "a/b/twin.md",
];

/** A note at the vault root, one folder down, two down, and two folders as a source. */
const SOURCES = [
  { name: "a root note", path: "Top.md" },
  { name: "a note one folder down", path: "a/Note.md" },
  { name: "a note two folders down", path: "a/b/Source.md" },
  { name: "the vault as a folder (Quick Switcher)", path: "", folder: true },
  { name: "a subfolder as a folder", path: "a/b", folder: true },
];

const LINKS = [
  "",
  "Note",
  "Note.md",
  "twin.md",
  "rootonly.png",
  "a-only.md",
  "a b.md",
  "missing.md",
  ".hidden.md",
  "..notes",
  "./twin.md",
  "./sub/N.md",
  "./../twin.md",
  "../twin.md",
  "../sub/N.md",
  "../../twin.md",
  "../../../x.md",
  "/twin.md",
  "/a/twin.md",
  "/../x.md",
  "/",
  "a/twin.md",
  "a/b/twin.md",
  "sub/N.md",
  "sub//N.md",
  "sub/../twin.md",
  "a/b/../twin.md",
  "sub/../../x.md",
  "twin.md/",
  "a/twin.md/",
  "./",
  ".",
  "..",
  "../",
];

/**
 * Links that name a file with a trailing slash (`twin.md/`). On POSIX the
 * file system answers ENOTDIR to the containment check (`contained`, which the
 * rewire did not touch); Windows answers differently, so these are compared
 * only where the oracle's answer is the file system's.
 */
const FILE_WITH_SLASH = ["twin.md/", "a/twin.md/"];

/** A path with `/` for every separator: the oracle and the click are compared in one spelling on every OS. */
function slashed(path: string): string {
  return path.replaceAll("\\", "/");
}

function onThisOs(link: string): boolean {
  return process.platform !== "win32" || !FILE_WITH_SLASH.includes(link);
}

/** What a click did: the places it asked about, and its file or the way it failed. */
interface Outcome {
  asked: string[];
  result: string | undefined;
  failure?: "escapes the vault" | "ENOTDIR";
}

/** A trailing slash on a file (`twin.md/`): the containment check fails on it before any `stat`. */
function isFileWithSlash(place: string): boolean {
  const named = slashed(place).slice(0, -1);
  return (
    slashed(place).endsWith("/") &&
    existsSync(named) &&
    !statSync(named).isDirectory()
  );
}

/**
 * The place a link names from the source folder. As in Obsidian (1.15.1:
 * `getFirstLinkpathDest("../x.md")` from a root note is `x.md`), a link that
 * starts with `./` or `../` drops a `..` above the vault root; any other join
 * is as navigation found it before the shared resolver.
 */
function sourcePlace(
  directory: string,
  sourceFolder: string,
  link: string,
  written: string,
): string {
  const place = join(sourceFolder, written);
  const inside = slashed(relative(directory, place));
  const climbs = link.startsWith("./") || link.startsWith("../");
  if (!climbs || !(inside === ".." || inside.startsWith("../"))) {
    return place;
  }
  const segments: string[] = [];
  for (const segment of slashed(relative(directory, sourceFolder))
    .concat("/", written)
    .split("/")) {
    if (segment === "..") {
      segments.pop();
    } else if (segment && segment !== ".") {
      segments.push(segment);
    }
  }
  return segments.length > 0
    ? join(directory, ...segments)
    : `${directory}${sep}`;
}

/** The places a click asks about, and what it opens, as navigation found them before the shared resolver. */
function clickOutcome(
  directory: string,
  source: { path: string; folder?: boolean },
  link: string,
): Outcome {
  const sourceFs = join(directory, source.path);
  const sourceFolder = source.folder ? sourceFs : dirname(sourceFs);
  const { relative: written, folders } = linkLocation(link);
  const places = link
    ? folders.map((folder) =>
        folder === "vault"
          ? join(directory, written)
          : sourcePlace(directory, sourceFolder, link, written),
      )
    : [source.folder ? `${sourceFs}/` : sourceFs];
  const asked: string[] = [];
  for (const place of new Set(places)) {
    const inside = slashed(relative(directory, place));
    if (inside === ".." || inside.startsWith("../")) {
      return { asked, result: undefined, failure: "escapes the vault" };
    }
    if (isFileWithSlash(place)) {
      return { asked, result: undefined, failure: "ENOTDIR" };
    }
    asked.push(slashed(place));
    if (existsSync(place)) {
      return { asked, result: pathToFileURL(place).href };
    }
  }
  return { asked, result: undefined };
}

async function observedOutcome(
  directory: string,
  source: { path: string; folder?: boolean },
  link: string,
): Promise<Outcome> {
  const asked: string[] = [];
  const navigation = diskNavigation({
    onStat: (fsPath) => asked.push(slashed(fsPath)),
  });
  const root = pathToFileURL(directory).href;
  const sourceHref = pathToFileURL(join(directory, source.path)).href;
  try {
    const result = await navigation.resolve({
      root,
      source: source.folder ? `${sourceHref}/` : sourceHref,
      path: link,
      create: false,
      folderNote: "",
      newNoteFolder: "",
    });
    return { asked, result };
  } catch (error) {
    const failure = /escapes the vault/.test(String(error))
      ? "escapes the vault"
      : "ENOTDIR";
    assert.match(String(error), failure === "ENOTDIR" ? /ENOTDIR/ : /escapes/);
    return { asked, result: undefined, failure };
  }
}

test("a click asks about the same places, in the same order, as before the shared resolver", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "mw-navigation-order-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const file of FILES) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), file);
  }
  let compared = 0;
  for (const source of SOURCES) {
    for (const link of LINKS.filter(onThisOs)) {
      assert.deepEqual(
        await observedOutcome(directory, source, link),
        clickOutcome(directory, source, link),
        `${source.name}, link ${JSON.stringify(link)}`,
      );
      compared++;
    }
  }
  assert.equal(compared, SOURCES.length * LINKS.filter(onThisOs).length);
});

test("a click opens the first of the shared resolver's candidates that exists", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "mw-navigation-shared-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const file of FILES) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), file);
  }
  for (const source of SOURCES) {
    const sourcePath = source.folder ? `${source.path}/` : source.path;
    for (const link of LINKS.filter((l) => l && !l.endsWith("/"))) {
      const candidates = linkCandidatePaths(link, sourcePath);
      const at = candidates.findIndex((path) =>
        existsSync(join(directory, path)),
      );
      const observed = await observedOutcome(directory, source, link);
      if (observed.failure) {
        // A place outside the vault is refused where the click reaches it.
        continue;
      }
      const label = `${source.name}, link ${JSON.stringify(link)}`;
      assert.deepEqual(
        observed.asked.map((place) => slashed(relative(directory, place))),
        at < 0 ? candidates : candidates.slice(0, at + 1),
        label,
      );
      assert.equal(
        observed.result,
        at < 0
          ? undefined
          : pathToFileURL(join(directory, candidates[at]!)).href,
        label,
      );
    }
  }
});

test("a vault whose paths have a drive letter (Windows) is resolved as POSIX URI paths, whatever the OS of the host", async () => {
  const exists = new Set([
    "/c:/Users/me/vault/twin.md",
    "/c:/Users/me/vault/a/Note.md",
  ]);
  class FileSystemError extends Error {
    constructor(
      message: string,
      readonly code: string,
    ) {
      super(message);
    }
  }
  const uriAt = (path: string) => ({
    scheme: "vscode-vfs",
    authority: "github",
    path,
    toString: () => `vscode-vfs://github${path}`,
  });
  type Uri = ReturnType<typeof uriAt>;
  const { createNavigation } = loadNavigation({
    Uri: {
      parse: (value: string) =>
        uriAt(decodeURIComponent(new URL(value).pathname)),
      joinPath: (base: Uri, ...parts: string[]) =>
        uriAt(posix.join(base.path, ...parts)),
    },
    FileSystemError,
    FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
    env: { appName: "Cursor", uriScheme: "vscode" },
    window: { tabGroups: { activeTabGroup: { viewColumn: 1 } } },
    workspace: {
      getConfiguration: () => ({ get: () => "on" }),
      fs: {
        async stat(uri: Uri) {
          if (exists.has(uri.path.replace(/\/$/u, ""))) {
            return { type: 1 };
          }
          throw new FileSystemError("missing", "FileNotFound");
        },
      },
    },
    commands: { async executeCommand() {} },
  });
  const navigation = createNavigation(() => [], {
    get: (_key: string, fallback: unknown) => fallback,
    prepare: async () => {},
  } as never);
  const resolve = (path: string) =>
    navigation.resolve({
      root: "vscode-vfs://github/c:/Users/me/vault",
      source: "vscode-vfs://github/c:/Users/me/vault/a/Note.md",
      path,
      create: false,
      folderNote: "",
      newNoteFolder: "",
    });
  const vault = "vscode-vfs://github/c:/Users/me/vault";
  // A bare name: the note's folder first, then the vault.
  assert.equal(await resolve("twin.md"), `${vault}/twin.md`);
  exists.add("/c:/Users/me/vault/a/twin.md");
  assert.equal(await resolve("twin.md"), `${vault}/a/twin.md`);
  assert.equal(await resolve("/twin.md"), `${vault}/twin.md`);
  assert.equal(await resolve("../twin.md"), `${vault}/twin.md`);
  // As in Obsidian, a `..` above the vault root is dropped from a `./` or
  // `../` link, however many folders up the drive it goes.
  assert.equal(await resolve("../../twin.md"), `${vault}/twin.md`);
  assert.equal(await resolve("../../../../../x.md"), undefined);
  // Any other way out of the vault is refused.
  await assert.rejects(resolve("/../twin.md"), /escapes the vault/u);
  await assert.rejects(resolve("sub/../../../x.md"), /escapes the vault/u);
});
