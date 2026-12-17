// Live updates while the panel is open: notices new messages, streaming replies, and chat switches.
// Costs nothing when the panel is closed (no observer or interval is attached).
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { alive } = P.core;
  const CHECK_EVERY_MS = 700;
  const URL_POLL_MS = 250;

  let observer = null, timer = 0, urlTimer = 0, notify = null, lastSig = '', lastHref = '', _unused = null;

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
    P.navAwayPaths = P.navAwayPaths || new Set();
    if (prevPath) P.navAwayPaths.add(prevPath);
    if (P.lastIdentity?.path) P.navAwayPaths.add(P.lastIdentity.path);
    lastHref = location.href;
    lastSig = '';
    try { P.loader?.onNavChange?.(location.href); } catch { /* ignore */ }
    if (P._navListeners) for (const fn of P._navListeners) { try { fn(location.href); } catch {} }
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
    P._navListeners = P._navListeners || new Set();
    P._navListeners.add(handleUrlChange);
    if (!P._historyHooked && history?.pushState) {
      P._historyHooked = true;
      const op = history.pushState, orp = history.replaceState;
      history.pushState = function (...args) { const r = op.apply(this, args); for (const fn of (P._navListeners || [])) { try { fn(); } catch {} } return r; };
      history.replaceState = function (...args) { const r = orp.apply(this, args); for (const fn of (P._navListeners || [])) { try { fn(); } catch {} } return r; };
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
    P._navListeners?.delete(handleUrlChange);
  }

  P._navListeners = P._navListeners || new Set();
  if (!P._historyHooked && history?.pushState) {
    P._historyHooked = true;
    let trackedHref = location.href;
    const trackNav = () => {
      if (location.href !== trackedHref) {
        let prevPath = '';
        try { prevPath = new URL(trackedHref).pathname; } catch { prevPath = location.pathname; }
        trackedHref = location.href;
        P.navEpoch = (P.navEpoch || 0) + 1;
        P.navAwayPaths = P.navAwayPaths || new Set();
        if (prevPath) P.navAwayPaths.add(prevPath);
        if (P.lastIdentity?.path) P.navAwayPaths.add(P.lastIdentity.path);
        P.cache = null;
      }
      for (const fn of (P._navListeners || [])) { try { fn(); } catch {} }
    };
    const op = history.pushState, orp = history.replaceState;
    history.pushState = function (...args) { const r = op.apply(this, args); trackNav(); return r; };
    history.replaceState = function (...args) { const r = orp.apply(this, args); trackNav(); return r; };
    addEventListener('popstate', trackNav);
  }

  P.watch = Object.freeze({ start, stop, signature });
})();
