import test from "node:test";
import assert from "node:assert/strict";
import manifest, { config } from "./manifest";

test("the zoom setting defaults to 100 % when it is absent", () => {
  assert.deepEqual(config.parse({}), { zoom: 100 });
});

test("a zoom setting outside 25 to 400 is held in range, so a hand edit does not stop the plugin", () => {
  assert.equal(config.parse({ zoom: 1000 }).zoom, 400);
  assert.equal(config.parse({ zoom: 1 }).zoom, 25);
  assert.equal(config.parse({ zoom: 150 }).zoom, 150);
  assert.equal(config.parse({ zoom: 33.5 }).zoom, 33.5);
});

test("a zoom setting that is not a number is the default", () => {
  assert.equal(config.parse({ zoom: "big" }).zoom, 100);
  assert.equal(config.parse({ zoom: null }).zoom, 100);
  assert.equal(config.parse({ zoom: Number.NaN }).zoom, 100);
});

test("the setting is declared to the Settings editor as a percent from 25 to 400", () => {
  const properties = (
    manifest.config?.toJSONSchema() as {
      properties: Record<string, Record<string, unknown>>;
    }
  ).properties;
  const zoom = properties.zoom!;
  assert.equal(zoom.type, "number");
  assert.equal(zoom.minimum, 25);
  assert.equal(zoom.maximum, 400);
  assert.equal(zoom.default, 100);
  assert.match(String(zoom.description), /immediately/u);
});
