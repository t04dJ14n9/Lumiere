import assert from "node:assert/strict";
import test from "node:test";
import { evaluateWhen } from "../support/when-clause";

const context = (values: Record<string, string | boolean>) => (key: string) =>
  values[key];

test("the evaluator reads keys, comparisons, negation, parentheses and precedence", () => {
  const values = { a: true, b: false, section: "x", flag: true };
  const holds = (clause: string) => evaluateWhen(clause, context(values));
  assert.equal(holds("a"), true);
  assert.equal(holds("b"), false);
  assert.equal(holds("missing"), false);
  assert.equal(holds("!b && a"), true);
  assert.equal(holds("section == 'x'"), true);
  assert.equal(holds("section == 'y'"), false);
  assert.equal(holds("section != 'y'"), true);
  // An unknown key equals nothing, so it is "!=" anything.
  assert.equal(holds("missing == 'y'"), false);
  assert.equal(holds("missing != 'y'"), true);
  assert.equal(holds("flag == true"), true);
  // `&&` binds tighter than `||`.
  assert.equal(holds("b && b || a"), true);
  assert.equal(holds("b && (b || a)"), false);
  assert.equal(holds("(section == 'y' || section == 'x') && a"), true);
  assert.equal(holds("section == 'x' && section == 'y'"), false);
});

test("a clause with an operator the evaluator does not know is an error, not true", () => {
  const evaluate = () => evaluateWhen("a =~ /x/", () => true);
  assert.throws(evaluate, /Unsupported/);
  assert.throws(() => evaluateWhen("(a", () => true), /Unbalanced/);
  assert.throws(() => evaluateWhen("a b", () => true), /Unexpected/);
});
