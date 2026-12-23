import assert from "node:assert/strict";
import test from "node:test";
import { projectMap } from "../../../src/plugins/projects/model";

const listing = (...paths: string[]) => paths.map((path) => ({ path }));

test("a resource map and project files follow reading order, independent of discovery order", () => {
  const base = "projects/云部署 A/";
  const files = listing(
    base + "facts.md",
    base + "tasks.md",
    base + "moc.md",
    base + "decisions.md",
    base + "overview.md",
    base + "moc.md",
    "resources/moc.md",
  );
  const expected = {
    resources: "resources/moc.md",
    projects: [
      {
        name: "云部署 A",
        files: [
          base + "overview.md",
          base + "moc.md",
          base + "tasks.md",
          base + "decisions.md",
          base + "facts.md",
        ],
      },
    ],
    archives: [],
  };
  assert.deepEqual(projectMap(files), expected);
  assert.deepEqual(projectMap(files.reverse()), expected);
});

test("active and archived projects can share a name and sort numerically", () => {
  const map = projectMap(
    listing(
      "projects/Trial 10/moc.md",
      "archives/Trial 10/overview.md",
      "projects/Trial 2/overview.md",
      "archives/Trial 2/moc.md",
    ),
  );
  assert.deepEqual(map.projects, [
    { name: "Trial 2", files: ["projects/Trial 2/overview.md"] },
    { name: "Trial 10", files: ["projects/Trial 10/moc.md"] },
  ]);
  assert.deepEqual(map.archives, [
    { name: "Trial 2", files: ["archives/Trial 2/moc.md"] },
    { name: "Trial 10", files: ["archives/Trial 10/overview.md"] },
  ]);
});

test("only recognized, visible files at the exact vault paths are eligible", () => {
  const files = listing(
    "nested/resources/moc.md",
    "resources/notes/moc.md",
    "nested/projects/p/overview.md",
    "projects/overview.md",
    "projects/p/index.md",
    "projects/p/notes/tasks.md",
    "projects/p/arbitrary.md",
    "projects/p/moc.md.bak",
    "archives/p/notes/moc.md",
    "archives/p/overview.md/child",
    "archives/.private/overview.md",
    "projects/../moc.md",
    "projects/a\\b/overview.md",
  );
  assert.deepEqual(
    projectMap([
      ...files,
      { path: "resources/moc.md" },
      { path: "projects/p/moc.md", excluded: true },
    ]),
    { resources: "resources/moc.md", projects: [], archives: [] },
  );
});

test("one vault's resource map cannot turn another vault's loose tasks into a project", () => {
  const tasks = { path: "projects/p/tasks.md" };
  const resources = { path: "resources/moc.md" };
  assert.deepEqual(projectMap([tasks, resources]).projects, [
    { name: "p", files: [tasks.path] },
  ]);
  assert.deepEqual(projectMap([tasks, { ...resources, excluded: true }]), {
    projects: [],
    archives: [],
  });
  assert.deepEqual(projectMap([]), { projects: [], archives: [] });
});

test("a project's todo and log follow its overview and map", () => {
  const base = "projects/p/";
  const files = listing(
    base + "log.md",
    base + "todo.md",
    base + "moc.md",
    base + "overview.md",
  );
  assert.deepEqual(projectMap(files).projects, [
    {
      name: "p",
      files: ["overview.md", "moc.md", "todo.md", "log.md"].map(
        (file) => base + file,
      ),
    },
  ]);
});
