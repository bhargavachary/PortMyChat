// Live updates while the panel is open: notices new messages, streaming replies, and chat switches.
// Costs nothing when the panel is closed (no observer or interval is attached).
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { alive } = P.core;
  const CHECK_EVERY_MS = 700;
  const URL_POLL_MS = 250;

  let observer = null, timer = 0, urlTimer = 0, notify = null, lastSig = '', lastHref = '';

  function signature() {
    const items = P.detect.runOne(P.lastUsed || 'native');
    const first = items[0]?.el.textContent.slice(0, 60) || '';
    const last = items[items.length - 1]?.el.textContent.length || 0;
    return `${location.href}|${items.length}|${first}|${last}`;
  }

  function handleUrlChange() {
    if (!alive()) return stop();
    if (location.href === lastHref) return false;
    P.cache = null;
    lastHref = location.href;
    lastSig = '';
    notify?.({ urlChanged: true, href: location.href });
    return true;
  }

  function check() {
    timer = 0;
    if (!alive()) return stop();
    if (handleUrlChange()) return;
    if (P.loading) return;
    const sig = signature();
    if (sig === lastSig) return;
    lastSig = sig;
    notify?.({ urlChanged: false, href: location.href });
  }

  function schedule() {
    if (!alive()) return stop();
    if (handleUrlChange()) return;
    if (!timer) timer = setTimeout(check, CHECK_EVERY_MS);
  }

  function start(onChange) {
    stop();
    notify = onChange;
    lastHref = location.href;
    lastSig = signature();
    observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    addEventListener('popstate', schedule);
    addEventListener('hashchange', schedule);
    urlTimer = setInterval(() => { if (!P.loading) handleUrlChange(); }, URL_POLL_MS);
  }

  function stop() {
    observer?.disconnect();
    observer = null;
    clearTimeout(timer);
    timer = 0;
    clearInterval(urlTimer);
    urlTimer = 0;
    notify = null;
    removeEventListener('popstate', schedule);
    removeEventListener('hashchange', schedule);
  }

  P.watch = Object.freeze({ start, stop, signature });
})();
