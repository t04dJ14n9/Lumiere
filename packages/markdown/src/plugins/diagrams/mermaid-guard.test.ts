import test from "node:test";
import assert from "node:assert/strict";
import {
  mermaidInternalLinkTarget,
  placeOfMermaidClick,
  wireMermaidInternalLinks,
} from "./renderer";
import { showMermaidGuard } from "./math-allow";
import { createMermaidTrust, MERMAID_TRUST_KEY } from "./trust";
import { FLOWCHART_WRAPPING_WIDTH } from "./theme";

type StubEvent = {
  button?: number;
  key?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
  propagationStopped?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
};

type Stub = {
  className: string;
  attrs: Record<string, string>;
  children: Stub[];
  parentElement?: Stub;
  textContent: string;
  type?: string;
  listeners: Record<string, ((event: StubEvent) => void)[]>;
  append(...nodes: Stub[]): void;
  replaceChildren(...nodes: Stub[]): void;
  removeAttribute(name: string): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  querySelector?(selector: string): Stub | null;
  querySelectorAll?(selector: string): Stub[];
  closest?(selector: string): Stub | null;
  contains?(other: unknown): boolean;
  addEventListener?(
    type: string,
    listener: (event: StubEvent) => void,
    options?: { signal?: AbortSignal },
  ): void;
  createElement?(tag: string): Stub;
};

function el(_tag = "div"): Stub {
  const node: Stub = {
    className: "",
    attrs: {},
    children: [],
    textContent: "",
    listeners: {},
    append(...nodes) {
      for (const child of nodes) {
        child.parentElement = this;
        this.children.push(child);
      }
    },
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    },
    removeAttribute(name) {
      delete this.attrs[name];
    },
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    getAttribute(name) {
      return this.attrs[name] ?? null;
    },
    querySelector(selector) {
      return this.querySelectorAll!(selector)[0] ?? null;
    },
    querySelectorAll(selector) {
      const results: Stub[] = [];
      const visit = (current: Stub) => {
        for (const child of current.children) {
          if (matchesSelector(child, selector)) {
            results.push(child);
          }
          visit(child);
        }
      };
      visit(this);
      return results;
    },
    closest(selector) {
      let cur: Stub | undefined = node;
      while (cur) {
        if (matchesSelector(cur, selector)) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    },
    contains(other) {
      if (other === this) {
        return true;
      }
      return this.children.some((child) => child.contains!(other));
    },
    addEventListener(type, listener, options) {
      if (options?.signal?.aborted) {
        return;
      }
      const list = (this.listeners[type] ??= []);
      list.push(listener);
      options?.signal?.addEventListener("abort", () => {
        const index = list.indexOf(listener);
        if (index >= 0) {
          list.splice(index, 1);
        }
      });
    },
  };
  return node;
}

function matchesSelector(node: Stub, selector: string): boolean {
  if (selector.startsWith(".")) {
    const token = selector.slice(1);
    return node.className.split(/\s+/).includes(token);
  }
  return false;
}

function makeEvent(init: Partial<StubEvent> = {}): StubEvent {
  return {
    button: 0,
    ...init,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.propagationStopped = true;
    },
  };
}

function hostWithDoc() {
  const doc = {
    createElement(tag: string) {
      return el(tag);
    },
  };
  const host = el("pre");
  host.attrs["aria-label"] = "Mermaid diagram";
  (host as Stub & { ownerDocument: typeof doc }).ownerDocument = doc;
  return host as unknown as HTMLElement;
}

test("showMermaidGuard builds Obsidian is-guarded chrome with source", () => {
  const host = hostWithDoc();
  const wrap = showMermaidGuard(
    host,
    new Error("Parse error on line 2"),
    "flowchart LR\nA -->",
  ) as unknown as Stub;

  assert.equal(wrap.className, "mermaid-wrapper is-guarded");
  assert.equal(wrap.attrs.role, "status");
  assert.equal((host as unknown as Stub).children.length, 1);

  const header = wrap.children[0]!;
  assert.equal(header.className, "mermaid-guard-header");
  const text = header.children[0]!;
  assert.equal(text.className, "mermaid-guard-text");
  assert.equal(text.children[0]!.className, "mermaid-guard-title");
  assert.equal(
    text.children[0]!.textContent,
    "Mermaid could not draw this diagram",
  );
  assert.equal(text.children[1]!.className, "mermaid-guard-description");
  assert.match(text.children[1]!.textContent, /Parse error on line 2/);
  // No Allow unless requested (trusted vault, or options omitted).
  assert.equal(
    header.children.find(
      (child) => child.className === "mermaid-guard-actions",
    ),
    undefined,
  );

  const source = wrap.children[1]!;
  assert.equal(source.className, "mermaid-guard-source");
  const code = source.children[0]!.children[0]!;
  assert.equal(code.className, "language-mermaid");
  assert.equal(code.textContent, "flowchart LR\nA -->");
});

