// "Load full chat": reach the true beginning of the thread, then walk down capturing every message.
// Robust to lazy loading and virtualised lists:
//  • waits for the page to go quiet (no DOM changes, no network, no spinners) instead of fixed delays;
//  • only declares the beginning reached when the top stays unchanged across several quiet rounds;
//  • captures only messages near the screen and never extracts one twice;
//  • pauses at checkpoints on very long chats; reports honestly whether the beginning was reached.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { sleep, alive } = P.core;
  const { MSG } = globalThis.PMC_PROTOCOL;

  const DEFAULTS = Object.freeze({
    olderMs: 180000,          // max time spent reaching the beginning
    topRounds: 2,             // quiet rounds with an unchanged top before we trust it
    quietMs: 600,             // "quiet" = no DOM change and no network for this long…
    roundMaxMs: 6000,         // …but never wait longer than this per round
    stepQuietMs: 120,
    stepMaxMs: 1200,
    maxSteps: 5000,
    checkpointMs: 90000,      // ask the user every 90 seconds…
    checkpointEvery: 500,     // …or every 500 newly captured messages, whichever comes first
    decideTimeoutMs: 60000,   // no answer → stop and keep what we have
    stepFraction: 0.8         // how far each step scrolls, as a share of the visible height
  });
  const EXPAND_RE = /^(show more|read more|see more|show full message|expand)$/i;
  const BUSY_SEL = '[aria-busy="true"],[role="progressbar"]';

  const canScroll = p => {
    const oy = getComputedStyle(p).overflowY;
    return (oy === 'auto' || oy === 'scroll' || oy === 'overlay') && p.scrollHeight > p.clientHeight + 20;
  };

  /**
   * The box that scrolls the thread: the nearest scrollable ancestor of a
   * message; else the page if it scrolls; else the tallest scrollable box
   * that contains messages (layouts where the thread scrolls in a sibling).
   */
  function scrollerFor(el) {
    for (let p = el && el.parentElement; p; p = p.parentElement) if (canScroll(p)) return p;
    const page = document.scrollingElement || document.documentElement;
    if (page.scrollHeight > innerHeight + 20) return page;
    let best = null;
    for (const p of document.querySelectorAll('main *, [role="main"] *, body > div *')) {
      if (p.childElementCount && canScroll(p) && (!best || p.scrollHeight > best.scrollHeight)) best = p;
    }
    return best || page;
  }

  const isShown = el => !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

  /** Resolve once the page has been quiet (no DOM changes, no new network requests, no spinner) for quietMs, or after maxMs. */
  function settle(root, quietMs, maxMs) {
    return new Promise(resolve => {
      const t0 = performance.now();
      let last = t0;
      const bump = () => { last = performance.now(); };
      const mo = new MutationObserver(bump);
      mo.observe(root, { childList: true, subtree: true, characterData: true });
      let po = null;
      try { po = new PerformanceObserver(list => { if (list.getEntries().length) bump(); }); po.observe({ type: 'resource' }); } catch { po = null; }
      const iv = setInterval(() => {
        const now = performance.now();
        const busy = [...root.querySelectorAll(BUSY_SEL)].some(isShown); // hidden spinners don't count
        if ((!busy && now - last >= quietMs) || now - t0 >= maxMs) {
          clearInterval(iv); mo.disconnect(); po?.disconnect(); resolve();
        }
      }, 50);
    });
  }

  /** Scroll to the very top the way a person would, so lazy loaders that listen to wheel/scroll fire too. */
  function nudgeTop(sc, first) {
    try { first?.scrollIntoView({ block: 'start' }); } catch { /* ignore */ }
    sc.scrollTop = 0;
    const target = sc === document.scrollingElement || sc === document.documentElement ? window : sc;
    try { target.dispatchEvent(new WheelEvent('wheel', { deltaY: -1200, bubbles: true, cancelable: true })); } catch { /* ignore */ }
    target.dispatchEvent(new Event('scroll', { bubbles: true }));
  }

  let lastSent = 0;
  function progress(data, force) {
    const now = Date.now();
    if (!force && now - lastSent < 250) return;
    lastSent = now;
    if (alive()) chrome.runtime.sendMessage({ type: MSG.PROGRESS, ...data }).catch(() => {});
  }

  function nearViewport(el, margin) {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return true; // not laid out (or a test DOM): don't skip it
    return r.bottom >= -margin && r.top <= innerHeight + margin;
  }

  function expand(items) {
    for (const { el } of items) {
      for (const b of P.extract.scopeOf(el).querySelectorAll('button')) {
        const s = (b.getAttribute('aria-label') || b.textContent || '').trim();
        if (EXPAND_RE.test(s) && b.getAttribute('aria-expanded') !== 'true') { try { b.click(); } catch { /* ignore */ } }
      }
    }
  }

  async function checkpoint(info, timeoutMs) {
    P.decision = null;
    progress({ phase: 'checkpoint', ...info }, true);
    const until = Date.now() + timeoutMs;
    while (!P.decision && !P.abort && Date.now() < until) await sleep(200);
    const choice = P.decision || 'stop';
    P.decision = null;
    return choice;
  }

  /**
   * @returns {Promise<{ok:boolean, count?:number, topReached?:boolean, aborted?:boolean, stoppedAtCheckpoint?:boolean, seconds?:number, error?:string}>}
   */
  const STREAMING_SEL = 'button[data-testid="stop-button"],button[aria-label*="Stop generating"],button[aria-label*="Stop response"],button[aria-label*="Stop streaming"],[data-is-streaming="true"],model-response[aria-busy="true"],.result-streaming';
  const COLLAPSED_SEL = 'details:not([open]),[aria-expanded="false"][data-testid*="thought"],model-thoughts button[aria-expanded="false"],[data-testid*="artifact"],.artifact-block-cell,immersive-entry-chip,deep-research-confirmation-widget';

  function turnIndexOf(el) {
    if (!el || !el.closest) return null;
    const t = el.closest('[data-testid^="conversation-turn-"]');
    if (t) { const m = (t.getAttribute('data-testid') || '').match(/conversation-turn-(\d+)/); if (m) return Number(m[1]); }
    const u = el.closest('[data-chatgpt-search-unit-key]');
    if (u) { const m = (u.getAttribute('data-chatgpt-search-unit-key') || '').match(/:(\d+):(?:user|assistant|model)$/i); if (m && Number(m[1]) < 10000) return Number(m[1]); }
    const al = (el.getAttribute('aria-label') || el.closest('[aria-label]')?.getAttribute('aria-label') || '');
    const am = al.match(/Message\s+(\d+)\s+of\s+\d+/i);
    return am ? Number(am[1]) : null;
  }

  async function fullLoad(req) {
    const L = { ...DEFAULTS, ...(req.limits || {}) };
    P.abort = false;
    const startPath = location.pathname;
    const switched = () => location.pathname !== startPath;
    const t0 = Date.now();
    const opts = { ...req.opts, merge: false };
    const chosen = P.detect.choose(P.detect.evaluate(), req.strategy);
    if (!chosen || !chosen.count) return { ok: false, error: 'No messages detected to start from.' };
    const current = () => P.detect.runOne(chosen.id);
    const sc = scrollerFor(chosen.items[0].el);
    const root = sc === document.scrollingElement || sc === document.documentElement ? document.body : sc;

    // Phase 1: reach the beginning. Trust it only when the top is unchanged across quiet rounds.
    let topReached = false, timedOut = false, streak = 0, lastSig = '';
    while (!P.abort && !switched() && Date.now() - t0 < L.olderMs) {
      nudgeTop(sc, current()[0]?.el);
      await settle(root, L.quietMs, L.roundMaxMs);
      if (switched()) break;
      const items = current();
      const sig = `${items.length}|${(items[0]?.el.textContent || '').slice(0, 120)}|${sc.scrollHeight}`;
      progress({ phase: 'older', count: items.length });
      if (sc.scrollTop <= 2 && sig === lastSig) {
        if (++streak >= L.topRounds) { topReached = true; break; }
      } else { streak = 0; lastSig = sig; }
    }
    if (switched()) { P.cache = null; progress({ phase: 'done', count: 0 }, true); return { ok: false, aborted: true, switched: true, error: 'Conversation changed while loading.' }; }
    if (!topReached && !P.abort && Date.now() - t0 >= L.olderMs) timedOut = true;

    // Phase 2: walk down, letting each screen render, capturing only what is new.
    const harvest = new Map();
    const seen = new WeakMap(); // element → text length when captured
    const sawElements = new Set();
    const harvestedIndices = [];
    let chars = 0;
    const take = () => {
      if (switched()) return;
      const fresh = current().filter(({ el }) => {
        sawElements.add(el);
        if (!nearViewport(el, innerHeight)) return false;
        const len = el.textContent.length;
        if (seen.get(el) === len) return false;
        seen.set(el, len);
        return true;
      });
      if (!fresh.length) return;
      if (req.expand !== false) expand(fresh);
      const fEls = [];
      const extracted = P.extract.extract(fresh, opts, fEls);
      for (let i = 0; i < extracted.length; i++) {
        const m = extracted[i];
        if (!harvest.has(m.key)) {
          harvest.set(m.key, m);
          chars += m.text.length;
          const tidx = turnIndexOf(fEls[i]);
          if (tidx != null) harvestedIndices.push(tidx);
        }
      }
    };

    sc.scrollTop = 0;
    await settle(root, L.stepQuietMs, L.stepMaxMs);
    let nextAskAt = Date.now() + L.checkpointMs, nextAskCount = L.checkpointEvery, stoppedAtCheckpoint = false, reachedBottom = false, hitStepLimit = false;
    for (let step = 0; step < L.maxSteps && !P.abort && !switched(); step++) {
      take();
      const pct = Math.min(99, Math.round(100 * (sc.scrollTop + sc.clientHeight) / Math.max(1, sc.scrollHeight)));
      progress({ phase: 'capture', count: harvest.size, pct });
      if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4) { reachedBottom = true; break; }

      if (Date.now() >= nextAskAt || harvest.size >= nextAskCount) {
        const choice = await checkpoint({ count: harvest.size, tokens: Math.ceil(chars / 4), seconds: Math.round((Date.now() - t0) / 1000), pct }, L.decideTimeoutMs);
        if (switched()) break;
        if (choice !== 'continue') { stoppedAtCheckpoint = true; break; }
        nextAskAt = Date.now() + L.checkpointMs;
        nextAskCount = harvest.size + L.checkpointEvery;
      }
      sc.scrollTop += Math.max(120, sc.clientHeight * L.stepFraction);
      await settle(root, L.stepQuietMs, L.stepMaxMs);
    }
    if (switched()) { P.cache = null; progress({ phase: 'done', count: 0 }, true); return { ok: false, aborted: true, switched: true, error: 'Conversation changed while loading.' }; }
    if (!stoppedAtCheckpoint && !P.abort && !reachedBottom) hitStepLimit = true;
    if (!stoppedAtCheckpoint && !P.abort) { await settle(root, L.stepQuietMs, L.stepMaxMs); if (!switched()) take(); sc.scrollTop = sc.scrollHeight; }
    if (switched()) { P.cache = null; progress({ phase: 'done', count: 0 }, true); return { ok: false, aborted: true, switched: true, error: 'Conversation changed while loading.' }; }

    const parts = [...harvest.values()];
    const messages = P.extract.mergeRuns(parts);
    const unmountedAny = [...sawElements].some(el => !el.isConnected);
    const virtualized = unmountedAny || harvest.size > current().length;
    let hasIndexGap = false;
    for (let i = 1; i < harvestedIndices.length; i++) {
      if (harvestedIndices[i] !== harvestedIndices[i - 1] + 1) { hasIndexGap = true; break; }
    }
    const hasMonotonicIndices = harvestedIndices.length >= 2 && harvestedIndices.length >= parts.length && !hasIndexGap;
    const hasStreaming = Boolean(document.querySelector(STREAMING_SEL));
    const hasCollapsed = Boolean(document.querySelector(COLLAPSED_SEL));
    let coverage = 'confirmed_complete';
    if (P.abort || stoppedAtCheckpoint || timedOut || hitStepLimit || !topReached || hasIndexGap) {
      coverage = 'partial';
    } else if (hasStreaming || hasCollapsed || !(hasMonotonicIndices || (!virtualized && parts.length > 0))) {
      coverage = 'top_reached_unconfirmed';
    }
    const complete = coverage === 'confirmed_complete';
    const last = parts[parts.length - 1];
    P.cache = {
      source: 'scroll', path: location.pathname, messages, at: new Date().toISOString(), complete, coverage, topReached, timedOut, hitStepLimit,
      partKeys: new Set(parts.map(m => m.key)),
      lastPart: last ? { key: last.key, len: last.text.length } : null
    };
    progress({ phase: 'done', count: messages.length }, true);
    return { ok: true, count: messages.length, topReached, coverage, complete, aborted: !!P.abort, stoppedAtCheckpoint, timedOut, hitStepLimit, seconds: Math.round((Date.now() - t0) / 1000) };
  }

  P.loader = Object.freeze({
    fullLoad,
    scrollerFor,
    nudgeTop,
    stop: () => { P.abort = true; },
    decide: choice => { P.decision = choice === 'continue' ? 'continue' : 'stop'; }
  });
})();
