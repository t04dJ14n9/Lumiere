import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { sourceHasMath } from "./label-source";
import { showMathAllow, showMermaidGuard } from "./math-allow";

test("a source with a $$...$$ span in a label has math", () => {
  for (const source of [
    'flowchart LR\n  A["$$x^2$$"] --> B',
    'flowchart LR\n  A["rate $$\\frac{a}{b}$$ and <b>bold</b>"]',
    "flowchart LR\n  A[$$a < b$$]",
    "sequenceDiagram\n  A->>B: $$x^2 + y^2$$",
    'flowchart LR\n  A["$$a$$ and $$b$$"]',
    "mindmap\n  root(($$x$$))",
  ]) {
    assert.equal(sourceHasMath(source), true, source);
  }
});

test("a source without a closed $$...$$ span has none", () => {
  for (const source of [
    "",
    "flowchart LR\n  A --> B",
    'flowchart LR\n  A["costs $5 or $10"]',
    'flowchart LR\n  A["one $$ only"]',
    'flowchart LR\n  A["a $$ b"] --> B["c $$ d"]',
    "pie\n  title $$$",
  ]) {
    assert.equal(sourceHasMath(source), false, source);
  }
});

test("math in a comment does not count", () => {
  assert.equal(sourceHasMath("flowchart LR\n  %% $$x^2$$\n  A --> B"), false);
  assert.equal(
    sourceHasMath("flowchart LR\n   %% a $$x$$ b\n  A --> B"),
    false,
  );
  assert.equal(sourceHasMath('flowchart LR\n  A["$$x$$"] %% note'), true);
});

test("metadata and trailing comments do not prompt for HTML labels", () => {
  for (const source of [
    '---\ntitle: "$$a$$"\n---\nflowchart LR\n  A --> B',
    '%%{init: {\n"note": "$$a$$"\n}}%%\nflowchart LR\n  A --> B',
    'flowchart LR\n  A["ok"] %% "$$a$$"',
    "flowchart LR\n  accDescr {\n    $$x$$\n  }\n  A --> B",
  ]) {
    assert.equal(sourceHasMath(source), false, source);
  }
  assert.equal(sourceHasMath('flowchart LR\n  A["%% $$a$$"]'), true);
});

function host(): { element: HTMLElement; document: Document } {
  const { document } = new JSDOM("<pre></pre>").window;
  return { element: document.querySelector("pre")!, document };
}

test("the math note says what Allow does, once, in the guard's own chrome", () => {
  const { element } = host();
  const svg = element.ownerDocument.createElement("svg");
  element.append(svg);
  let allowed = 0;
  const note = showMathAllow(element, () => allowed++);

  // After the diagram, which stays.
  assert.equal(element.firstElementChild, svg);
  assert.equal(element.lastElementChild, note);
  assert.equal(element.querySelectorAll(".mermaid-math-note").length, 1);
  assert.ok(note.classList.contains("mermaid-wrapper"));
  assert.ok(note.classList.contains("is-guarded"));
  assert.equal(note.getAttribute("role"), "status");
  const description = note.querySelector(".mermaid-guard-description");
  assert.equal(
    description?.textContent,
    "Math needs HTML labels. Allow them for this vault to draw it.",
  );
  assert.equal(note.querySelector(".mermaid-guard-title"), null);
  const buttons = note.querySelectorAll(".mermaid-guard-actions button");
  assert.equal(buttons.length, 1);
  buttons[0]!.dispatchEvent(
    new element.ownerDocument.defaultView!.MouseEvent("click", {
      bubbles: true,
    }),
  );
  assert.equal(allowed, 1);
});

test("the math note's Allow is the guard's Allow button", () => {
  const { element } = host();
  const guard = showMermaidGuard(element, new Error("x"), "src", {
    showAllow: true,
    onAllow() {},
  });
  const fromGuard = guard.querySelector(".mermaid-guard-actions button")!;
  const note = showMathAllow(host().element, () => {});
  const fromNote = note.querySelector(".mermaid-guard-actions button")!;
  assert.equal(fromNote.textContent, fromGuard.textContent);
  assert.equal(
    fromNote.getAttribute("aria-label"),
    fromGuard.getAttribute("aria-label"),
  );
  assert.equal(fromNote.getAttribute("type"), "button");
  assert.equal(fromNote.parentElement?.className, "mermaid-guard-actions");
});

test("the math note of an untrusted workspace says to trust it and has no Allow", () => {
  const { element } = host();
  const note = showMathAllow(element, undefined);
  assert.equal(
    note.querySelector(".mermaid-guard-description")?.textContent,
    "Math needs HTML labels. Trust this workspace to allow them.",
  );
  assert.equal(note.querySelectorAll("button").length, 0);
  assert.ok(note.classList.contains("is-guarded"));
});
