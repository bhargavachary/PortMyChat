# Chrome Web Store listing: PortMyChat 1.0.0

## Basics
- **Name:** PortMyChat
- **Summary (≤132 chars):** Move AI chats between ChatGPT, Claude and Gemini. Export all or part of a thread with media and timestamps. 100% local.
- **Category:** Productivity → Tools
- **Language:** English
- **Homepage / support:** https://github.com/bhargavachary/PortMyChat
- **Privacy policy URL:** a public copy of PRIVACY.md (GitHub file URL or a page on your site)

## Description
Switching AI assistants shouldn't mean starting over. PortMyChat turns any ChatGPT, Claude or Gemini conversation into clean, portable context you can paste into another chat.

• Floating panel on any page: click the icon, export, close. One per tab.
• Export the whole chat, the last 10/20/50/100 exchanges, a range, keyword matches, a date range or picked messages
• Only your prompts, only the AI's replies, or both
• Chat, chat + media, media only, code only, or links only
• Context pack (XML), Markdown, Plain text or JSON, with timestamps
• Load full chat captures very long threads completely (on ChatGPT it reads the exact chat data directly, no scrolling)
• Chat + media as one tidy ZIP, or a clean PDF
• Load speed (Fast / Normal / Thorough) and an honest "whole chat" check
• Simple view for everyone, Advanced for power users, and a settings page
• Stash an export and insert it straight into another AI's chat box
• Five independent detection methods, so it keeps working when sites change. "Teach it" covers any other AI site.

Private by design: no access to any site until you click, no servers, no tracking, and everything stays in your browser.

Free and open source (MIT): https://github.com/bhargavachary/PortMyChat
Kept minimal on purpose. Fixes come first; new features may take time.

## Single purpose (required field)
Export the AI chat conversation on the current page into portable text or files, and insert saved exports into another chat.

## Permission justifications
- **activeTab:** read the chat on the current tab only after the user clicks the toolbar icon or presses the shortcut. On ChatGPT, pressing Load full chat also reads that open chat from chatgpt.com itself, with the session already in the tab (no other site, nothing stored; can be turned off).
- **scripting:** inject the export panel and reader into that tab on click.
- **storage:** save the user's settings, taught detection patterns and up to 10 stashed exports locally.
- **downloads:** save exports and the chat's images or files to the user's Downloads folder when they press Download.
- **Host permissions:** none at install.
- **Optional host permissions (https/http):** requested at runtime, only for the specific site hosting images the user chose to include in an export (to save them into the ZIP or PDF). Can be revoked in Settings.
- **Remote code:** none. All code ships in the package.

## Data usage (privacy practices tab)
- Collected: **Website content**. Processed only on the user's device, not transmitted.
- Tick all three certifications: not sold to third parties; not used or transferred for unrelated purposes; not used for creditworthiness or lending.

## Assets
- Icon 128×128: icons/128.png
- Screenshots 1280×800: store/screenshot-1.png (more can be added)
- Optional small promo tile 440×280

## Cost
One-time $5 developer registration fee.
