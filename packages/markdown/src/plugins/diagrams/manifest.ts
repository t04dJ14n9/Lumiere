import { Schema } from "@workshop/core";
import { defineManifest } from "../../shared/manifest";
import {
  ZOOM_DEFAULT,
  ZOOM_MAX,
  ZOOM_MIN,
  zoomSetting,
} from "../../shared/zoom";

export const config = Schema.object({
  zoom: new Schema<number>((value) => zoomSetting(value), {
    type: "number",
    minimum: ZOOM_MIN,
    maximum: ZOOM_MAX,
  })
    .default(ZOOM_DEFAULT)
    .description(
      "The zoom, in percent, a Mermaid diagram in a note starts at (25–400; default 100, its size). A diagram zoomed with its buttons or Ctrl/Cmd and the wheel keeps that zoom until the note closes, so changing this setting leaves it alone. Applies immediately.",
    ),
});

export default defineManifest({
  id: "diagrams",
  title: "Diagrams",
  description:
    "Render Mermaid diagrams; Allow enables HTML labels after a failed guard.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["rendering"],
  config,
});
