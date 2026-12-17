# PortMyChat — Project Continuity Scratchpad

- **Repository:** `/Users/bhargav/ProjectsSpace/applications/portmychat`
- **Branch:** `feat/milestone-a-reconcile` (branched from `upstream-portmychat-1.0` @ `482eaaae7c6fd8962377d24b21a025aad6684087`)
- **Current Phase:** Milestone A Hotfix (`1.1.0-alpha.2` / manifest `1.0.2`)
- **Owner Test Host:** `bhargav-pro` (`renu-air` stays remote console only).
- **Release Acceptance:** PENDING OWNER REVIEW (live ChatGPT A → B → A retest + clipboard/downloads check before independent review on `biggyaan-mini`).

## What `1.1.0-alpha.2` Fixed
- Fixed false-positive `identityStatus = 'ambiguous'` banner on live ChatGPT caused by per-message `data-chatgpt-search-unit-key` values differing across turns in the same conversation.
- Preserved genuine ambiguity checks (`[data-conversation-id]` mismatches or multiple visible `<main>` roots) and stale-DOM blocking across **A → B → A** sidebar switches.

## Release Archives (`bhargav-pro`)
- Latest Alpha ZIP: `/Users/bhargav/ProjectsSpace/applications/portmychat/release/portmychat-v1.1.0-alpha.2.zip`
- Preserved Prior ZIPs: `portmychat-v0.1.0.zip`, `portmychat-v0.2.0.zip`, `portmychat-v0.2.1.zip`, `portmychat-v1.1.0-alpha.1.zip`
- Evidence Directory: `/Users/bhargav/ProjectsSpace/evidence/milestone-a2-20261217-portmychat/`

## Single Next Step
- Owner extracts `release/portmychat-v1.1.0-alpha.2.zip` on `bhargav-pro`, loads `portmychat-v1.1.0-alpha.2/` unpacked in Chrome (disabling `1.1.0-alpha.1`), tests live ChatGPT **A → B → A** sidebar switch + Copy + `.md`/`.pmc.json` downloads, and clears `HANDOFF: 015` (Milestone B or Codex review).
