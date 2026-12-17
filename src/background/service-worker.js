// Toolbar click / shortcut → show or hide the PortMyChat overlay in that tab.
// Content scripts are injected only on demand (activeTab), so the extension has no access to any site until clicked.
importScripts('../shared/protocol.js');
const { MSG, CONTENT_FILES, PANEL_PATH } = globalThis.PMC_PROTOCOL;

async function ensureContent(tabId) {
  try {
    const r = await chrome.tabs.sendMessage(tabId, { type: MSG.PING });
    if (r?.ok) return;
  } catch { /* not injected yet, or an orphan from a previous version */ }
  await chrome.scripting.executeScript({ target: { tabId }, files: [...CONTENT_FILES] });
}

chrome.action.onClicked.addListener(async tab => {
  if (tab.id == null) return;
  try {
    await ensureContent(tab.id);
    await chrome.tabs.sendMessage(tab.id, { type: MSG.TOGGLE, tabId: tab.id });
  } catch {
    // Chrome does not let extensions run on New Tab, chrome:// pages, the Web Store or the PDF viewer.
    // Say so visibly (and keep the stash usable) instead of failing silently.
    chrome.windows.create({ url: chrome.runtime.getURL(`${PANEL_PATH}?blocked=1`), type: 'popup', width: 480, height: 680 }).catch(() => {});
  }
});
