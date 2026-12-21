import test from "node:test";
import assert from "node:assert/strict";
import { attachWebviewView } from "../../../src/shared/host/webview-page";
import { fakeViews, fakeWebviewView } from "./fakes";

// What a consumer of `views.webviewView` sees, over the fake VS Code view.

function recorded() {
  const shown = fakeWebviewView();
  const { view, detach } = attachWebviewView(shown.bare);
  const events: string[] = [];
  view.onPageReady(() => events.push("page"));
  view.webview.onMessage((message) => events.push(`message ${message}`));
  view.onDidChangeVisibility((visible) => events.push(`visible ${visible}`));
  view.onDispose(() => events.push("disposed"));
  return { shown, view, detach, events };
}

test("a page's first message is its handshake, announced before the message", () => {
  const { shown, events } = recorded();
  shown.send("ready");
  shown.send("view");
  assert.deepEqual(events, ["page", "message ready", "message view"]);
});

test("a view shown again after hiding has a new page, and only then", () => {
  const { shown, events } = recorded();
  shown.send("ready");
  shown.show();
  shown.send("view");
  shown.hide();
  shown.show();
  shown.send("ready");
  assert.deepEqual(events, [
    "page",
    "message ready",
    "visible true",
    "message view",
    "visible false",
    "visible true",
    "page",
    "message ready",
  ]);
});

test("setting the HTML loads a new page", () => {
  const { shown, view, events } = recorded();
  shown.send("ready");
  view.webview.setHTML("<p>again</p>");
  shown.send("ready");
  assert.equal(shown.page.html, "<p>again</p>");
  assert.deepEqual(events, ["page", "message ready", "page", "message ready"]);
});

test("the host posts to the page and hears its disposal", () => {
  const { shown, view, events } = recorded();
  view.webview.post({ kind: "snapshot" });
  shown.dispose();
  assert.deepEqual(shown.page.posted, [{ kind: "snapshot" }]);
  assert.deepEqual(events, ["disposed"]);
});

test("a disposed view's handle drops its listeners after announcing it", () => {
  const { shown, events } = recorded();
  shown.dispose();
  shown.dispose();
  assert.deepEqual(events, ["disposed"]);
});

test("a detached handle hears nothing more", () => {
  const { shown, detach, events } = recorded();
  detach();
  shown.send("ready");
  shown.hide();
  shown.dispose();
  assert.deepEqual(events, []);
});

test("the fake host resolves a registered webview view on demand", () => {
  const fake = fakeViews();
  const resolved: string[] = [];
  const stop = fake.views.webviewView("vscodian.markdown.pane", {
    resolve(view) {
      view.webview.setHTML(`<p>${view.webview.cspSource}</p>`);
      view.webview.onMessage((message) => resolved.push(String(message)));
    },
  });
  assert.deepEqual(resolved, []);
  const shown = fake.resolveWebviewView("vscodian.markdown.pane");
  shown.send("ready");
  assert.equal(shown.page.html, "<p>csp://webview</p>");
  assert.deepEqual(resolved, ["ready"]);
  void stop();
  shown.send("view");
  assert.deepEqual(resolved, ["ready"]);
  assert.throws(() => fake.resolveWebviewView("vscodian.markdown.pane"));
});
