# PortMyChat — Project Continuity Scratchpad

- **Repository:** `/Users/bhargav/ProjectsSpace/applications/portmychat`
- **Branch:** `feat/beta-1.2-scrutiny` (branched from `feat/milestone-a-reconcile` @ `e26779405059b1adc2f708930f2c163c7075ac92`)
- **Current Phase:** **1.2.0-beta.2** (manifest `1.2.1`) — All P0, P1 & P2 Review Closures Complete
- **Owner Test Host:** `bhargav-pro` (`renu-air` stays remote console only).
- **Release Acceptance:** PENDING OWNER LIVE CHROME RETEST ON `bhargav-pro` & STORE SUBMISSION HOLD.

## What `1.2.0-beta.2` Closed (from `HANDOFF: 020` Google AI Pro Review)
- **P0:** Continuous URL polling during active loads + irreversible `AbortController` cancellation of `settle()`/`checkpoint()` across `A → B → A` + panel `MSG.STOP` + `knownThreads` / `sawNavAwayFrom` return validation.
- **P1s (all 5):** Full-text + media hash & slot-based deduplication keeping identical/shared-prefix turns distinct; JSON-quoted secret + Markdown URL query redaction, redacted ZIP names, and permission-denied PDF zero-remote placeholders; empty `toMarkdown()` preservation without raw-text leak; 4-level coverage accuracy (`NON_TEXT_ATTACHMENTS` decoupled, repeated turn indices deduped, start index `> 1` caught, scoped spinners/collapsed); selector-priority `composer.js` targeting + ambiguity stop + `\u200b` trim.
- **P2s (all 4):** Pool B/D reasoning exclusion order; streaming 50 MiB cap + `SIZE_LIMIT` propagation; image-only PDF permission check + safe `new URL`; HTML `&amp;` decode before PDF image lookup + `href/strategy/thinking` cache invalidation.

## Release Archives (`bhargav-pro`)
- Latest Beta ZIP: `/Users/bhargav/ProjectsSpace/applications/portmychat/release/portmychat-v1.2.0-beta.2.zip`
- Preserved Prior ZIPs: `portmychat-v0.1.0.zip` .. `portmychat-v1.2.0-beta.1.zip`
- Evidence Directory: `/Users/bhargav/ProjectsSpace/evidence/beta-1.2.0-beta2-20261217-portmychat/`

## Single Next Step
- Owner loads `release/portmychat-v1.2.0-beta.2.zip` on `bhargav-pro`, starts with **A → B → A while Load full chat is running**, verifies live ChatGPT capture + Copy/`.md`/`.pmc.json`, and keeps Chrome Web Store submission pending explicit GO.
