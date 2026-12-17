# PortMyChat — Project Continuity Scratchpad

- **Repository:** `/Users/bhargav/ProjectsSpace/applications/portmychat`
- **Branch:** `feat/beta-1.2-scrutiny` (branched from `feat/milestone-a-reconcile` @ `e26779405059b1adc2f708930f2c163c7075ac92`)
- **Current Phase:** **1.2.0-beta.1** (manifest `1.2.0`) — 3-Pass Principal Engineering Scrutiny Complete
- **Owner Test Host:** `bhargav-pro` (`renu-air` stays remote console only).
- **Release Acceptance:** PENDING OWNER LIVE CHROME TEST & POST-3:58 PM INDEPENDENT CODEX REVIEW ON `biggyaan-mini`.

## Summary of 3 Scrutiny Passes (`1.2.0-beta.1`)
- **Pass 1 (Capture, Loader & Integrity):** Fixed CSS ancestor `visibility: hidden` / `opacity: 0` false rejections in `detect.js`; upgraded ChatGPT `native()` in `sites.js` to clean visibility/chrome BEFORE scoring across classic, `[data-transcript-key]`, `conversation-turn-*`, and 2026 live markers (`[data-response-body]` + `inferRole`); stopped erroneous merging of distinct keyed turns in `extract.js`; added mid-load chat-switch abort, 4-level coverage (`confirmed_complete` / `top_reached_unconfirmed` / `partial` / `visible`), unmounted jump feedback, and 1-click **Copy DOM structure** diagnostics.
- **Pass 2 (UX & Theme):** Added persistent `System / Light / Dark` appearance override (`store.js` v4, Settings UI, live overlay sync, refactored light/dark CSS + 4 coverage badges).
- **Pass 3 (Security, Review & Packaging):** Fixed P1 user-gesture ordering before `chrome.permissions.request()`, added 50 MiB cap to extension-side media fetches, and stripped signed query/fragment tokens from exported media URLs and ZIP `info.json` under redaction. Internal Principal audit complete (0 unfixed P0/P1); external `codex exec` on `biggyaan-mini` hit ChatGPT Plus usage limit until 3:58 PM IST (`claude` CLI unauthenticated on both hosts) and remains queued before Chrome Web Store submission.

## Release Archives (`bhargav-pro`)
- Latest Beta ZIP: `/Users/bhargav/ProjectsSpace/applications/portmychat/release/portmychat-v1.2.0-beta.1.zip`
- Preserved Prior ZIPs: `portmychat-v0.1.0.zip`, `portmychat-v0.2.0.zip`, `portmychat-v0.2.1.zip`, `portmychat-v1.1.0-alpha.1.zip`, `portmychat-v1.1.0-alpha.2.zip`, `portmychat-v1.1.0-alpha.3.zip`
- Evidence Directory: `/Users/bhargav/ProjectsSpace/evidence/beta-1.2.0-20261217-portmychat/`

## Single Next Step
- Owner loads `release/portmychat-v1.2.0-beta.1.zip` on `bhargav-pro` to verify live ChatGPT full-thread capture (using **Advanced options → Detection wrong? Teach it → Copy DOM structure** if any thread still under-detects), **A → B → A** switch, and exports; then run external `codex exec` on `biggyaan-mini` after 3:58 PM IST before Chrome Web Store submission.
