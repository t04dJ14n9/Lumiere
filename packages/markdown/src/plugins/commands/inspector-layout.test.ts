import test from "node:test";
import assert from "node:assert/strict";
import { InspectorLayout } from "./inspector-layout";
import type { Cancellation } from "../../shared/rpc/lifecycle";

function fixture(initial = ["SideBar", "Panel"]) {
  const visible = new Set(initial);
  const ran: string[] = [];
  const warnings: string[] = [];
  const store = new Map<string, unknown>();
  const fail = new Set<string>();
  const host = {
    storage: {
      get<T>(key: string, fallback: T): T {
        return (store.get(key) as T) ?? fallback;
      },
      async update(key: string, value: unknown) {
        store.set(key, value);
      },
    },
    async execute(id: string) {
      const command = id.replace("workbench.action.", "");
      ran.push(command);
      if (fail.has(command)) {
        throw new Error(command);
      }
      if (command === "focusActiveEditorGroup") {
        return;
      }
      const match = /^(focus|close)(Sidebar|SideBar|AuxiliaryBar|Panel)$/.exec(
        command,
      );
      assert.ok(match, command);
      const part = match[2] === "Sidebar" ? "SideBar" : match[2]!;
      if (match[1] === "close") {
        visible.delete(part);
      } else {
        visible.add(part);
      }
    },
    warn(message: string) {
      warnings.push(message);
    },
  };
  const panel = {
    id: "one",
    allowed: () => true,
    viewport: async (_token: Cancellation) => ({
      width:
        1200 -
        (visible.has("SideBar") ? 200 : 0) -
        (visible.has("AuxiliaryBar") ? 250 : 0),
      height: 900 - (visible.has("Panel") ? 150 : 0),
    }),
  };
  return {
    host,
    panel,
    layout: new InspectorLayout(host),
    visible,
    fail,
    warnings,
    ran,
  };
}

test("a disabled or inactive inspector and an inspector closed before its first step do nothing", async () => {
  const f = fixture();
  await f.layout.open({ ...f.panel, allowed: () => false });
  const entering = f.layout.open(f.panel);
  await f.layout.close(f.panel.id);
  await entering;
  assert.deepEqual(f.ran, []);
});

test("Inspect leaves group maximization alone, restores only previously open parts, and never toggles a reopened part", async () => {
  for (const initial of [
    [],
    ["SideBar", "Panel"],
    ["AuxiliaryBar"],
    ["SideBar", "AuxiliaryBar", "Panel"],
  ]) {
    const f = fixture(initial);
    await f.layout.open(f.panel);
    await f.layout.open(f.panel);
    assert.deepEqual(f.ran, [
      "closeSidebar",
      "closeAuxiliaryBar",
      "closePanel",
    ]);
    assert.equal(f.visible.size, 0);
    f.visible.add("SideBar"); // Ctrl+B, including when it was hidden before Inspect.
    await f.layout.close("other-panel");
    assert.deepEqual([...f.visible], ["SideBar"]);
    await f.layout.close(f.panel.id);
    const shows = [...initial].reverse().map((part) => `focus${part}`);
    assert.deepEqual(
      f.ran.slice(3),
      initial.length ? [...shows, "focusActiveEditorGroup"] : [],
    );
    assert.deepEqual(f.visible, new Set([...initial, "SideBar"]));
    const count = f.ran.length;
    await f.layout.close(f.panel.id);
    assert.equal(f.ran.length, count);
  }
});

test("tab switch or Ctrl+W during an in-flight close restores without another paint", async () => {
  for (const closePanel of [false, true]) {
    const f = fixture();
    let started!: () => void;
    const measuring = new Promise<void>((resolve) => {
      started = resolve;
    });
    let active = true;
    const entering = f.layout.open({
      ...f.panel,
      allowed: () => active,
      viewport: (token) => {
        if (!f.ran.length) {
          return f.panel.viewport(token);
        }
        started();
        return new Promise((_, reject) =>
          token.onCancel(() => reject(new Error("gone"))),
        );
      },
    });
    await measuring;
    active = false;
    if (closePanel) {
      void f.layout.close(f.panel.id);
    } else {
      f.layout.recheck();
    }
    await entering;
    await f.layout.close();
    assert.deepEqual(f.ran, [
      "closeSidebar",
      "focusSideBar",
      "focusActiveEditorGroup",
    ]);
    assert.deepEqual(f.visible, new Set(["SideBar", "Panel"]));
    assert.deepEqual(f.warnings, []);
  }
});

test("a new owner waits for the outgoing inspector; a stale close cannot release it", async () => {
  const f = fixture(["AuxiliaryBar"]);
  await f.layout.open(f.panel);
  const next = f.layout.open({ ...f.panel, id: "two" });
  await f.layout.close(f.panel.id);
  await next;
  assert.deepEqual(f.ran.slice(3), [
    "focusAuxiliaryBar",
    "focusActiveEditorGroup",
    "closeSidebar",
    "closeAuxiliaryBar",
    "closePanel",
  ]);
  assert.equal(f.visible.size, 0);
  await f.layout.close("two");
  assert.deepEqual(f.visible, new Set(["AuxiliaryBar"]));
});

test("a failed restore does not abandon the remaining parts; activation retries only outstanding work", async () => {
  const f = fixture(["SideBar", "AuxiliaryBar", "Panel"]);
  await f.layout.open(f.panel);
  f.fail.add("focusPanel");
  await f.layout.close(f.panel.id);
  assert.deepEqual(f.visible, new Set(["SideBar", "AuxiliaryBar"]));
  assert.match(f.warnings.join(" "), /panel/);
  f.fail.clear();
  f.ran.length = 0;
  const restarted = new InspectorLayout(f.host);
  await restarted.close();
  assert.deepEqual(f.ran, ["focusPanel", "focusActiveEditorGroup"]);
  f.ran.length = 0;
  await new InspectorLayout(f.host).close();
  assert.deepEqual(f.ran, []);
});

test("reload during Inspect reopens the recorded parts even without a webview close", async () => {
  const f = fixture(["Panel"]);
  await f.layout.open(f.panel);
  await new InspectorLayout(f.host).close();
  assert.deepEqual(f.visible, new Set(["Panel"]));
});

test("measurement failure is logged and conservatively unwinds an unconfirmed close", async () => {
  const f = fixture();
  await f.layout.open({
    ...f.panel,
    viewport: (token) => {
      if (f.ran.length) {
        throw new Error("panel no longer paints");
      }
      return f.panel.viewport(token);
    },
  });
  assert.deepEqual(f.visible, new Set(["SideBar", "Panel"]));
  assert.equal(f.warnings.length, 1);
});

test("a hidden or shrinking viewport is not evidence that the side bar was already closed", async () => {
  for (const width of [0, 900]) {
    const f = fixture();
    await f.layout.open({
      ...f.panel,
      viewport: (token) =>
        f.ran.length
          ? Promise.resolve({ width, height: 750 })
          : f.panel.viewport(token),
    });
    assert.deepEqual(f.ran, [
      "closeSidebar",
      "focusSideBar",
      "focusActiveEditorGroup",
    ]);
    assert.deepEqual(f.visible, new Set(["SideBar", "Panel"]));
    assert.equal(f.warnings.length, 1);
  }
});
