# PortMyChat (Chrome Extension MV3)

Local-first Chrome Extension (Manifest V3) combining PortMyChat's per-tab floating overlay, Simple/Advanced filters, visible-page long-chat loader, Settings, Stash, Media ZIP, and Print/PDF with conversation-identity gating, live ChatGPT/CodeMirror & Claude/Gemini capture fixes, default-ON redaction, and versioned `pmc.v1` JSON.

## Milestone A (`1.1.0-alpha.1`)
- **Removed Exact Loading:** All capture runs strictly through user-visible DOM inspection/scrolling (`sitedata.js` and `/api/auth/session` / `/backend-api/` removed).
- **Conversation Identity Gate:** Binds URL conversation ID, visible container, and turns; invalidates stale captures immediately on sidebar switches and blocks Copy/Export/Stash/Insert on stale or ambiguous state.
- **Default Redaction & `pmc.v1`:** 7-category secret/PII masking applied across preview, clipboard, exports, print, and explicit stash.

## Checks (`bhargav-pro`)
```bash
npm run check
npm test
npm run test:e2e
npm run package
```
