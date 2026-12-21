# macOS Look Up

Look Up shows the Dictionary entry of a word, as Preview does. It is the
plugin `pdfLookUp`, on by default where the viewer runs on macOS
(`vscodian.pdf.lookUp.enabled`; it does nothing on Windows and Linux, and in
a remote window it follows the Mac the viewer is on, see below).

## What works natively, and what is a fallback

| Gesture | Works? | How |
| --- | --- | --- |
| Force click (hard press) or three-finger tap, in VS Code and Cursor | **Yes**, the system's own popover, unverified on a Mac | Chromium never tells a webpage about the force of a click: on a force click (with the system's Look Up gesture set to "Force Click with one finger") or a three-finger tap, it reads the word under the pointer from the page's DOM and shows the Dictionary popover itself. This viewer draws pages as images, so there was no text to read. While Look Up is on, the viewer now puts the word the pointer rests on (or presses) into the page as invisible text, stretched over the word's glyphs (`look-up-word.tsx`), so Chromium finds it. The text sits just above the page picture and below links and annotations, so those keep their clicks; it never becomes a DOM selection (its `selectstart` is cancelled). |
| Force click in WebKit (Safari, and the desktop app on the `hosts-snapshot-2026-11-21` branch; not VS Code, which is Chromium) | **Fallback** | WebKit fires `webkitmouseforcedown`: the viewer finds the word from the PDF's glyph boxes and the extension opens `dict://<word>` in the Dictionary app. |
| Right-click → **Look Up** | **Fallback**, works wherever the menu does | The menu is available when Look Up is enabled on macOS. Its command resolves the saved right-click point, then opens Dictionary for that word. Blank space does nothing. A later hover cannot replace the clicked word, and scrolling or new reader input cancels the old target. |

The right-click entry and the WebKit fallback open the Dictionary app
(`dict://`); only the native gesture shows the small popover, because
Electron's `webContents.showDefinitionForSelection()` is not exposed to
extensions.

## Remote windows

In a Remote SSH or dev container window, VSCodian runs in an extension
host on the remote machine (Linux, say) while the viewer, and the
Dictionary app, are on the reader's Mac. So Look Up goes by the OS the
viewer runs on, not the extension host's:

- Each viewer page says whether it runs on macOS in its `ready` message
  (`mac`, from `navigator.userAgentData.platform`, else `navigator.platform`;
  `isMacClient`). `parseViewerMessage` requires a boolean there.
- The panel keeps that (`host/viewer/panel-look-up.ts`) and tells the plugin
  (`panels.onDidReportClient`), which turns Look Up on for that viewer when
  the setting is on and the viewer, or the extension host, runs on macOS
  (`lookUpEnabled`). The host's own platform still counts, so a local Mac
  does not depend on the viewer's report. A Mac host whose viewer is not on
  a Mac (Remote SSH from Windows to a Mac) also gets Look Up on; there the
  menu item is gated off by VS Code's UI-side `isMac`, and
  `webkitmouseforcedown` is WebKit's, not Chromium's, so all that happens is
  the hidden word in the page.
- The `lookUp` host message re-sends the state after every load, as before.
- The extension still builds the `dict://` URL from a word it has checked
  (`isLookUpWord`) and hands it to `vscode.env.openExternal`. VS Code's
  Remote Extensions guide says that call "delegates opening to the client,
  subject to opener behavior and applicable restrictions" and launches the
  default registered application on the local operating system for the URI
  ([Opening something in a local browser or application](https://code.visualstudio.com/api/advanced-topics/remote-extensions#opening-something-in-a-local-browser-or-application)).
  Reading microsoft/vscode at `b907200` agrees: the extension host's call
  goes through `extHostWindow.openUri` to `MainThreadWindow.$openUri`, which
  lives in the workbench (the client side), then the opener service, and for
  a URL that is not http or https to `shell.openExternal` in the Electron
  main process (`src/vs/workbench/api/common/extHostWindow.ts` line 87,
  `.../api/browser/mainThreadWindow.ts` line 58,
  `src/vs/editor/browser/services/openerService.ts` lines 191 and 293,
  `src/vs/workbench/electron-browser/window.ts` line 914,
  `src/vs/platform/native/electron-main/nativeHostMainService.ts` lines 833
  and 892). The trusted-domain check and the localhost tunnel resolver skip
  anything that is not http or https. Neither the guide nor the code names
  custom schemes such as `dict:`, and it has not been run on a Mac.
- The viewer is untrusted: what it says about its OS decides only whether
  `dict:<one checked word>` is opened, and it would be opened on the
  viewer's own machine, where nothing handles it if it is not a Mac.

## Verifying on a Mac

Unit and browser tests cover the word finder (`wordGlyphRange`, `coreWord`,
`glyphRangeBox`), the hidden word (it is the text Chromium finds at the
pointer, it follows the pointer, drags and double clicks still select the
PDF's text, links and marks keep their clicks), the viewer's event
wiring (force click and context menu messages) and the plugin's on/off
switch. Only a real Mac can show the popover:

1. In System Settings → Trackpad, set Look up & data detectors to "Force
   Click with one finger".
2. Open a PDF in VS Code on macOS, rest the pointer on a word and press hard.
   The Dictionary popover opens on that word.
3. Right-click a word and choose **Look Up**: the Dictionary app opens at it.
4. Set `vscodian.pdf.lookUp.enabled` to `false`: the menu entry disappears and
   a hard press finds nothing.
5. In a Remote SSH window to a Linux machine, open a PDF there and repeat
   steps 2 and 3: they work on the Mac as in a local window. (Unverified: no
   Mac was at hand when this was written.)

## Design

- `src/shared/look-up.ts`: pure word finding, URL, the viewer's OS
  (`isMacClient`) and the enable rule (`lookUpEnabled`), unit tested.
- `src/webview/look-up.ts`: the events; off until the host sends `lookUp { enabled }`.
- `src/webview/look-up-target.ts`, `src/webview/look-up-word.tsx`: the word
  under the pointer, shown in its page as invisible text.
- `src/host/viewer/panel-look-up.ts`: per viewer, whether Look Up is on and
  whether the viewer runs on macOS (its `ready`).
- `src/extension/plugins/pdfLookUp`: the plugin; stopping it switches every viewer's side off.
