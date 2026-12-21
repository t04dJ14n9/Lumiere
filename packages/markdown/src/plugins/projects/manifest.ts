import { defineManifest } from "../../shared/manifest";
import { contributionId } from "../../shared/setting-schema";
import { viewReadyContext } from "../../shared/view-context";

export const VIEW_ID = contributionId("projects");
export const OPEN_COMMAND = `${VIEW_ID}.open`;

export default defineManifest({
  id: "projects",
  title: "Projects",
  description:
    "Browse resource maps, project notes and archives in the Projects view.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host"],
  capabilities: ["vaultIndex", "navigation", "views"],
  contributes: {
    views: [
      {
        id: "projects",
        name: "Projects",
        scope: "workbench",
        container: "vscodian",
        visibility: "visible",
        when: viewReadyContext(VIEW_ID),
      },
    ],
  },
} as const);
