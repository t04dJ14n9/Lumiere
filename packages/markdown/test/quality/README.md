# Quality checks

Every pull request must keep scrolling smooth and notes quick to open.
`pnpm test:quality` checks both, and CI's `quality` job runs it as a merge
gate (AGENTS.md, "Merge gate").

## What is checked

| Check | Where | Guards against |
| --- | --- | --- |
| No wheel or touch listener that is not passive, anywhere in the page | `scroll.quality.ts` | Chromium waiting on the page before every scroll gesture (two such listeners before #410) |
| Text holds still while blocks render: 12 steps down, a far jump, 8 steps up, and a block across the top edge growing by 200 px | `scroll.quality.ts` | Text jumping under the reader (213 px after a far jump during #410) |
| A flick straight after opening a 40-section note with diagrams: worst frame and frames over 50 ms | `scroll.quality.ts` | Stalls in the first scroll (125 to 151 ms frames before #410) |
| Scrolling and jumping through a 1 MB note: longest task | `scroll.quality.ts` | Parsing the whole note inside a scroll update (139 ms before #410) |
| First paint, and every feature loaded, for a small note, a 16,000-block note and a note with diagrams | `open.quality.ts` | Slower opening in the webview |
| Times every block is drawn again while a note opens, with a vault's property types and a collapsed sheet, in a note with and without properties | `open.quality.ts` | The host's answers about property types and the collapsed sheet redrawing every block twice on every open (#937) |
| The real Markdown host on an in-memory vault of 3,000 and 30,000 files: bytes sent to an open note per vault change, host work per change, and `ready` in the large vault | `large-vault.test.ts` | Work that grows with the vault (megabytes per change and seconds of host time in the CVM's 126,000-file vault, October 2026) |
| The Local Graph pane on the real host, 3,000 files with 1,000 linked notes: a prose edit in the focused note, through the parse queue, reads no file list and no links and sends nothing; a hidden pane reads nothing on a note switch and a link edit. Activation (pane collapsed and restored expanded) and the first drawing are recorded, not budgeted | `local-graph.test.ts` | A pane that scans the vault on every typing pause, or works while hidden |

The first check looks after a straight wheel. Axis-locked scrolling's listener
(`src/plugins/scrollAxisLock`) is passive then, and only a locked gesture that
carries movement across its axis makes it one that can cancel, until the
gesture's pause; no straight swipe or mouse wheel does. The budget is
unchanged.

The browser checks run the real webview in Chromium with the browser
harness's host (`test/browser/fake-host.ts`); the host check runs the real
host wiring (`src/host/bootstrap.ts`) with fakes for VS Code.

## Budgets

`budgets.ts` holds every budget with the regression it guards. Counts,
bytes and pixels are exact. Times are for the reference machine (an Apple
M-series Mac) and stretch on slower ones by a measured speed factor: the
fastest of nine parses of a fixed 74 KB note (`calibration.ts`, and
`calibrationParseMs` in the harness page), against the reference machine's
time. A fast machine is never given more time than the reference.

Raise a budget only with the owner's approval and the measurement that
shows why. A timing check measures five runs and judges their median
(`samples.ts`), so one run slowed by the machine cannot fail it; there are no
retries. Each record in `quality.json` keeps every run under `runs`.

## Running

```sh
pnpm test:quality
```

Each run appends its measurements to `test-results/quality.json`, one JSON
object per line, so runs can be compared; CI keeps the file as the `quality`
artifact. Run nothing else on the machine at the same time: other work
shows up as slower frames.

The real-editor probes (VS Code and Cursor, over Remote-SSH too) are not
part of this gate: they cannot run in CI. To probe scrolling, open a long note
with a Mermaid diagram, a formula, a table, a callout, an image and code in
each section, then flick straight after opening, step down, jump far and read
upward, and list the wheel and touch listeners that are not passive. To probe
opening in a large vault, use a disposable one of about 100,000 files and
4,000 notes in Git and profile the extension host's CPU while notes open.
Cursor holds each new webview frame for 1 s while Playwright is attached over
CDP, so take timings without it.
