# Webflow Class Sync

Webflow Class Sync is a Chrome extension for Webflow Designer project URLs such as `https://ruh-care.design.webflow.com/*`. It inspects supported Webflow JSON clipboard payloads during paste, looks for exact class-name matches in the current project, and removes incoming style definitions for those matches when the browser exposes a safe clipboard-mutation path.

Current behavior:

- runs only on `https://*.design.webflow.com/*`
- lets you enable or disable sync from the popup
- ignores plain text, SVG, images, malformed JSON, and unsupported clipboard payloads
- attempts exact-match class sync for supported Webflow payloads
- shows a toast for successful syncs and valid no-sync Webflow pastes
- falls back to normal paste if class discovery or clipboard mutation is not safe

## Local Setup

1. Install dependencies with `npm install`.
2. Build the extension with `npm run build`.
3. Load the unpacked extension from the generated `dist/` directory in Chrome.

## Development Commands

- `npm run build` builds a production-ready local bundle into `dist/`.
- `npm run build:watch` rebuilds on file changes.
- `npm run test` runs the Jest test suite.
- `npm run test:watch` reruns tests in watch mode.
- `npm run typecheck` runs TypeScript without emitting files.

## Load Unpacked

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Select Load unpacked.
4. Choose the `dist/` folder after running `npm run build`.

## Current Runtime Surface

- `content/content-script.js` loads only on `https://*.design.webflow.com/*`.
- `content/webflow-bridge.js` is available as an injectable page-context helper.
- `popup/popup.html` provides the extension popup shell for the class sync toggle.

## Verification Notes

Once dependencies are installed, verify the scaffold with:

- `npm run build`
- `npm run test`
- `npm run typecheck`

## Manual Verification

1. Run `npm run build`.
2. Reload the unpacked extension from `dist/` in `chrome://extensions`.
3. Open a Webflow Designer project URL such as `https://ruh-care.design.webflow.com/?pageId=...`.
4. Confirm the popup toggle reflects the last saved enabled or disabled state.
5. With sync enabled, paste a supported Webflow component whose classes already exist locally.
6. Confirm duplicate classes are not introduced when event clipboard mutation is allowed and a sync toast appears.
7. Paste a supported Webflow component whose classes do not exist locally.
8. Confirm the paste completes and shows `Paste completed successfully.`
9. Paste plain text or malformed clipboard JSON.
10. Confirm the extension stays silent and normal paste behavior continues.
11. Disable sync from the popup and repeat a supported Webflow paste.
12. Confirm the extension does not attempt sync behavior while disabled.
