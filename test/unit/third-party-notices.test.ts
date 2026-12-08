import test from "node:test";
import assert from "node:assert/strict";
import {
  noticeHeadings,
  staleNoticesMessage,
  workflowError,
} from "../../scripts/notices-diff.mjs";

const section = (heading: string, license = "MIT") =>
  [
    `## ${heading}`,
    "",
    `License: ${license}`,
    "",
    "```text",
    "text",
    "```",
    "",
  ].join("\n");

test("headings are the package sections, not lines inside a license text", () => {
  const notices = [
    "# Third-party notices",
    "",
    section("a 1.0.0"),
    "```text",
    "## not a section",
    "```",
    section("b 2.0.0"),
  ].join("\n");
  assert.deepEqual(noticeHeadings(notices), ["a 1.0.0", "b 2.0.0"]);
});

test("a bumped package is reported with both versions and the one command", () => {
  const message = staleNoticesMessage(
    ["# Third-party notices", section("yaml 2.8.0")].join("\n"),
    ["# Third-party notices", section("yaml 2.9.0")].join("\n"),
  );
  assert.match(message, /THIRD_PARTY_NOTICES\.md is out of date/u);
  assert.match(message, /yaml 2\.9\.0/u);
  assert.match(message, /yaml 2\.8\.0/u);
  assert.match(message, /`pnpm notices`/u);
});

test("changed license text under the same headings still names the command", () => {
  const message = staleNoticesMessage(
    section("a 1.0.0", "MIT"),
    section("a 1.0.0", "ISC"),
  );
  assert.match(message, /same packages/u);
  assert.match(message, /`pnpm notices`/u);
});

test("a workflow error keeps its lines in one annotation", () => {
  assert.equal(
    workflowError("title", "one\ntwo"),
    "::error title=title::one%0Atwo",
  );
});
