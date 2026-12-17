# PortMyChat — Project Continuity Scratchpad

- **Repository:** `/Users/bhargav/ProjectsSpace/applications/portmychat`
- **Branch:** `feat/milestone-a-reconcile` (branched from `upstream-portmychat-1.0` @ `482eaaae7c6fd8962377d24b21a025aad6684087`)
- **Preserved Local History:** `main`, `feat/phase1-chatgpt-capture`, `feat/phase2-claude-gemini-adapters`, `fix/phase2-live-chatgpt-claude-v021` (`b012fb5debb4ca1b53fa75a25a97605b06fe26c7`)
- **Thread:** `PORTMYCHAT-EXT-MASTER` (Handoff `012` in response to `011`)
- **Current Phase:** Milestone A — Reconciled Integration Alpha (`1.1.0-alpha.1` / manifest `1.0.1`)
- **Owner Test Host:** `bhargav-pro` (`renu-air` stays remote console only; zero local builds/staging on `renu-air`).
- **Release Acceptance:** PENDING OWNER REVIEW (live Chrome verification on `bhargav-pro`, GitHub visibility, and CWS submission all held).

## Milestone A Delivered Scope
- Removed Exact Loading (`sitedata.js`, `/api/auth/session`, `/backend-api/`, `siteData` pref/UI) completely; `Load full chat` uses visible-page DOM scrolling (`loader.js`).
- Added Conversation Identity Gate (`core.js`, `detect.js`, `watch.js`, `content/main.js`, `panel/main.js`, `panel/view.js`): invalidates stale cache immediately on URL change, detects stale-DOM-under-new-URL and multi-ID ambiguity, blocks Copy/Download/Stash/Print, and verifies live tab URL before actions.
- Ported `v0.2.1`: live 2026 ChatGPT selectors + CodeMirror `.cm-line` extraction, Claude shell-`<main>`/multi-paragraph fixes, Gemini `<code-block>`/`<table>` preservation, tightened icon/avatar media filter (`meta.js`), default-ON 7-category redaction (`redact.js`), and `pmc.v1` JSON (`sha256.js` + `format.js`, `sourceUrlIncluded: false`).
- Explicit Stash (`Copy` no longer auto-stashes) and draft-preserving `[contenteditable]` Composer insertion (never submits).

## Remaining Feature Gaps (Post-Milestone A / Milestones B–D)
1. Explicit `System | Light | Dark` theme override in Settings + overlay (currently CSS `prefers-color-scheme` only).
2. 4-level completeness distinction (separating "beginning reached, completeness unconfirmed" cleanly from partial timeout/stop) + explicit feedback when jumping to an unmounted turn.
3. Explicit replace-vs-append prompt on Composer insertion when a destination draft exists (currently appends safely without overwriting).
4. Media ZIP + PDF print-tab binary E2E verification, long-thread performance benchmark, and independent Codex review on `biggyaan-mini`.

## Release Archives (`bhargav-pro`)
- Milestone A Alpha ZIP: `/Users/bhargav/ProjectsSpace/applications/portmychat/release/portmychat-v1.1.0-alpha.1.zip`
- Preserved Prior ZIPs: `portmychat-v0.1.0.zip`, `portmychat-v0.2.0.zip`, `portmychat-v0.2.1.zip`
- Evidence Directory: `/Users/bhargav/ProjectsSpace/evidence/milestone-a-20261217-portmychat/`

## Single Next Step
- Owner extracts `/Users/bhargav/ProjectsSpace/applications/portmychat/release/portmychat-v1.1.0-alpha.1.zip` on `bhargav-pro`, loads `portmychat-v1.1.0-alpha.1/` unpacked in Chrome, runs the short live walkthrough (ChatGPT sidebar switch + CodeMirror, Claude capture + explicit Stash + Composer insert, Gemini code/table + Copy/Export), and returns `HANDOFF: 013`.
