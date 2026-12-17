// The floating panel: an extension iframe inside a closed shadow root, one per tab. Removed completely on close.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { PANEL_PATH } = globalThis.PMC_PROTOCOL;
  const HOST_ID = 'portmychat-overlay';

  const STYLE = `
    :host { all: initial; }
    .wrap { position: fixed; top: 12px; bottom: 12px; width: min(480px, calc(100vw - 24px)); z-index: 2147483646;
            border-radius: 16px; overflow: hidden; background: transparent;
            box-shadow: 0 12px 32px rgba(0,0,0,.28), 0 2px 8px rgba(0,0,0,.16);
            transform: translateX(16px); opacity: 0; transition: transform .22s cubic-bezier(.2,0,0,1), opacity .22s; }
    .wrap.right { right: 12px; } .wrap.left { left: 12px; }
    .wrap.show { transform: none; opacity: 1; }
    iframe { width: 100%; height: 100%; border: 0; display: block; color-scheme: normal; }
    @media (prefers-reduced-motion: reduce) { .wrap { transition: none; } }`;

  let state = null; // { host, wrap, frame, origin }

  function post(data) {
    if (state) state.frame.contentWindow?.postMessage({ pmc: true, ...data }, state.origin);
  }

  function onMessage(e) {
    if (!state || e.source !== state.frame.contentWindow || !e.data || e.data.pmc !== true) return;
    if (e.data.action === 'close') close();
    if (e.data.action === 'dock') {
      const left = state.wrap.classList.toggle('left');
      state.wrap.classList.toggle('right', !left);
    }
  }

  function open(tabId) {
    if (state) return;
    const host = document.createElement('div');
    host.id = HOST_ID;
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = STYLE;
    const wrap = document.createElement('div');
    wrap.className = 'wrap right';
    const frame = document.createElement('iframe');
    frame.title = 'PortMyChat';
    frame.allow = 'clipboard-write';
    frame.src = chrome.runtime.getURL(`${PANEL_PATH}?tab=${encodeURIComponent(tabId)}`);
    wrap.append(frame);
    root.append(style, wrap);
    document.documentElement.append(host);
    state = { host, wrap, frame, origin: new URL(chrome.runtime.getURL('')).origin };
    addEventListener('message', onMessage);
    P.watch.start(change => post({ action: 'changed', ...change }));
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('show')));
  }

  function close() {
    if (!state) return;
    P.watch.stop();
    removeEventListener('message', onMessage);
    state.host.remove();
    state = null;
  }

  /** Hide while the user picks an element in the page ("Teach it"). */
  function setHidden(hidden) { if (state) state.host.style.visibility = hidden ? 'hidden' : ''; }

  // A re-injected copy takes over cleanly from an older one.
  if (P.overlay) { try { P.overlay.close(); } catch { /* old context */ } }
  P.overlay = Object.freeze({ open, close, toggle: tabId => (state ? close() : open(tabId)), setHidden, isOpen: () => !!state });
})();
