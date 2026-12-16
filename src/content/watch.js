// Live updates while the panel is open: notices new messages, streaming replies and switching chats.
// Costs nothing when the panel is closed (no observer is attached).
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { alive } = P.core;
  const CHECK_EVERY_MS = 700; // at most one cheap check per interval, however busy the page is

  let observer = null, timer = 0, notify = null, lastSig = '', lastHref = '';

  /** Cheap fingerprint of the visible chat: address, message count, first message, and the last message's length. */
  function signature() {
    const items = P.detect.runOne(P.lastUsed || 'native');
    const first = items[0]?.el.textContent.slice(0, 60) || '';
    const last = items[items.length - 1]?.el.textContent.length || 0;
    return `${location.href}|${items.length}|${first}|${last}`;
  }

  function check() {
    timer = 0;
    if (!alive()) return stop();
    if (P.loading) return; // "Load full chat" is scrolling the page on purpose
    const sig = signature();
    if (sig === lastSig) return;
    const urlChanged = location.href !== lastHref;
    lastSig = sig;
    lastHref = location.href;
    notify?.({ urlChanged });
  }

  function schedule() { if (!timer) timer = setTimeout(check, CHECK_EVERY_MS); }

  function start(onChange) {
    stop();
    notify = onChange;
    lastSig = signature();
    lastHref = location.href;
    observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    addEventListener('popstate', schedule);
  }

  function stop() {
    observer?.disconnect();
    observer = null;
    clearTimeout(timer);
    timer = 0;
    notify = null;
    removeEventListener('popstate', schedule);
  }

  P.watch = Object.freeze({ start, stop, signature });
})();
