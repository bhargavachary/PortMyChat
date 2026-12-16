// Talks to the content script in a tab: timeouts, and automatic (re-)injection when the page has no live listener.
import { withTimeout } from '../lib/util.js';

const { MSG, CONTENT_FILES } = globalThis.PMC_PROTOCOL;
const TIMEOUTS = { [MSG.LOAD]: 240000, [MSG.TEACH]: 120000, [MSG.FETCH]: 60000 };
const NOT_CONNECTED = /Receiving end does not exist|Could not establish connection|message port closed|context invalidated/i;

async function inject(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: [...CONTENT_FILES] });
}

/** Send a message to the tab; inject the content scripts once if the page is not listening. */
export async function send(tabId, msg) {
  const ms = TIMEOUTS[msg.type] || 20000;
  const once = async () => {
    const r = await withTimeout(chrome.tabs.sendMessage(tabId, msg), ms, 'The page');
    if (r === undefined) throw new Error('Receiving end does not exist');
    return r;
  };
  try {
    return await once();
  } catch (e) {
    if (!NOT_CONNECTED.test(e.message)) throw e;
    await inject(tabId);
    return await once();
  }
}

export { MSG };
