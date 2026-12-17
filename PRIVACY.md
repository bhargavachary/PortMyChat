# PortMyChat Privacy Policy

_Last updated: 17 December 2026_

PortMyChat is a browser extension that exports AI chat conversations visible on your screen.

**When it can read a page.** Only after you click its toolbar icon (or press its shortcut) on that tab. Until then it has no access to any website. Access ends when the tab navigates or closes.

**What it reads.** Visible conversation turns shown on that page: message text, timestamps, and links to images or files in the chat. PortMyChat does not read site authentication tokens or call hidden authenticated backend APIs.

**Default redaction.** Text redaction is ON by default across preview, clipboard handoff, exported text/Markdown/`pmc.v1` JSON, PDF print view, and saved stash entries. Text redaction masks text and code only; image and file binaries are not redacted.

**Where data goes.** Nowhere. All processing happens locally inside your browser. PortMyChat has no servers, analytics, advertising, or tracking. The only network requests occur when you ask to download chat media into an export or click an external link (GitHub / support).

**What is stored on your device.** Your settings, any detection patterns you teach it, and up to 10 explicitly stashed exports, kept in Chrome's local extension storage (`chrome.storage.local`). Removing the extension or using Settings -> Clear clears them.

**Images hosted on other sites.** If an export includes images stored on a different website than the chat, PortMyChat asks Chrome for optional host access for that site only to download those images into your export. You can remove this access anytime in Settings.

**Downloads.** Files are saved only when you press Download, into your Downloads folder.

**Bug reports.** "Report a problem" copies a structure-only report (detection counts and page attribute names, never chat text) to your clipboard and opens a GitHub issue page. Nothing is sent unless you choose to post it.

**Sale or sharing.** None. Data is never sold, shared, or used for any purpose other than the export you asked for.
