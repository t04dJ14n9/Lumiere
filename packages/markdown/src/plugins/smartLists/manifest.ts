import { defineManifest } from "../../shared/manifest";
import { Schema } from "@workshop/core";
export const config = Schema.object({});
export default defineManifest({
  id: "smartLists",
  title: "Smart lists",
  description:
    "Press Enter to continue a list, task or quote, and Enter on an empty item to leave it.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["editing"],
  config,
} as const);
