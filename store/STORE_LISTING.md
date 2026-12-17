# PortMyChat — Chrome Web Store Listing

## Summary (132 chars max)
Move AI chats between ChatGPT, Claude, and Gemini. Export any turn range with redaction, media ZIP, PDF, and local stash.

## Description
PortMyChat moves conversations between ChatGPT, Claude, Gemini, and other AI chat sites — 100% locally in your browser.

- **Simple by default, powerful when needed:** Open a floating per-tab overlay, capture the active chat, filter by recent exchanges, keywords, range, dates, or manual ticks, and copy or export.
- **Default redaction & `pmc.v1` JSON:** Masks API keys, JWTs, bearer tokens, private keys, emails, and phone numbers across preview, clipboard, exports, print, and stash.
- **Long chats & honest status:** Scrolls visible pages cleanly with Fast / Normal / Thorough pacing, progress, Stop, checkpoints, and coverage labels.
- **Formats & explicit stash:** Context pack, Markdown, plain text, `pmc.v1` JSON, print-to-PDF, organized media ZIP (`media/` + `info.json`), explicit local stash, and draft-preserving composer insertion.

## Single Purpose
Capture the visible AI chat conversation on the active tab into portable redacted text or files, and optionally insert a stashed pack into another chat composer.

## Permission Justifications
- **activeTab:** Read the visible conversation on the active tab only after the user clicks the toolbar icon or presses the shortcut.
- **scripting:** Inject the on-demand overlay and visible-DOM capture scripts into the active tab on click.
- **storage:** Save user settings, taught detection selectors, and up to 10 explicitly stashed exports locally in `chrome.storage.local`.
- **downloads:** Save exported transcripts, `pmc.v1` JSON, and media ZIP archives to the user's Downloads folder when requested.
- **optional_host_permissions (`https://*/*`, `http://*/*`):** Requested at runtime only for foreign image hosts when downloading `Chat + media`, `Media only`, or `PDF` exports; revocable in Settings.
- **Remote code:** None. All code ships inside the extension package.
