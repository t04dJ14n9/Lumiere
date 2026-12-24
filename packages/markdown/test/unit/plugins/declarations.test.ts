import test from "node:test";
import assert from "node:assert/strict";
import type { Services } from "@workshop/core";
import * as hostPlugins from "../../../src/plugins/host";
import { HOST_SERVICE_NAMES } from "../../../src/shared/host";
import { webviewPlugins } from "../../support/webview-plugins";
import type { PluginDeclaration } from "../../support/webview-plugins";

/** Services the host or webview root provides, not a plugin. */
const ROOT_SERVICES: readonly (keyof Services)[] = [
  ...HOST_SERVICE_NAMES,
  "vaultSystem",
  "rpc",
  "pluginStates",
  "pdfOutlines",
  "pdfLinkFragments",
  "pdfReading",
  "outlineHub",
];

const sides: [string, () => Promise<PluginDeclaration[]>][] = [
  [
    "host",
    async () => Object.values(hostPlugins) as unknown as PluginDeclaration[],
  ],
  ["webview", webviewPlugins],
];

// A plugin whose required service has no provider never starts, and plugins in
// a cycle through an optional use restart each other for ever, which would hang
// a test that starts them. So this only reads the declarations.
for (const [side, definitions] of sides) {
  test(`${side}: every injected service has one provider, without a cycle`, async () => {
    const plugins = await definitions();
    // null: the root provides it.
    const providers = new Map<keyof Services, PluginDeclaration | null>(
      ROOT_SERVICES.map((service) => [service, null]),
    );
    for (const plugin of plugins) {
      for (const service of plugin.provides ?? []) {
        assert.ok(!providers.has(service), `${service} has two providers`);
        providers.set(service, plugin);
      }
    }
    const checked = new Set<PluginDeclaration>();
    // By definition, not by name: two host plugins are both called "vault".
    const check = (
      plugin: PluginDeclaration,
      path: PluginDeclaration[],
    ): void => {
      const chain = [...path, plugin];
      assert.ok(
        !path.includes(plugin),
        `cycle: ${chain.map(({ name }) => name).join(" -> ")}`,
      );
      if (checked.has(plugin)) {
        return;
      }
      const { required = [], optional = [] } = plugin.inject ?? {};
      for (const service of [...required, ...optional]) {
        const provider = providers.get(service);
        assert.ok(
          provider !== undefined,
          `${plugin.name} injects ${service}, which nothing provides`,
        );
        if (provider && provider !== plugin) {
          check(provider, chain);
        }
      }
      checked.add(plugin);
    };
    assert.ok(plugins.length > 0);
    for (const plugin of plugins) {
      check(plugin, []);
    }
  });
}
