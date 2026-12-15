import test from "node:test";
import assert from "node:assert/strict";
import { LayoutScreen, silentMeter } from "../../../test/support/layout-screen";
import type { ScreenPart } from "../../../test/support/layout-screen";
import { createInspectLayout } from "./layout";
import { FOCUS_EDITOR, LAYOUT_PARTS } from "./parts";

const ALL_OPEN = { sideBar: true, auxiliaryBar: true, panel: true };
const SIDE_BAR = LAYOUT_PARTS.find((part) => part.id === "sideBar")!;

function layoutOn(screen: LayoutScreen) {
  const warnings: unknown[] = [];
  const layout = createInspectLayout({
    run: (command) => screen.run(command),
    warn: (message, error) => warnings.push([message, error]),
  });
  return { layout, warnings };
}

/** Lets queued layout work finish: every step awaits only microtasks. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 50; turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function openParts(screen: LayoutScreen): ScreenPart[] {
  return (Object.keys(screen.open) as ScreenPart[]).filter(
    (part) => screen.open[part],
  );
}

test("opening a view closes the parts that are open, and finishing it opens exactly those again", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  const finish = layout.open(screen.meter());
  await settle();
  assert.deepEqual(openParts(screen), []);
  finish();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
});

test("a part that was already closed stays closed", async () => {
  for (const closed of ["sideBar", "auxiliaryBar", "panel"] as const) {
    const screen = new LayoutScreen({ ...ALL_OPEN, [closed]: false });
    const { layout } = layoutOn(screen);
    const finish = layout.open(screen.meter());
    await settle();
    finish();
    await settle();
    assert.equal(screen.open[closed], false, closed);
    assert.equal(openParts(screen).length, 2, closed);
    const part = LAYOUT_PARTS.find((candidate) => candidate.id === closed)!;
    assert.ok(!screen.commands.includes(part.reopen), closed);
  }
});

test("a panel at the side changes the view's width, not its height, and is measured the same way", async () => {
  const screen = new LayoutScreen(
    { sideBar: false, auxiliaryBar: false, panel: true },
    "right",
  );
  const { layout } = layoutOn(screen);
  const finish = layout.open(screen.meter());
  await settle();
  assert.equal(screen.open.panel, false);
  finish();
  await settle();
  assert.equal(screen.open.panel, true);
});

test("when the layout is all closed, nothing is reopened and the editor is not refocused", async () => {
  const screen = new LayoutScreen({
    sideBar: false,
    auxiliaryBar: false,
    panel: false,
  });
  const { layout } = layoutOn(screen);
  const finish = layout.open(screen.meter());
  await settle();
  finish();
  await settle();
  assert.ok(!screen.commands.includes(FOCUS_EDITOR));
  assert.deepEqual(openParts(screen), []);
});

test("after reopening a part that takes the focus, the editor gets it back", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  const finish = layout.open(screen.meter());
  await settle();
  finish();
  await settle();
  assert.equal(screen.commands.at(-1), FOCUS_EDITOR);
});

test("only the layout commands run, never Zen Mode", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  const finish = layout.open(screen.meter());
  await settle();
  finish();
  await settle();
  const allowed = new Set<string>([
    FOCUS_EDITOR,
    ...LAYOUT_PARTS.flatMap((part) => [part.close, part.reopen, part.open]),
  ]);
  for (const command of screen.commands) {
    assert.ok(allowed.has(command), command);
    assert.ok(!/zen/i.test(command), command);
  }
});

test("if the webview never answers, every part is closed and none is opened again, since none was measured as open", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  const finish = layout.open(silentMeter);
  await settle();
  assert.deepEqual(openParts(screen), []);
  finish();
  await settle();
  assert.deepEqual(openParts(screen), []);
  assert.ok(!screen.commands.includes(FOCUS_EDITOR));
});

test("a part the reader closed, that cannot be measured, is not opened at the finish", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN, sideBar: false });
  const { layout } = layoutOn(screen);
  const finish = layout.open(silentMeter);
  await settle();
  finish();
  await settle();
  assert.equal(screen.open.sideBar, false);
  assert.ok(!screen.commands.includes(SIDE_BAR.open));
  assert.ok(!screen.commands.includes(SIDE_BAR.reopen));
  assert.ok(!screen.commands.includes(FOCUS_EDITOR));
});

test("a part the reader closed, unmeasured while the view opened, is not toggled when the webview answers at the finish", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN, sideBar: false });
  const { layout } = layoutOn(screen);
  const base = screen.meter();
  let answering = false;
  const finish = layout.open({
    size: async () => (answering ? base.size() : undefined),
    change: async (from) => (answering ? base.change(from) : undefined),
  });
  await settle();
  answering = true;
  finish();
  await settle();
  assert.equal(screen.open.sideBar, false);
  assert.ok(!screen.commands.includes(SIDE_BAR.reopen));
  assert.ok(!screen.commands.includes(SIDE_BAR.open));
});

test("after one unanswered question the other parts are closed without asking", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const asked: string[] = [];
  const unanswered = {
    size: async () => {
      asked.push("size");
      return undefined;
    },
    change: async () => {
      asked.push("change");
      return undefined;
    },
  };
  const { layout } = layoutOn(screen);
  layout.open(unanswered);
  await settle();
  assert.deepEqual(asked, ["size"]);
  assert.deepEqual(openParts(screen), []);
});

test("a view that finishes before anything was closed restores nothing", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  const finish = layout.open(screen.meter());
  finish();
  await settle();
  assert.deepEqual(screen.commands, []);
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
});

test("a view that finishes in the middle restores what was closed and leaves the rest alone", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  const meter = screen.meter();
  let sizes = 0;
  const finish = layout.open({
    ...meter,
    size: async () => {
      sizes += 1;
      // The view goes away while the second part is being measured.
      if (sizes === 2) {
        finish();
      }
      return screen.size();
    },
  });
  await settle();
  assert.deepEqual(screen.commands, [
    LAYOUT_PARTS[0]!.close,
    LAYOUT_PARTS[0]!.reopen,
    FOCUS_EDITOR,
  ]);
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
});

test("a bar the reader opened again meanwhile is not closed by the reopen", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  const finish = layout.open(screen.meter());
  await settle();
  screen.open.sideBar = true;
  finish();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
});

test("with no webview left to measure, a part is opened without toggling", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  let alive = true;
  const base = screen.meter();
  const finish = layout.open({
    size: async () => (alive ? base.size() : undefined),
    change: async (from) => (alive ? base.change(from) : undefined),
  });
  await settle();
  // The graph panel is disposed, and the reader had opened the side bar again.
  alive = false;
  screen.open.sideBar = true;
  finish();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
  const reopening = screen.commands.slice(3);
  assert.ok(
    reopening.every((command) => !command.includes("toggle")),
    reopening.join(),
  );
});

test("a note in a window of its own: nothing grows, so nothing is reopened", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  screen.detached = true;
  const { layout } = layoutOn(screen);
  const finish = layout.open(screen.meter());
  await settle();
  finish();
  await settle();
  assert.deepEqual(openParts(screen), []);
});

test("two views open at once close the parts once and open them when the last one finishes", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  let measured = 0;
  const base = screen.meter();
  const counting = {
    ...base,
    size: async () => {
      measured += 1;
      return base.size();
    },
  };
  const first = layout.open(counting);
  await settle();
  const measuredByFirst = measured;
  const second = layout.open(counting);
  await settle();
  assert.equal(measured, measuredByFirst, "the second view is not measured");
  first();
  await settle();
  assert.deepEqual(openParts(screen), [], "still hidden for the second view");
  second();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
});

test("the last view to finish may be the first one that opened", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  const first = layout.open(screen.meter());
  const second = layout.open(screen.meter());
  await settle();
  second();
  await settle();
  assert.deepEqual(openParts(screen), []);
  first();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
});

test("a view opening while another finishes keeps what was closed, and nothing is lost", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  const first = layout.open(screen.meter());
  await settle();
  // Hold the restore after its first command, then open the next view.
  let release = () => {};
  let held = false;
  screen.gate = async () => {
    if (!held && screen.commands.length > 3) {
      held = true;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
  };
  first();
  await settle();
  assert.ok(held, "the restore is under way");
  const second = layout.open(screen.meter());
  release();
  screen.gate = undefined;
  await settle();
  assert.deepEqual(openParts(screen), [], "hidden again for the second view");
  second();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
});

test("finishing twice restores once", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout } = layoutOn(screen);
  const finish = layout.open(screen.meter());
  await settle();
  finish();
  finish();
  await settle();
  const toggles = screen.commands.filter((command) =>
    command.includes("toggle"),
  );
  assert.equal(toggles.length, 3);
});

test("a part whose close command fails is neither recorded nor reopened", async () => {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const { layout, warnings } = layoutOn(screen);
  const failing = createInspectLayout({
    run: async (command) => {
      if (command === LAYOUT_PARTS[1]!.close) {
        throw new Error("no such command");
      }
      return screen.run(command);
    },
    warn: (message, error) => warnings.push([message, error]),
  });
  void layout;
  const finish = failing.open(screen.meter());
  await settle();
  finish();
  await settle();
  assert.equal(warnings.length, 1);
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
  assert.ok(!screen.commands.includes(LAYOUT_PARTS[1]!.reopen));
});
