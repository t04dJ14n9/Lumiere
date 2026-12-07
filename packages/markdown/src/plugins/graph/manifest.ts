import { Schema } from "@workshop/core";
import { defineManifest } from "../../shared/manifest";
import { DEFAULT_DEPTH, MAX_DEPTH, MIN_DEPTH } from "./depth";

export const config = Schema.object({
  maxNodes: Schema.number()
    .min(1)
    .max(2000)
    .default(2000)
    .description("Hard cap on notes drawn in the vault graph."),
  maxEdges: Schema.number()
    .min(1)
    .max(20000)
    .default(20000)
    .description("Hard cap on aggregated links drawn in the vault graph."),
  defaultMode: Schema.union(["global", "local"])
    .default("global")
    .description("Open the vault graph in global or local mode."),
  localDepth: Schema.number()
    .min(MIN_DEPTH)
    .max(MAX_DEPTH)
    .default(DEFAULT_DEPTH)
    .description(
      "How many hops a local graph includes, as Obsidian's Depth slider.",
    ),
  colorBy: Schema.union(["type", "folder", "tag"])
    .default("type")
    .description("Color graph notes by type, folder or first tag."),
});

export default defineManifest({
  id: "graph",
  title: "Vault Graph",
  description:
    "Draw a vault's notes as a directed graph in a panel of its own.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host"],
  capabilities: ["commands", "vaultIndex", "navigation"],
  needs: ["panels"],
  config,
  contributes: {
    commands: [
      {
        id: "graph.open",
        title: "Open Vault Graph",
        scope: "workbench",
      },
      {
        id: "graph.chooseVault",
        title: "Choose Vault for Graph",
        scope: "workbench",
      },
    ],
  },
} as const);
