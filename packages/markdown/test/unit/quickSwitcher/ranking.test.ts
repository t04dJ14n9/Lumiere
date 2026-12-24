import test from "node:test";
import assert from "node:assert/strict";
import { switcherItems } from "../../../src/plugins/quickSwitcher/ranking";
import { memoryVaults } from "../views/fakes";

function vault() {
  const { index } = memoryVaults({
    "Project Plan.md": "---\naliases: [Roadmap]\n---\n[[Someday]]",
    "notes/Planning.md": "",
    "archive/Old plan.md": "",
    "Daily.md": "[[Someday]] [[someday]]",
    "image.png": "",
  });
  const mtimes: Record<string, number> = {
    "Daily.md": 3,
    "Project Plan.md": 2,
    "notes/Planning.md": 1,
  };
  index.replaceFiles(
    index.files().map((file) => ({
      ...file,
      mtime: mtimes[file.path] ?? 0,
      excluded: file.path.startsWith("archive/"),
    })),
  );
  return index;
}

const labels = (items: { label: string }[]) => items.map((item) => item.label);

test("an empty query lists notes by most recent change when none were opened", () => {
  assert.deepEqual(labels(switcherItems(vault(), "")), [
    "Daily",
    "Project Plan",
    "Planning",
  ]);
});

test("an empty query prefers recently opened notes over mtime", () => {
  const index = vault();
  const planning = index
    .files()
    .find((file) => file.path === "notes/Planning.md")!;
  const daily = index.files().find((file) => file.path === "Daily.md")!;
  assert.deepEqual(
    labels(switcherItems(index, "", { recent: [planning.uri, daily.uri] })),
    ["Planning", "Daily", "Project Plan"],
  );
  assert.deepEqual(
    labels(switcherItems(index, "", { recent: [planning.path] })),
    ["Planning", "Daily", "Project Plan"],
  );
});

test("an empty query lists recently opened attachments with the notes, as Obsidian does, and no others", () => {
  const index = vault();
  const image = index.files().find((file) => file.path === "image.png")!;
  assert.deepEqual(labels(switcherItems(index, "", { recent: [image.uri] })), [
    "image.png",
    "Daily",
    "Project Plan",
    "Planning",
  ]);
  assert.ok(!labels(switcherItems(index, "")).includes("image.png"));
});

test("prefix matches rank first, names above paths; aliases, not-created links and attachments are found; excluded files rank 10 lower", () => {
  assert.deepEqual(labels(switcherItems(vault(), "plan")), [
    "Planning",
    "Project Plan",
    "Old plan",
    "$(new-file) Create “plan”",
  ]);
  assert.deepEqual(labels(switcherItems(vault(), "image")), [
    "image.png",
    "$(new-file) Create “image”",
  ]);
  assert.deepEqual(labels(switcherItems(vault(), "road")), [
    "Roadmap",
    "$(new-file) Create “road”",
  ]);
  assert.equal(
    switcherItems(vault(), "roadmap")[0]!.description,
    "→ Project Plan",
  );
  assert.deepEqual(labels(switcherItems(vault(), "some")), [
    "Someday",
    "$(new-file) Create “some”",
  ]);
  assert.deepEqual(labels(switcherItems(vault(), "notes")), [
    "Planning",
    "$(new-file) Create “notes”",
  ]);
});

test("no create item when a note already has that name", () => {
  assert.deepEqual(labels(switcherItems(vault(), "daily")), ["Daily"]);
  assert.deepEqual(labels(switcherItems(vault(), "zzz")), [
    "$(new-file) Create “zzz”",
  ]);
});