test("showMermaidGuard offers Allow until the vault is trusted", () => {
  const host = hostWithDoc();
  let allowed = false;
  const wrap = showMermaidGuard(
    host,
    new Error("Parse error"),
    "flowchart LR\nA --> B",
    {
      showAllow: true,
      onAllow: () => {
        allowed = true;
      },
    },
  ) as unknown as Stub;

  const header = wrap.children[0]!;
  const actions = header.children.find(
    (child) => child.className === "mermaid-guard-actions",
  );
  assert.ok(actions);
  const button = actions!.children[0]!;
  assert.equal(button.textContent, "Allow");
  assert.equal(button.type, "button");
  button.listeners.click![0]!(makeEvent());
  assert.equal(allowed, true);
});

function memoryStorage() {
  const bag = new Map<string, string>();
  const storage = {
    getItem: (key: string) => bag.get(key) ?? null,
    setItem: (key: string, value: string) => {
      bag.set(key, value);
    },
  };
  return { bag, storage };
}

test("mermaid trust persists Allow like Obsidian mermaid-vault-trust, per workspace", () => {
  const { bag, storage } = memoryStorage();
  const options = { workspaceTrusted: true, workspace: "file:///a", storage };
  const trust = createMermaidTrust(options);
  assert.equal(trust.isTrusted(), false);
  trust.allow();
  assert.equal(trust.isTrusted(), true);
  assert.equal(bag.get(`${MERMAID_TRUST_KEY}:file:///a`), "1");
  assert.equal(createMermaidTrust(options).isTrusted(), true);
  // The same webview storage serves every workspace: another one is not allowed.
  assert.equal(
    createMermaidTrust({ ...options, workspace: "file:///b" }).isTrusted(),
    false,
  );
  assert.equal(
    createMermaidTrust({ ...options, workspace: "" }).isTrusted(),
    false,
  );
});

test("legacy Allow migrates once to a trusted folder", () => {
  const { bag, storage } = memoryStorage();
  bag.set(MERMAID_TRUST_KEY, "1");
  const options = { workspaceTrusted: true, workspace: "file:///a", storage };
  assert.equal(
    createMermaidTrust({ ...options, workspaceTrusted: false }).isTrusted(),
    false,
  );
  assert.equal(
    createMermaidTrust({
      ...options,
      workspace: "",
      documentUri: "file:///note.md",
    }).isTrusted(),
    false,
  );
  assert.equal(createMermaidTrust(options).isTrusted(), true);
  assert.equal(
    createMermaidTrust({ ...options, workspace: "file:///b" }).isTrusted(),
    false,
  );
  assert.equal(createMermaidTrust(options).isTrusted(), true);
});

test("an untrusted workspace never has HTML labels, whatever was stored, and cannot allow them", () => {
  const { bag, storage } = memoryStorage();
  bag.set(`${MERMAID_TRUST_KEY}:file:///a`, "1");
  const trust = createMermaidTrust({
    workspaceTrusted: false,
    workspace: "file:///a",
    storage,
  });
  assert.equal(trust.isTrusted(), false);
  assert.equal(trust.canAllow?.(), false);
  trust.allow();
  assert.equal(trust.isTrusted(), false);
  bag.clear();
  trust.allow();
  assert.equal(bag.size, 0);
  // Once the workspace is trusted, the choice made there before still stands.
  bag.set(`${MERMAID_TRUST_KEY}:file:///a`, "1");
  const later = createMermaidTrust({
    workspaceTrusted: true,
    workspace: "file:///a",
    storage,
  });
  assert.equal(later.isTrusted(), true);
  assert.equal(later.canAllow?.(), true);
});

test("mermaidInternalLinkTarget resolves label text, data-id, and flowchart id fallback", () => {
  const labeled = el("g");
  labeled.className = "node default internal-link";
  const label = el("g");
  label.className = "label";
  label.textContent = "  Biology  ";
  labeled.append(label);
  assert.equal(
    mermaidInternalLinkTarget(labeled as unknown as Element),
    "Biology",
  );

  const byDataId = el("g");
  byDataId.className = "node default internal-link";
  byDataId.setAttribute("data-id", "Chemistry");
  assert.equal(
    mermaidInternalLinkTarget(byDataId as unknown as Element),
    "Chemistry",
  );

  const byFlowchartId = el("g");
  byFlowchartId.className = "node default internal-link";
  byFlowchartId.setAttribute("id", "mw-1a2b-3c4d-1-flowchart-Physics-0");
  assert.equal(
    mermaidInternalLinkTarget(byFlowchartId as unknown as Element),
    "Physics",
  );
});

