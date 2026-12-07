import test from "node:test";
import assert from "node:assert/strict";
import {
  planPropertyRename,
  type PropertyRenamePlan,
} from "../../../src/markdown/properties/vault-rename";

function applied(text: string, plan: PropertyRenamePlan): string {
  assert.equal(plan.type, "edit");
  if (plan.type !== "edit") {
    return text;
  }
  return [...plan.changes]
    .sort((left, right) => right.from - left.from)
    .reduce(
      (result, change) =>
        result.slice(0, change.from) + change.insert + result.slice(change.to),
      text,
    );
}

test("a rename finds the key as the note spells it and keeps every other byte", () => {
  const text =
    "---\n# kept comment\nStatus:   done  # inline\nother: [a,  b]\n---\nbody status:\n";
  assert.equal(
    applied(text, planPropertyRename(text, "status", "state")),
    "---\n# kept comment\nstate:   done  # inline\nother: [a,  b]\n---\nbody status:\n",
  );
});

test("a case-only rename changes the spelling, and a note already spelled so is left unchanged", () => {
  const text = "---\nStatus: done\n---\n";
  assert.equal(
    applied(text, planPropertyRename(text, "status", "status")),
    "---\nstatus: done\n---\n",
  );
  assert.deepEqual(
    planPropertyRename("---\nstatus: done\n---\n", "status", "status"),
    { type: "unchanged" },
  );
});

test("a note that already has the new name, in any case, is skipped, never merged", () => {
  for (const existing of ["state", "State"]) {
    assert.deepEqual(
      planPropertyRename(
        `---\nstatus: a\n${existing}: b\n---\n`,
        "status",
        "state",
      ),
      { type: "skip", reason: "collision" },
    );
  }
});

test("a note with the old name twice in different case is skipped as ambiguous", () => {
  assert.deepEqual(
    planPropertyRename("---\nstatus: a\nStatus: b\n---\n", "status", "state"),
    { type: "skip", reason: "ambiguous" },
  );
});

test("invalid YAML is skipped, and a note without the property is reported missing", () => {
  assert.deepEqual(
    planPropertyRename("---\nstatus: [a\n---\n", "status", "state"),
    { type: "skip", reason: "invalid" },
  );
  assert.deepEqual(planPropertyRename("---\n- a\n---\n", "status", "state"), {
    type: "skip",
    reason: "invalid",
  });
  assert.deepEqual(planPropertyRename("no header\n", "status", "state"), {
    type: "skip",
    reason: "missing",
  });
  assert.deepEqual(
    planPropertyRename("---\nother: 1\n---\n", "status", "state"),
    { type: "skip", reason: "missing" },
  );
});

test("a new name that needs quoting is written quoted, with the value kept", () => {
  const text = "---\nstatus:\n  - a\n  - b\n---\n";
  assert.equal(
    applied(text, planPropertyRename(text, "status", "due: date")),
    '---\n"due: date":\n  - a\n  - b\n---\n',
  );
});

test("a new name that would read back as something else is not written", () => {
  assert.deepEqual(
    planPropertyRename("---\n{status: done}\n---\n", "status", "stage,phase"),
    { type: "skip", reason: "unwritable" },
  );
  const flow = "---\n{status: done, other: 1}\n---\n";
  const plan = planPropertyRename(flow, "status", "stage");
  assert.equal(applied(flow, plan), "---\n{stage: done, other: 1}\n---\n");
  assert.equal(plan.type === "edit" && plan.text, applied(flow, plan));
});
