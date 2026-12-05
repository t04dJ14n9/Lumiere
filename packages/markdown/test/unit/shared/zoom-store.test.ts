import test from "node:test";
import assert from "node:assert/strict";
import { ZoomStore } from "../../../src/shared/zoom-store";

test("a key nobody zoomed has the default", () => {
  assert.equal(new ZoomStore().zoomOf("a"), 100);
  assert.equal(new ZoomStore(150).zoomOf("a"), 150);
});

test("a zoom belongs to its key: identical sources share it, an edited source starts again", () => {
  const store = new ZoomStore();
  const source = "graph TD\n  A --> B";
  store.set(source, 200);
  assert.equal(store.zoomOf("graph TD\n  A --> B"), 200);
  assert.equal(store.zoomOf("graph TD\n  A --> C"), 100);
});

test("set holds a zoom between 25 % and 400 %", () => {
  const store = new ZoomStore();
  store.set("a", 1000);
  assert.equal(store.zoomOf("a"), 400);
  store.set("a", 1);
  assert.equal(store.zoomOf("a"), 25);
});

test("everything drawn for a key hears its zoom change, nothing else does", () => {
  const store = new ZoomStore();
  const heard: string[] = [];
  store.subscribe("a", (percent) => heard.push(`first ${percent}`));
  store.subscribe("a", (percent) => heard.push(`twin ${percent}`));
  store.subscribe("b", (percent) => heard.push(`other ${percent}`));
  store.set("a", 150);
  assert.deepEqual(heard, ["first 150", "twin 150"]);
});

test("a listener that stopped hears nothing", () => {
  const store = new ZoomStore();
  const heard: number[] = [];
  const stop = store.subscribe("a", (percent) => heard.push(percent));
  store.set("a", 110);
  stop();
  stop();
  store.set("a", 125);
  assert.deepEqual(heard, [110]);
});

test("a stale stop does not drop the listeners that came after it", () => {
  const store = new ZoomStore();
  const stop = store.subscribe("a", () => {});
  stop();
  const heard: number[] = [];
  store.subscribe("a", (percent) => heard.push(percent));
  stop();
  store.set("a", 125);
  assert.deepEqual(heard, [125]);
});

test("reset forgets the zoom, so the key follows the default again", () => {
  const store = new ZoomStore(150);
  const heard: number[] = [];
  store.subscribe("a", (percent) => heard.push(percent));
  store.set("a", 200);
  store.reset("a");
  assert.equal(store.zoomOf("a"), 150);
  store.setDefault(75);
  assert.equal(store.zoomOf("a"), 75);
  assert.deepEqual(heard, [200, 150, 75]);
});

test("resetting a key that was not zoomed changes and tells nobody", () => {
  const store = new ZoomStore();
  const heard: number[] = [];
  store.subscribe("a", (percent) => heard.push(percent));
  store.reset("a");
  assert.deepEqual(heard, []);
});

test("a new default reaches the keys that were not zoomed, and leaves the zoomed ones", () => {
  const store = new ZoomStore();
  const heard: string[] = [];
  store.subscribe("plain", (percent) => heard.push(`plain ${percent}`));
  store.subscribe("zoomed", (percent) => heard.push(`zoomed ${percent}`));
  store.set("zoomed", 200);
  heard.length = 0;
  store.setDefault(150);
  assert.deepEqual(heard, ["plain 150"]);
  assert.equal(store.zoomOf("zoomed"), 200);
});

test("a zoom set to the default is still the key's own: a later default leaves it", () => {
  const store = new ZoomStore();
  store.set("a", 100);
  store.setDefault(150);
  assert.equal(store.zoomOf("a"), 100);
});

test("setDefault clamps, and does nothing for a default it already has", () => {
  const store = new ZoomStore();
  const heard: number[] = [];
  store.subscribe("a", (percent) => heard.push(percent));
  store.setDefault(100);
  assert.deepEqual(heard, []);
  store.setDefault(1000);
  assert.deepEqual(heard, [400]);
});

test("a listener may stop itself while it is told", () => {
  const store = new ZoomStore();
  const heard: string[] = [];
  const stop = store.subscribe("a", () => {
    heard.push("once");
    stop();
  });
  store.subscribe("a", () => heard.push("twin"));
  store.set("a", 125);
  store.set("a", 150);
  assert.deepEqual(heard, ["once", "twin", "twin"]);
});

test("the width a drawing had at 100 % is kept with the zoom, for the key", () => {
  const store = new ZoomStore();
  assert.equal(store.baseOf("a"), undefined);
  store.set("a", 150);
  store.setBase("a", 700);
  store.set("a", 200);
  assert.equal(store.baseOf("a"), 700);
  assert.equal(store.baseOf("b"), undefined);
});

test("the kept width is forgotten when the zoom returns to 100 %, by a step or by reset", () => {
  const store = new ZoomStore();
  store.set("a", 110);
  store.setBase("a", 700);
  store.set("a", 100);
  assert.equal(store.baseOf("a"), undefined);
  store.set("a", 110);
  store.setBase("a", 700);
  store.reset("a");
  assert.equal(store.baseOf("a"), undefined);
});