test("wireMermaidInternalLinks binds click, modifier keys, keyboard, and abort cleanup", () => {
  const host = el("pre");
  const svg = el("svg");
  const nodeA = el("g");
  nodeA.className = "node default internal-link";
  const labelA = el("g");
  labelA.className = "label";
  labelA.textContent = "Biology";
  nodeA.append(labelA);

  const nodeB = el("g");
  nodeB.className = "node default internal-link";
  nodeB.setAttribute("data-id", "Chemistry");
  svg.append(nodeA, nodeB);
  host.append(svg);

  const opened: { target: string; side: boolean; tab: boolean }[] = [];
  const abort = new AbortController();
  const count = wireMermaidInternalLinks(
    host as unknown as ParentNode,
    (target, place) => opened.push({ target, ...place }),
    abort.signal,
  );
  assert.equal(count, 2);
  assert.equal(nodeA.getAttribute("data-href"), "Biology");
  assert.equal(nodeA.getAttribute("data-wiki"), "true");
  assert.equal(nodeA.getAttribute("role"), "link");
  assert.equal(nodeA.getAttribute("tabindex"), "0");

  const clickPlain = makeEvent({ button: 0 });
  nodeA.listeners.click![0]!(clickPlain);
  assert.equal(clickPlain.defaultPrevented, true);
  assert.equal(clickPlain.propagationStopped, true);
  assert.deepEqual(opened.at(-1), {
    target: "Biology",
    side: false,
    tab: false,
  });

  const clickSide = makeEvent({ button: 0, ctrlKey: true, altKey: true });
  nodeB.listeners.click![0]!(clickSide);
  assert.deepEqual(opened.at(-1), {
    target: "Chemistry",
    side: true,
    tab: false,
  });

  const keyEnter = makeEvent({ key: "Enter" });
  nodeA.listeners.keydown![0]!(keyEnter);
  assert.equal(opened.length, 3);

  assert.deepEqual(placeOfMermaidClick({ metaKey: true, altKey: false }), {
    side: false,
    tab: false,
  });

  abort.abort();
  assert.equal(nodeA.listeners.click?.length ?? 0, 0);
});

test("DiagramRenderer initializes Mermaid only when trust or palette changes", async () => {
  const { default: mermaid } = await import("mermaid");
  const { DiagramRenderer } = await import("./renderer");
  const origInit = mermaid.initialize;
  // Register real detectors before observing subsequent initialize calls.
  origInit({ securityLevel: "strict" });
  const origRender = mermaid.render;
  let initCalls = 0;
  let renderCalls = 0;
  type MermaidInitArg = {
    theme?: string;
    flowchart?: { useMaxWidth?: boolean; wrappingWidth?: number };
    sequence?: { useMaxWidth?: boolean };
    gitGraph?: { useMaxWidth?: boolean };
    er?: { useMaxWidth?: boolean };
    gantt?: { useMaxWidth?: boolean };
    journey?: { useMaxWidth?: boolean };
    class?: { useMaxWidth?: boolean };
    state?: { useMaxWidth?: boolean };
    pie?: { useMaxWidth?: boolean };
    themeVariables?: { fontFamily?: string };
  };
  let initArg = {} as MermaidInitArg;
  mermaid.initialize = ((config: unknown) => {
    initCalls++;
    initArg = config as MermaidInitArg;
  }) as typeof mermaid.initialize;
  mermaid.render = (async (id: string) => {
    renderCalls++;
    return { svg: `<svg id="${id}"></svg>`, bindFunctions: undefined };
  }) as unknown as typeof mermaid.render;

  let trusted = false;
  const renderer = new DiagramRenderer(
    { debug() {}, warn() {}, error() {} },
    {
      isTrusted: () => trusted,
      allow: () => {
        trusted = true;
      },
    },
  );
  try {
    const renderOne = (
      renderer as unknown as {
        renderMermaidSvg: (src: string) => Promise<string>;
      }
    ).renderMermaidSvg.bind(renderer);
    await renderOne("flowchart LR\nA-->B");
    await renderOne("flowchart LR\nC-->D");
    assert.equal(renderCalls, 2);
    assert.equal(initCalls, 1);
    assert.equal(initArg.flowchart?.useMaxWidth, false);
    assert.equal(initArg.flowchart?.wrappingWidth, FLOWCHART_WRAPPING_WIDTH);
    assert.equal(initArg.sequence?.useMaxWidth, false);
    assert.equal(initArg.gitGraph?.useMaxWidth, false);
    assert.equal(initArg.er?.useMaxWidth, false);
    assert.equal(initArg.gantt?.useMaxWidth, true);
    assert.equal(initArg.journey?.useMaxWidth, true);
    assert.equal(initArg.class?.useMaxWidth, true);
    assert.equal(initArg.state?.useMaxWidth, true);
    assert.equal(initArg.pie?.useMaxWidth, true);
    assert.equal(
      initArg.themeVariables?.fontFamily,
      "var(--font-mermaid, var(--vscode-editor-font-family, inherit))",
    );
    assert.ok(
      initArg.theme === "base",
      `expected editor-derived base Mermaid theme, got ${initArg.theme}`,
    );
    const cacheKey = (
      renderer as unknown as { cacheKeyFor: (source: string) => string }
    ).cacheKeyFor.bind(renderer);
    const key = cacheKey("flowchart LR\nA-->B");
    assert.ok(key.startsWith("u|"));
    assert.ok(key.endsWith("|flowchart LR\nA-->B"));

    trusted = true;
    await renderOne("flowchart LR\nE-->F");
    assert.equal(initCalls, 2);
    await renderOne("flowchart LR\nG-->H");
    assert.equal(initCalls, 2);
  } finally {
    mermaid.initialize = origInit;
    mermaid.render = origRender;
    renderer.dispose();
  }
});

