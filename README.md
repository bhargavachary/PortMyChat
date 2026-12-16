# PortMyChat

**Move your AI chats between ChatGPT, Claude and Gemini.** Export a whole thread, the last 20 exchanges, keyword matches or just the code. Include media and timestamps if you want them, then paste the result into a new chat.

Free, **open source (MIT)**, and **100% local**: no servers, no analytics, no tracking.

---

## How it works

1. Open a chat on ChatGPT, Claude, Gemini or another AI site.
2. Click the PortMyChat icon (or press **⌥ Option + Shift + P**). A panel floats over the page.
3. Long chat? Press **Load full chat**. The panel tells you plainly whether it captured the **whole chat** or only what's loaded.
4. Choose what to export, then **Copy**, **Download** or **Stash** it.
5. Open the other AI, click the icon again, and press **Insert** on your stashed export.

The panel follows the chat live: new messages, streaming replies and switching chats appear on their own. Each tab gets its own panel, and closing it removes it completely.

### Simple and Advanced

The panel opens in **Simple** view: All / Recent / Keywords; Chat or Chat + media; Context pack, Markdown or PDF. Press the sliders icon for **Advanced**: detection methods and "Teach it", Range, Dates and hand-picked messages, Sender, Media only / Code / Links, Plain text and JSON, timestamps and hand-off switches, and a live preview. Click any message's number to jump to it in the chat.

### Settings page

Click the gear in the panel (or *Extension options*) to set lasting defaults: view, format, content, timestamps, the hand-off note's wording, the file-name pattern, media as one ZIP, **load speed** (Fast / Normal / Thorough), "Show more" expansion, thinking and tool steps, checkpoint timing, taught patterns, image-site access, stash and reset.

## What you can export

| | Options |
|---|---|
| **Messages** | All · Recent (last 10 / 20 / 50 / 100 exchanges or messages) · Keywords · Range · Dates · Picked |
| **Sender** | Everyone · Only me · Only AI |
| **Content** | Chat · Chat + media · Media only · Code · Links |
| **Format** | Context pack (XML, best for pasting into another AI) · Markdown · **PDF** · Plain text · JSON |
| **Media** | One **ZIP**: `chat.md`, `media/` and `info.json`, which lists every file plus anything that couldn't be fetched |

## Loading long chats

**Exact loading on ChatGPT.** On ChatGPT, **Load full chat** reads the whole conversation from ChatGPT's own data, using the sign-in you already have in that tab. It is fast and complete: every message on the branch you see, with exact timestamps, and no scrolling. The request goes only to chatgpt.com, the same site you are on; the sign-in token is used once and never stored. It can be turned off in Settings → Loading. If it fails, PortMyChat falls back to scrolling. (In a real 208-message chat, scrolling found 121 messages and exact loading found all 208, in 8 seconds.)

**Everywhere else**, Load full chat first reaches the true beginning of the thread. It scrolls the way a person would, waits until the page is quiet (no DOM changes, no network activity, no visible spinner), and only trusts the beginning once the top stays unchanged across several quiet rounds. It then walks down capturing every message, including ones the site unloads as you scroll. **Thorough** speed scrolls in smaller steps with longer waits for slow or very long chats. On very long chats it pauses every 90 seconds or 500 messages and asks "Keep going?".

## Built not to break

Chat sites change their pages often, so PortMyChat finds messages in **five independent ways** and uses the most complete result:

1. **Site markup**: each site's own message tags
2. **Speaker labels**: the hidden "You said / … said" labels sites add for screen readers
3. **Message landmarks**: accessibility regions, one per message
4. **Action buttons**: *Edit* on your messages, *Good response* on replies
5. **Taught by you**: click one example message and PortMyChat remembers the pattern

If one method breaks after a site update, the others keep working. If all of them miss, "Teach it" fixes it in two clicks, with no code needed.

## Privacy

- PortMyChat has **no access to any website until you click its icon** on that page (Chrome's `activeTab`).
- If an export includes images hosted on another site, PortMyChat asks for access to just that site, once. You can remove it anytime in Settings.
- Everything happens inside your browser. Nothing is sent anywhere.
- Settings and up to 10 stashed exports live in Chrome's local storage on your device.

Full policy: [PRIVACY.md](PRIVACY.md)

## Install

**From the Chrome Web Store:** *(link coming after review)*

**From source:**
1. Download or clone this repository.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose this folder.

Chrome doesn't allow extensions on `chrome://` pages, the Chrome Web Store or the built-in PDF viewer. Everywhere else works.

## Open source and support

PortMyChat is open source under the [MIT licence](LICENSE). You're welcome to read the code, open an issue, suggest an improvement or send a pull request.

Please note that this is a small project kept **minimal on purpose**. Fixes that keep it working come first. New features may take time to arrive, or may never be added if they don't fit the "minimal, functional, seamless" goal. See [CONTRIBUTING.md](CONTRIBUTING.md).

Something broken? Use **Report a problem** in the panel. It copies a structure-only report (no chat text) and opens a GitHub issue.

If PortMyChat saves you time, you can [buy me a coffee](https://buymeacoffee.com/bhargav.work) ☕

## For developers

```bash
npm install        # dev-only: jsdom for tests
npm test           # unit + fixture tests for every supported layout
npm run check      # version / file / debug-code checks
npm run package    # dist/PortMyChat-<version>.zip for the Web Store
python3 scripts/e2e.py            # optional: real-Chrome end-to-end runs (needs Playwright)
python3 scripts/e2e_features.py   # optional: ZIP, PDF, settings, Simple/Advanced, jump, Thorough load
```

```
src/
  shared/protocol.js     message types, version, injected file list
  background/            toolbar click → show/hide the overlay
  content/               runs in the page: detection, markdown, timestamps, media, full load, live watch, overlay
  lib/                   pure, unit-tested modules: selection, formats, settings, ZIP writer, Markdown→HTML
  panel/                 the floating UI
  options/               the settings page
  print/                 the PDF (print) view
tests/fixtures/          saved page layouts for each site, plus a lazy-loading, virtualised chat
```

Site-specific selectors live only in `src/content/sites.js`.
