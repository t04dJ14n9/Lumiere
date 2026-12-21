import assert from "node:assert/strict";
import test from "node:test";
import { isToggleLeaveBehind } from "../../../src/host/toggle-sibling-tabs";

const uri = "file:///Math.md";

test("keep text: closes a clean VSCodian tab for the same URI", () => {
  assert.equal(
    isToggleLeaveBehind({ uri, kind: "vscodian", isDirty: false }, uri, "text"),
    true,
  );
});

test("keep text: leaves the text tab and other URIs alone", () => {
  assert.equal(
    isToggleLeaveBehind({ uri, kind: "text", isDirty: false }, uri, "text"),
    false,
  );
  assert.equal(
    isToggleLeaveBehind(
      { uri: "file:///Other.md", kind: "vscodian", isDirty: false },
      uri,
      "text",
    ),
    false,
  );
});

test("keep vscodian: closes a clean text tab for the same URI", () => {
  assert.equal(
    isToggleLeaveBehind({ uri, kind: "text", isDirty: false }, uri, "vscodian"),
    true,
  );
});

test("keep vscodian: leaves VSCodian and dirty text tabs alone", () => {
  assert.equal(
    isToggleLeaveBehind(
      { uri, kind: "vscodian", isDirty: false },
      uri,
      "vscodian",
    ),
    false,
  );
  assert.equal(
    isToggleLeaveBehind({ uri, kind: "text", isDirty: true }, uri, "vscodian"),
    false,
  );
});

test("dirty VSCodian leave-behind is kept when switching to text", () => {
  assert.equal(
    isToggleLeaveBehind({ uri, kind: "vscodian", isDirty: true }, uri, "text"),
    false,
  );
});
