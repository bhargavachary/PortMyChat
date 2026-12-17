## 1.2.0-beta.3
- Fix post-load cache wipe caused by mediaInText mismatch between loader.js and scan()
- Capture all mounted elements in take() without nearViewport skipping
- Show N messages captured · K selected and coverage state in panel stats
- Add content-free loader/panel diagnostics

# Changelog

## 1.2.0-beta.2 (2026-12-17) — P0/P1/P2 Independent Review Closures
- **P0:** Made `Load full chat` navigation abort irreversible across rapid `A → B → A` switches (continuous URL polling even while loading, immediate `AbortController` cancellation of `settle()`/`checkpoint()`, panel `MSG.STOP` + stale block, and per-path thread signature verification on return).
- **P1:** Preserved identical/shared-prefix turns via full-text+media hashing and slot-based DOM/position deduplication; closed redaction gaps across JSON-quoted secrets, Markdown links/images, ZIP media filenames/`info.json`, and permission-denied PDF image placeholders (zero remote fetches); kept empty `toMarkdown()` results empty; separated attachment notes from transcript completeness; targeted verified chat composers by selector priority with ambiguity guards.
- **P2:** Fixed ChatGPT reasoning exclusion in Pools B & D, streaming 50 MiB fetch cap propagation, image-only PDF permission requests, HTML-escaped `&` resolution in `markdownToHtml`, and `href`/`strategy`/`thinking` cache invalidation.
## 1.2.0-beta.1 (2026-12-17) — 3-Pass Principal Engineering Scrutiny
- **Pass 1 (Capture & Loader):** Fixed CSS ancestor `visibility: hidden` + `opacity: 0` false rejections; rewrote ChatGPT native adapter to score cleaned/visible candidate pools across classic, transcript-key, conversation-turn, and 2026 live bubble/response markers; stopped erroneous merging of distinct keyed turns; added mid-load chat-switch abort, 4-level coverage truth, unmounted jump feedback, and 1-click `Copy DOM structure` diagnostics.
- **Pass 2 (UX & Theme):** Added persistent `System / Light / Dark` appearance override in Settings synced live to open overlays, and styled all 4 coverage states in both themes.
- **Pass 3 (Security, Review & Verification):** Fixed P1 user-gesture ordering before `chrome.permissions.request`, enforced 50 MiB extension-side media fetch cap, and stripped signed query/fragment tokens from exported media URLs & ZIP `info.json` when redaction is ON; expanded unit + virtualized E2E suites. (External `codex exec` review on `biggyaan-mini` hit ChatGPT Plus quota until 3:58 PM IST and remains queued as final store gate.)
## 1.1.0-alpha.3 (2026-12-17) — Overlay UX & Layout Polish
- Replaced the ambiguous 3-line sliders icon button in the header with an explicit, labeled `Advanced options` checkbox (`#advToggle`) inside a clean top mode bar.
- Increased the floating overlay width and blocked-page fallback popup window by ~14.3% (`420px` → `480px`) and refined card/actionbar/footer spacing to reduce congestion.
## 1.1.0-alpha.2 (2026-12-17) — Milestone A Hotfix
- Fixed false-positive "multiple conversation IDs" warning on live ChatGPT caused by treating per-message `data-chatgpt-search-unit-key` attributes as shared conversation IDs.
- Retained genuine ambiguity detection (`[data-conversation-id]` mismatches and multi-`<main>` containers) and stale-DOM detection across **A → B → A** sidebar switches.
## 1.1.0-alpha.1 (2026-12-17) — Milestone A
- Removed Exact Loading (`sitedata.js` and ChatGPT session/backend API reads); capture uses visible-page DOM only.
- Added conversation-identity gate and rapid sidebar-switch stale-capture protection (blocking Copy/Export/Stash/Insert until verified).
- Ported live 2026 ChatGPT selectors + CodeMirror `.cm-line` extraction, Claude shell/multi-paragraph fixes, Gemini `<code-block>`/table checks, default-ON 7-category redaction, and `pmc.v1` JSON with SHA-256 checksum.
- Made Stash saving explicit (Copy no longer auto-stashes) and made `[contenteditable]` composer insertion preserve existing drafts.
## 1.0.0 (2026-12-16)
First public release.

- Exact loading on ChatGPT: Load full chat reads the whole chat from ChatGPT's own data (your existing sign-in, same site, nothing stored), with exact timestamps and no scrolling; falls back to scrolling if it fails. Setting: Settings → Loading
- ChatGPT keeps an invisible copy of the thread on the page; detection now ignores hidden copies, which also fixes Load full chat stopping early on ChatGPT
- Load full chat finds the scrolling area even when the thread scrolls in a box that isn't a parent of the messages
- Settings page for lasting defaults; the overlay keeps per-chat actions, in a Simple view with an Advanced toggle
- Load speed: Fast / Normal / Thorough. Loading waits for the page to go quiet (DOM, network, visible spinners) and only trusts the beginning after several unchanged rounds
- Honest coverage label on every capture and export: whole chat, partial, or only what's loaded on the page
- A full capture now survives scrolling on virtualised sites and goes stale only on new or growing messages
- Media exports as one ZIP (chat file, media/, info.json listing every file and anything that couldn't be fetched); image hosts are asked for only when needed
- PDF export through a clean print view with images; Chrome's "Save as PDF"
- Jump to the first or last captured message, or to any message from the list
- Customisable hand-off note and file-name pattern

- Live updates: the open panel follows the chat as it changes (new messages, streaming replies, switching chats) without a refresh, and keeps your filters and ticks when it's the same chat. The watcher only runs while the panel is open and checks at most every 0.7 s
- Floating overlay on any page, one per tab; opens from the toolbar icon or ⌥⇧P, and is removed completely on close
- No site access until clicked (`activeTab`); runs 100% locally
- Five independent detection methods, with Auto choosing the most complete, plus "Teach it" for any site
- Load full chat: captures long and lazy-loaded threads and expands "Show more"; for very long chats it runs one detection method per step, reads only messages near the screen, never extracts the same message twice, and pauses every 90 seconds (or 500 messages) to ask "Keep going?", stopping safely if there's no answer
- Export by Recent (last 10/20/50/100 exchanges or messages), Range, Keywords (any/all, exclusions, paired turns), Dates or picked messages, and by sender
- Content: chat, chat + media, media only, code, links
- Formats: Context pack (XML), Markdown, Plain text, JSON; timestamps and an optional hand-off note
- Media download to `Downloads/PortMyChat/<chat>/`, with links rewritten to the local files
- Stash and Insert into another chat
- Report a problem: structure-only diagnostics to GitHub issues
