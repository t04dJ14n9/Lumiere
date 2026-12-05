import test from "node:test";
import assert from "node:assert/strict";
import { protocol } from "../../../src/plugins/graph/protocol";
import { createInspectLayout } from "../../../src/plugins/inspectLayout/layout";
import { serveViewSize } from "../../../src/webview/ui/view-size";
import type { SizedWindow } from "../../../src/webview/ui/view-size";
import { LayoutScreen } from "../../support/layout-screen";
import type { ScreenPart } from "../../support/layout-screen";
import { VIEW, graphFixture, tick } from "./fixture";
import type { FakeGraphPanel } from "./fixture";

const NOTES = { "A.md": "[[B]]\n", "B.md": "# B\n" };
const ALL_OPEN = { sideBar: true, auxiliaryBar: true, panel: true };

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) {
    await tick();
  }
}

function openParts(screen: LayoutScreen): ScreenPart[] {
  return (Object.keys(screen.open) as ScreenPart[]).filter(
    (part) => screen.open[part],
  );
}

/** The graph over a window whose parts a model tracks, and a page that reports that window's size. */
async function graphInWindow() {
  const screen = new LayoutScreen({ ...ALL_OPEN });
  const layout = createInspectLayout({
    run: (command) => screen.run(command),
    warn() {},
  });
  const fixture = await graphFixture(NOTES, layout);
  const serve = (opened: FakeGraphPanel) =>
    serveViewSize(opened.page, {
      get innerWidth() {
        return screen.size().width;
      },
      get innerHeight() {
        return screen.size().height;
      },
      addEventListener() {},
      removeEventListener() {},
    } as unknown as SizedWindow);
  return { screen, fixture, serve, layout };
}

test("the graph's page closes the window's parts when it is ready, and its panel closing opens them again", async (t) => {
  const { screen, fixture, serve } = await graphInWindow();
  t.after(() => fixture.root.dispose());
  const opened = await fixture.open();
  serve(opened);
  assert.deepEqual(
    openParts(screen),
    ["sideBar", "auxiliaryBar", "panel"],
    "nothing closes before the page is up",
  );
  await opened.page.call(protocol, "ready", VIEW);
  await settle();
  assert.deepEqual(openParts(screen), []);
  opened.panel.dispose();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
  assert.ok(
    !screen.commands.some((command) => command.includes("toggle")),
    "the panel is gone, so the reopen cannot be checked and must not toggle",
  );
});

test("the page is ready again when its panel is shown again: the parts are not measured again", async (t) => {
  const { screen, fixture, serve } = await graphInWindow();
  t.after(() => fixture.root.dispose());
  const opened = await fixture.open();
  serve(opened);
  await opened.page.call(protocol, "ready", VIEW);
  await settle();
  const commands = screen.commands.length;
  await opened.page.call(protocol, "ready", { ...VIEW, saved: true });
  await settle();
  assert.equal(screen.commands.length, commands);
  opened.panel.dispose();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
});

test("stopping the graph plugin with its panel open opens the parts again", async (t) => {
  const { screen, fixture, serve } = await graphInWindow();
  const opened = await fixture.open();
  serve(opened);
  await opened.page.call(protocol, "ready", VIEW);
  await settle();
  assert.deepEqual(openParts(screen), []);
  await fixture.root.dispose();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
  void t;
});

test("a panel closed before its page was ready closes nothing", async (t) => {
  const { screen, fixture } = await graphInWindow();
  t.after(() => fixture.root.dispose());
  const opened = await fixture.open();
  opened.panel.dispose();
  await settle();
  assert.deepEqual(screen.commands, []);
});

test("the graph and a note's view share the one record: the parts open when the last of them finishes", async (t) => {
  const { screen, fixture, serve, layout } = await graphInWindow();
  t.after(() => fixture.root.dispose());
  const opened = await fixture.open();
  serve(opened);
  await opened.page.call(protocol, "ready", VIEW);
  await settle();
  const commands = screen.commands.length;
  const finishNote = layout.open(screen.meter());
  await settle();
  assert.equal(screen.commands.length, commands, "no second closing");
  opened.panel.dispose();
  await settle();
  assert.deepEqual(openParts(screen), [], "still closed for the note's view");
  finishNote();
  await settle();
  assert.deepEqual(openParts(screen), ["sideBar", "auxiliaryBar", "panel"]);
});
