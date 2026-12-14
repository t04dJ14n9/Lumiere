import {
  hasExplicitSetting,
  type Configuration,
} from "../../shared/configuration";
import { OVERRIDE_KEYS } from "./app-settings";
import { CORE_PLUGIN_OVERRIDE_KEYS } from "./core-plugin-settings";

export function isEnabled(
  configuration: Configuration,
  resource: string,
): boolean {
  return (
    configuration.get("preset", "obsidian", resource) === "obsidian" &&
    configuration.get("plugins.obsidianCompat.enabled", true, resource)
  );
}
const SEEDED_KEYS: readonly string[] = [
  ...OVERRIDE_KEYS,
  ...CORE_PLUGIN_OVERRIDE_KEYS,
];

/** An explicit VS Code setting wins even when it equals the default. */
export function canSeedSetting(
  configuration: Configuration,
  key: string,
  resource: string,
): boolean {
  return (
    SEEDED_KEYS.includes(key) &&
    isEnabled(configuration, resource) &&
    !hasExplicitSetting(configuration.inspect(key, resource))
  );
}
