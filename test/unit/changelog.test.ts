import assert from "node:assert/strict";
import { test } from "node:test";
import { fold, release } from "../../scripts/changelog";

const changelog = `# Changelog

## 0.1.45 (2026-12-02)

- Markdown: an old entry.
`;

test("a release puts every change file's entries under its heading, the last merged first", () => {
  assert.equal(
    release(changelog, "## 0.1.46 (2026-12-03)", [
      { file: "changes/b.md", text: "- PDF: second.\n", added: 20 },
      {
        file: "changes/a.md",
        text: "- Markdown: first,\n  wrapped.\n",
        added: 10,
      },
    ]),
    `# Changelog

## 0.1.46 (2026-12-03)

- PDF: second.
- Markdown: first,
  wrapped.

## 0.1.45 (2026-12-02)

- Markdown: an old entry.
`,
  );
});

test("a release takes in what is left under ## Unreleased, after the change files", () => {
  const old = changelog.replace(
    "## 0.1.45",
    "## Unreleased\n\n- Markdown: written the old way.\n\n## 0.1.45",
  );
  assert.equal(
    release(old, "## 0.1.46 (pre-release, 2026-12-03)", [
      { file: "changes/a.md", text: "- PDF: new.", added: 1 },
    ]),
    `# Changelog

## 0.1.46 (pre-release, 2026-12-03)

- PDF: new.
- Markdown: written the old way.

## 0.1.45 (2026-12-02)

- Markdown: an old entry.
`,
  );
});

test("a release with nothing to say is refused", () => {
  assert.throws(
    () => release(changelog, "## 0.1.46 (2026-12-03)", []),
    /Nothing to release/,
  );
});

test("a package's change files go on top of its first section; none leave it as it is", () => {
  const pkg = "# Changelog\n\n## 0.1.0 (unreleased)\n\n- Fixed: older.\n";
  assert.equal(
    fold(pkg, [
      {
        file: "packages/pdf/changes/b.md",
        text: "- Fixed: newest.\n",
        added: 2,
      },
      {
        file: "packages/pdf/changes/a.md",
        text: "- Fixed: newer.\n",
        added: 1,
      },
    ]),
    "# Changelog\n\n## 0.1.0 (unreleased)\n\n- Fixed: newest.\n\n- Fixed: newer.\n\n- Fixed: older.\n",
  );
  assert.equal(fold(pkg, []), pkg);
});
