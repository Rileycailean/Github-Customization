# GitHub Canvas — Chrome port

Chrome (Chromium) build of the extension. The Firefox original stays in the
repo root, untouched; this folder is a self-contained copy adapted for Chrome.

## Install (unpacked)

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this `chrome/` folder.
4. Open or reload github.com — changes apply live from the toolbar popup /
   settings side panel.

## What differs from the Firefox build

- `compat.js` (loaded first everywhere): Firefox exposes MV3 promise APIs as
  `browser.*`, Chrome as `chrome.*`. The shim points `browser` at
  `chrome` so the shared code (`content.js`, `options.js`, `popup.js`)
  runs unchanged.
- `manifest.json`: drops Firefox-only `sidebar_action` and
  `browser_specific_settings`; uses Chrome's `side_panel`
  (default path `options.html`) plus the `tabs` and `sidePanel` permissions.
- `popup.js`: the settings button opens the Chrome side panel via
  `sidePanel.open()` (needs the `windows.getCurrent()` id), falling back to
  the full options page. Firefox used `browser.sidebarAction.toggle()`,
  which does not exist in Chrome.
- `popup.html`: copy adjusted from "Firefox sidebar" to "Chrome side panel".

## Keeping the two builds in sync

`content.js`, `defaults.js`, `colorcontrol.js`/`css`, `options.*` and
`popup.css` are copies of the root files. When changing shared behaviour,
apply the change in both places (except the Chrome-only files above).
`tools/check.js` in the repo root checks the Firefox build.
