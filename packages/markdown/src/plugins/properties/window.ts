import type { Plugin } from "@workshop/core";
import { filePropertiesViewHost } from "./file-view";
import { propertiesViewHost } from "./view";

/**
 * The window half of `properties`: the All Properties and File Properties
 * views, one plugin because the manifest's switch is keyed by its name.
 */
export const propertiesWindowHost: Plugin = {
  name: "properties",
  inject: {
    required: [
      ...new Set([
        ...(propertiesViewHost.inject?.required ?? []),
        ...(filePropertiesViewHost.inject?.required ?? []),
      ]),
    ],
    optional: [
      ...new Set([
        ...(propertiesViewHost.inject?.optional ?? []),
        ...(filePropertiesViewHost.inject?.optional ?? []),
      ]),
    ],
  },
  async apply(ctx) {
    await propertiesViewHost.apply?.(ctx);
    await filePropertiesViewHost.apply?.(ctx);
  },
};
