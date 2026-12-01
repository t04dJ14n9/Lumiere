Evidence-only orphan branch for official VS Code Host GUI screenshots of Lumiere issue #1005 / PR #1006.

These images are not part of the product PR and must not be merged to main (Host GUI shots were taken off main in #327).

- docs/pr-screenshots/1005/ — leftover Inspect/Copy/Edit chrome on main 689ef65a vs first fix a1685928. Still valid for that leftover-chrome change; not evidence for later click-path commits.
- docs/pr-screenshots/1006/r2-76e192c9-fail/ — official VS Code Host GUI on 76e192c9: leftover chrome hide worked, but clicking the mermaid language label revealed fenced source. Do not treat as a pass.
- docs/pr-screenshots/1006/r3-6aec97ce/ — official VS Code Host GUI on current head 6aec97ce (VSIX sha256 a80f2245a5178b98d2157ae4c78f1e0ed3478ddeb4b04b9a6a3678c6f1ac0be5): leftover chrome hide and mermaid-language-label / hidden Inspect/Copy clicks keep mermaid rendered.