test("files Obsidian cannot open are listed only when showUnsupportedFiles is on", () => {
  const { index } = memoryVaults({
    "Note.md": "",
    "data.csv": "",
    "photo.png": "",
    "docs/spec.docx": "",
  });
  const create = (name: string) => `$(new-file) Create “${name}”`;
  assert.deepEqual(labels(switcherItems(index, "data")), [create("data")]);
  assert.deepEqual(labels(switcherItems(index, "spec")), [create("spec")]);
  // Off is Obsidian's default: notes and the attachments it opens.
  assert.deepEqual(labels(switcherItems(index, "photo")), [
    "photo.png",
    create("photo"),
  ]);
  const shown = { showUnsupportedFiles: true };
  assert.deepEqual(labels(switcherItems(index, "data", shown)), [
    "data.csv",
    create("data"),
  ]);
  assert.deepEqual(labels(switcherItems(index, "spec", shown)), [
    "spec.docx",
    create("spec"),
  ]);
  // An empty query still lists notes only, as it does for attachments.
  assert.deepEqual(labels(switcherItems(index, "", shown)), ["Note"]);
});

// A note is a `.md` or `.markdown` file in any case: `Note.MD` is one, not an
// unsupported file, so it is listed and a query that names it offers no
// Create (which would make a second note beside it).
test("notes with a .MD or .markdown extension are listed, found by name and path, and block Create", () => {
  const { index } = memoryVaults({
    "Home.md": "",
    "Shout.MD": "",
    "dir/Long.markdown": "",
    "dir/Both.Markdown": "",
  });
  assert.deepEqual(labels(switcherItems(index, "")).sort(), [
    "Both.Markdown",
    "Home",
    "Long.markdown",
    "Shout",
  ]);
  assert.deepEqual(labels(switcherItems(index, "shout")), ["Shout"]);
  assert.deepEqual(labels(switcherItems(index, "long")), ["Long.markdown"]);
  assert.deepEqual(labels(switcherItems(index, "dir/long")), ["Long.markdown"]);
  assert.deepEqual(labels(switcherItems(index, "dir/both")), ["Both.Markdown"]);
});

test("a dot in the note basename does not offer Create for an existing .markdown note", () => {
  const { index } = memoryVaults({ "people/Dr. Smith.markdown": "" });
  assert.deepEqual(labels(switcherItems(index, "Dr. Smith")), [
    "Dr. Smith.markdown",
  ]);
});

test("a full .markdown name distinguishes sibling notes in Quick Switcher", () => {
  const { index } = memoryVaults({ "Topic.md": "", "Topic.markdown": "" });
  assert.deepEqual(
    labels(
      switcherItems(index, "Topic.markdown", { showUnsupportedFiles: true }),
    ),
    ["Topic.markdown"],
  );
  assert.deepEqual(labels(switcherItems(index, "Topic")).sort(), [
    "Topic",
    "Topic.markdown",
  ]);
});

test("pasting a full note path matches every Markdown extension case", () => {
  for (const extension of ["MD", "md", "mD", "MarkDown"]) {
    const path = `notes/Guide.${extension}`;
    const { index } = memoryVaults({ [path]: "" });
    const items = switcherItems(index, path, { showUnsupportedFiles: true });
    assert.deepEqual(
      items.map(({ value }) => value.kind === "note" && value.file.path),
      [path],
    );
  }
});

test("Create is offered for a distinct path with an existing basename", () => {
  const { index } = memoryVaults({ "archive/Report.markdown": "" });
  for (const path of ["drafts/Report.md", "archive/Report.md"]) {
    assert.ok(
      switcherItems(index, path).some(
        ({ value }) => value.kind === "create" && value.name === path,
      ),
    );
  }
});

test("an empty query puts the note in front below the one left before it, so Enter goes back", () => {
  const index = vault();
  const uri = (path: string) =>
    index.files().find((file) => file.path === path)!.uri;
  const daily = uri("Daily.md");
  const planning = uri("notes/Planning.md");
  const listed = (recent: string[]) =>
    labels(switcherItems(index, "", { recent, active: daily }));
  assert.deepEqual(listed([daily, planning]), [
    "Planning",
    "Daily",
    "Project Plan",
  ]);
  // Nothing left before it: the newest other note.
  assert.deepEqual(listed([daily]), ["Project Plan", "Daily", "Planning"]);
  // A typed query ranks by match alone.
  assert.equal(
    switcherItems(index, "daily", { recent: [daily], active: daily })[0]?.label,
    "Daily",
  );
});
