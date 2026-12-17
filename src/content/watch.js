// Live updates while the panel is open: notices new messages, streaming replies, and chat switches.
// Costs nothing when the panel is closed (no observer or interval is attached).
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { alive } = P.core;
  const CHECK_EVERY_MS = 700;
  const URL_POLL_MS = 250;

  let observer = null, timer = 0, urlTimer = 0, notify = null, lastSig = '', lastHref = '', origPush = null, origReplace = null;

  function signature() {
    const items = P.detect.runOne(P.lastUsed || 'native');
    const first = items[0]?.el.textContent.slice(0, 60) || '';
    const last = items[items.length - 1]?.el.textContent.length || 0;
    return `${location.href}|${items.length}|${first}|${last}`;
  }

  function handleUrlChange() {
    if (!alive()) return stop();
    if (location.href === lastHref) return false;
    let prevPath = '';
    try { prevPath = new URL(lastHref).pathname; } catch { prevPath = location.pathname; }
    P.cache = null;
    P.navEpoch = (P.navEpoch || 0) + 1;
    P.lastNavFromPath = prevPath;
    P.sawNavAwayFrom = P.sawNavAwayFrom || P.lastIdentity?.path || prevPath;
    lastHref = location.href;
    lastSig = '';
    try { P.loader?.onNavChange?.(location.href); } catch { /* ignore */ }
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
    urlTimer = setInterval(handleUrlChange, URL_POLL_MS);
    if (!origPush && history?.pushState) {
      origPush = history.pushState; origReplace = history.replaceState;
      history.pushState = function (...args) { const r = origPush.apply(this, args); handleUrlChange(); return r; };
      history.replaceState = function (...args) { const r = origReplace.apply(this, args); handleUrlChange(); return r; };
    }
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
    if (origPush) { history.pushState = origPush; origPush = null; }
    if (origReplace) { history.replaceState = origReplace; origReplace = null; }
  }

  P.watch = Object.freeze({ start, stop, signature });
})();
