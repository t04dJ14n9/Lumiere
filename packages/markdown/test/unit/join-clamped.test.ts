import test from "node:test";
import assert from "node:assert/strict";
import { joinClamped } from "../../src/shared/vault-path";

test("a ./ or ../ path joins onto the folder it starts from", () => {
  assert.equal(joinClamped("a/b", "./x.md"), "a/b/x.md");
  assert.equal(joinClamped("a/b", "../x.md"), "a/x.md");
  assert.equal(joinClamped("a/b", "../../x.md"), "x.md");
  assert.equal(joinClamped("", "./x.md"), "x.md");
});

test("a .. above the vault root is dropped, not an error", () => {
  assert.equal(joinClamped("a/b", "../../../x.md"), "x.md");
  assert.equal(joinClamped("a/b", "../../../../x.md"), "x.md");
  assert.equal(joinClamped("", "../x.md"), "x.md");
});
