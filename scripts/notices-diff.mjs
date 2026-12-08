// What `scripts/third-party-notices.mjs --check` tells a contributor when
// THIRD_PARTY_NOTICES.md no longer matches the build, apart so tests can run
// it on samples. A dependency bump (Dependabot's, usually) changes the
// bundled packages' versions, and the file is generated: the fix is one
// command, and the message names it.

/**
 * The `## name version` headings of a notices file, one per package. Lines
 * inside a license text (a fenced block) are not headings.
 * @param {string} text
 * @returns {string[]}
 */
export function noticeHeadings(text) {
  const headings = [];
  let inFence = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("```")) {
      inFence = !inFence;
    } else if (!inFence && line.startsWith("## ")) {
      headings.push(line.slice(3));
    }
  }
  return headings;
}

/**
 * Which packages came, went or changed version, and the command that
 * regenerates the file.
 * @param {string} current the committed file
 * @param {string} expected what the build produces
 * @returns {string}
 */
export function staleNoticesMessage(current, expected) {
  const before = noticeHeadings(current);
  const after = noticeHeadings(expected);
  const added = after.filter((heading) => !before.includes(heading));
  const removed = before.filter((heading) => !after.includes(heading));
  const lines = ["THIRD_PARTY_NOTICES.md is out of date."];
  if (added.length === 0 && removed.length === 0) {
    lines.push("It lists the same packages, but a license text changed.");
  }
  lines.push(
    ...added.map((heading) => `  now bundled: ${heading}`),
    ...removed.map((heading) => `  no longer bundled: ${heading}`),
    "Run `pnpm notices` and commit THIRD_PARTY_NOTICES.md.",
  );
  return lines.join("\n");
}

/**
 * A GitHub Actions error annotation, which the pull request's checks page
 * shows without opening the log. Newlines are `%0A` in a workflow command.
 * @param {string} title
 * @param {string} message
 * @returns {string}
 */
export function workflowError(title, message) {
  return `::error title=${title}::${message.replaceAll("\n", "%0A")}`;
}
