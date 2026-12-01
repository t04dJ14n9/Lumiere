import test from "node:test";
import assert from "node:assert/strict";
import {
  InspectorLayout,
  type LayoutAction,
  type LayoutHost,
} from "./inspector-layout";

interface Workbench {
  sideBar: boolean;
  secondarySideBar: boolean;
  panel: boolean;
  /** Another editor group shares the width. */
  isSplit: boolean;
  isMaximized: boolean;
}

/** A window whose parts take room from the note, as VS Code's do. */
function fakeHost(workbench: Workbench) {
  const ran: LayoutAction[] = [];
  const apply: Record<LayoutAction, () => void> = {
    closeSideBar: () => (workbench.sideBar = false),
    closeSecondarySideBar: () => (workbench.secondarySideBar = false),
    closePanel: () => (workbench.panel = false),
    toggleSideBar: () => (workbench.sideBar = !workbench.sideBar),
    toggleSecondarySideBar: () =>
      (workbench.secondarySideBar = !workbench.secondarySideBar),
    togglePanel: () => (workbench.panel = !workbench.panel),
    // VS Code disables it with a single group.
    toggleMaximizeEditorGroup: () => {
      if (workbench.isSplit) {
        workbench.isMaximized = !workbench.isMaximized;
      }
    },
  };
  const pending: (readonly LayoutAction[])[] = [];
  const host: LayoutHost = {
    run: async (action) => {
      ran.push(action);
      apply[action]();
    },
    size: () => ({
      width:
        1000 -
        (workbench.sideBar ? 200 : 0) -
        (workbench.secondarySideBar ? 300 : 0) -
        (workbench.isSplit && !workbench.isMaximized ? 250 : 0),
      height: 800 - (workbench.panel ? 200 : 0),
    }),
    settled: async () => undefined,
    pending: (restore) => pending.push([...restore]),
  };
  return { host, ran, pending };
}

test("the inspector hides what was open and opens only that again", async () => {
  const workbench = {
    sideBar: true,
    secondarySideBar: true,
    panel: false,
    isSplit: true,
    isMaximized: false,
  };
  const { host, ran } = fakeHost(workbench);
  const layout = new InspectorLayout(host);
  await layout.enter();
  assert.deepEqual(host.size(), { width: 1000, height: 800 });
  ran.length = 0;
  await layout.leave();
  assert.deepEqual(ran, [
    "toggleMaximizeEditorGroup",
    "toggleSecondarySideBar",
    "toggleSideBar",
  ]);
  assert.deepEqual(workbench, {
    sideBar: true,
    secondarySideBar: true,
    panel: false,
    isSplit: true,
    isMaximized: false,
  });
});

test("a group already maximized is maximized again on close", async () => {
  const workbench = {
    sideBar: false,
    secondarySideBar: false,
    panel: true,
    isSplit: true,
    isMaximized: true,
  };
  const { host, ran } = fakeHost(workbench);
  const layout = new InspectorLayout(host);
  await layout.enter();
  ran.length = 0;
  await layout.leave();
  assert.deepEqual(ran, ["toggleMaximizeEditorGroup", "togglePanel"]);
  assert.equal(workbench.panel, true);
  assert.equal(workbench.isMaximized, true);
});

test("the maximize step is undone even when the note reads no growth", async () => {
  const workbench = {
    sideBar: false,
    secondarySideBar: false,
    panel: false,
    isSplit: true,
    isMaximized: false,
  };
  const { host, ran } = fakeHost(workbench);
  // Maximizing moves the webview, which reads 300x150 for a moment.
  const layout = new InspectorLayout({
    ...host,
    size: () =>
      ran.includes("toggleMaximizeEditorGroup")
        ? { width: 300, height: 150 }
        : host.size(),
  });
  await layout.enter();
  await layout.leave();
  assert.equal(workbench.isMaximized, false);
});

test("closing the inspector midway undoes only the steps taken", async () => {
  const workbench = {
    sideBar: true,
    secondarySideBar: true,
    panel: true,
    isSplit: false,
    isMaximized: false,
  };
  const { host, ran } = fakeHost(workbench);
  let release: (() => void) | undefined;
  let calls = 0;
  const layout = new InspectorLayout({
    ...host,
    // Hold after the first step until the inspector has closed.
    settled: () =>
      ++calls === 1
        ? new Promise<void>((resolve) => (release = resolve))
        : Promise.resolve(),
  });
  const entering = layout.enter();
  while (!release) {
    await Promise.resolve();
  }
  const leaving = layout.leave();
  release();
  await Promise.all([entering, leaving]);
  assert.deepEqual(ran, ["closeSideBar", "toggleSideBar"]);
  assert.deepEqual(workbench, {
    sideBar: true,
    secondarySideBar: true,
    panel: true,
    isSplit: false,
    isMaximized: false,
  });
});

test("an inspector closed before the first step changes nothing", async () => {
  const workbench = {
    sideBar: true,
    secondarySideBar: true,
    panel: true,
    isSplit: true,
    isMaximized: false,
  };
  const { host, ran } = fakeHost(workbench);
  const layout = new InspectorLayout(host);
  await Promise.all([layout.enter(), layout.leave()]);
  assert.deepEqual(ran, []);
});

test("a second open while open changes nothing more", async () => {
  const workbench = {
    sideBar: true,
    secondarySideBar: false,
    panel: false,
    isSplit: false,
    isMaximized: false,
  };
  const { host, ran } = fakeHost(workbench);
  const layout = new InspectorLayout(host);
  await layout.enter();
  const count = ran.length;
  await layout.enter();
  assert.equal(ran.length, count);
  await layout.leave();
  await layout.leave();
  assert.equal(ran.filter((action) => action === "toggleSideBar").length, 1);
  assert.equal(workbench.sideBar, true);
});

test("the host always holds what is left to reopen", async () => {
  const workbench = {
    sideBar: true,
    secondarySideBar: true,
    panel: false,
    isSplit: false,
    isMaximized: false,
  };
  const { host, pending } = fakeHost(workbench);
  const layout = new InspectorLayout(host);
  await layout.enter();
  assert.deepEqual(pending.at(-1), [
    "toggleMaximizeEditorGroup",
    "toggleSecondarySideBar",
    "toggleSideBar",
  ]);
  await layout.leave();
  assert.deepEqual(pending.slice(-2), [["toggleSideBar"], []]);
});
