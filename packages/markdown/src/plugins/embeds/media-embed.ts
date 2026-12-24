/** An audio or video embed: a native player, recovered where it cannot play. */
import { t } from "@workshop/l10n";
import type { EmbedLives } from "./embed-lives";
import { mediaRecovery } from "./webm";

export function mountMediaEmbed({
  node,
  target,
  kind,
  url,
  lives,
  measure,
  isActive,
}: {
  node: HTMLElement;
  target: string;
  kind: "audio" | "video";
  url: string;
  lives: EmbedLives<HTMLElement>;
  measure: () => void;
  isActive: () => boolean;
}): void {
  const media = document.createElement(kind);
  media.src = url;
  media.controls = true;
  media.preload = "metadata";
  media.setAttribute("aria-label", target);
  lives.onRelease(
    node,
    mediaRecovery(media, url, (message) => {
      if (isActive()) {
        node.textContent = t("{0}: {1}", target, message);
        measure();
      }
    }),
  );
  lives.onRelease(node, () => {
    media.pause();
    media.removeAttribute("src");
    media.load();
  });
  media.addEventListener("loadedmetadata", measure, {
    signal: lives.signal(node),
  });
  node.replaceChildren(media);
}
