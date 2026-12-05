import assert from "node:assert/strict";
import test from "node:test";
import {
  graphicsSanitizerOptions,
  type SanitizeGraphicsOptions,
} from "./graphics";

/** Whether the options ask DOMPurify for its MathML profile. */
function mathMl(options: SanitizeGraphicsOptions): boolean | undefined {
  const profiles = graphicsSanitizerOptions(options).USE_PROFILES;
  return profiles ? profiles.mathMl : undefined;
}

test("default graphics sanitizer forbids foreignObject", () => {
  const options = graphicsSanitizerOptions();
  assert.deepEqual(options.ADD_TAGS, ["mjx-container", "use"]);
  assert.deepEqual(options.ADD_ATTR, ["xlink:href"]);
  assert.equal(options.HTML_INTEGRATION_POINTS, undefined);
  assert.ok(options.FORBID_TAGS?.includes("foreignObject"));
  for (const tag of ["script", "iframe", "object", "embed", "form"]) {
    assert.ok(options.FORBID_TAGS?.includes(tag));
  }
});

test("Mermaid sanitizer preserves foreignObject HTML labels without relaxing active-tag bans", () => {
  const options = graphicsSanitizerOptions({ allowForeignObject: true });
  assert.deepEqual(options.ADD_TAGS, ["mjx-container", "use", "foreignObject"]);
  assert.deepEqual(options.ADD_ATTR, [
    "xlink:href",
    "xmlns",
    "dominant-baseline",
  ]);
  assert.deepEqual(options.HTML_INTEGRATION_POINTS, { foreignobject: true });
  assert.equal(options.FORBID_TAGS?.includes("foreignObject"), false);
  assert.deepEqual(options.FORBID_TAGS, [
    "script",
    "iframe",
    "object",
    "embed",
    "form",
  ]);
});

test("only a caller that asks for MathML gets the MathML profile", () => {
  assert.equal(mathMl({}), undefined);
  assert.equal(mathMl({ allowForeignObject: true }), undefined);
  assert.equal(mathMl({ allowMathMl: false }), undefined);
  const options = graphicsSanitizerOptions({
    allowForeignObject: true,
    allowMathMl: true,
  });
  assert.deepEqual(options.USE_PROFILES, {
    html: true,
    svg: true,
    svgFilters: true,
    mathMl: true,
  });
  // MathML adds no tag or attribute by name and relaxes no ban.
  assert.deepEqual(options.ADD_TAGS, ["mjx-container", "use", "foreignObject"]);
  assert.deepEqual(options.FORBID_TAGS, [
    "script",
    "iframe",
    "object",
    "embed",
    "form",
  ]);
});