test("DiagramRenderer keeps foreignObject labels whether or not the vault is trusted", async () => {
  const { default: mermaid } = await import("mermaid");
  const { DiagramRenderer } = await import("./renderer");
  const origInit = mermaid.initialize;
  // Register real detectors before observing subsequent initialize calls.
  origInit({ securityLevel: "strict" });
  const origRender = mermaid.render;
  const sanitizeCalls: Array<{ svg: string; allowForeignObject?: boolean }> =
    [];

  mermaid.initialize = (() => {}) as typeof mermaid.initialize;
  mermaid.render = (async (id: string) => ({
    svg: `<svg id="${id}"></svg>`,
    bindFunctions: undefined,
  })) as unknown as typeof mermaid.render;

  let trusted = false;
  const renderer = new DiagramRenderer(
    { debug() {}, warn() {}, error() {} },
    {
      isTrusted: () => trusted,
      allow: () => {
        trusted = true;
      },
    },
    undefined,
    (svg, options) => {
      sanitizeCalls.push({
        svg,
        ...(options?.allowForeignObject === undefined
          ? {}
          : { allowForeignObject: options.allowForeignObject }),
      });
      return svg;
    },
  );
  try {
    const renderOne = (
      renderer as unknown as {
        renderMermaidSvg: (src: string) => Promise<string>;
      }
    ).renderMermaidSvg.bind(renderer);
    await renderOne("flowchart LR\nA-->B");
    trusted = true;
    await renderOne("flowchart LR\nC-->D");
    assert.deepEqual(
      sanitizeCalls.map((call) => call.allowForeignObject),
      [true, true],
    );
  } finally {
    mermaid.initialize = origInit;
    mermaid.render = origRender;
    renderer.dispose();
  }
});

test("svgDimensions reads viewBox dimensions and falls back to bounding box", async () => {
  const { svgDimensions } = await import("./diagram-dialog");
  const withViewBox = el("svg");
  withViewBox.setAttribute("viewBox", "0 0 640 360");
  assert.deepEqual(svgDimensions(withViewBox as unknown as Element), {
    width: 640,
    height: 360,
  });

  const withoutViewBox = el("svg");
  assert.deepEqual(svgDimensions(withoutViewBox as unknown as Element), {
    width: 800,
    height: 600,
  });
});

test("Allow persists for a trusted standalone note on reopen", () => {
  const { storage } = memoryStorage();
  const options = {
    workspaceTrusted: true,
    workspace: "",
    documentUri: "file:///single.md",
    storage,
  };
  const first = createMermaidTrust(options);
  first.allow();
  assert.equal(first.isTrusted(), true);
  assert.equal(createMermaidTrust(options).isTrusted(), true);
  assert.equal(
    createMermaidTrust({
      ...options,
      documentUri: "file:///different.md",
    }).isTrusted(),
    false,
  );
});
