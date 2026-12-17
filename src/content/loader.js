// Scroll through the whole chat on the visible page: reach the beginning, then walk down once and gather new messages.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { MSG } = globalThis.PMC_PROTOCOL;
  const { sleep, alive } = P.core;

  const DEFAULTS = {
    olderMs: 60000, quietMs: 600, roundMaxMs: 6000, topRounds: 2,
    stepQuietMs: 120, stepMaxMs: 1200, stepFraction: 0.8,
    maxSteps: 1500, checkpointMs: 90000, checkpointEvery: 500, decideTimeoutMs: 60000
  };
  const EXPAND_RE = /^(show more|read more|see more|show full message|expand)$/i;
  const BUSY_SEL = '[aria-busy="true"],[role="progressbar"]';
  const STREAMING_SEL = 'button[data-testid="stop-button"],button[aria-label*="Stop generating"],button[aria-label*="Stop response"],button[aria-label*="Stop streaming"],[data-is-streaming="true"],model-response[aria-busy="true"],.result-streaming';
  const COLLAPSED_SEL = 'details:not([open]),[aria-expanded="false"][data-testid*="thought"],model-thoughts button[aria-expanded="false"],[data-testid*="artifact"],.artifact-block-cell,immersive-entry-chip,deep-research-confirmation-widget';

  let activeLoadId = 0, activeNavCb = null, activeStopCb = null;

  const canScroll = p => {
    const oy = getComputedStyle(p).overflowY;
    return (oy === 'auto' || oy === 'scroll' || oy === 'overlay') && p.scrollHeight > p.clientHeight + 20;
  };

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
  const isControlChrome = el => el.matches?.('button[data-testid="stop-button"],button[aria-label*="Stop"]')
    ? Boolean(el.closest('nav,aside,header,[role="navigation"],[role="dialog"]'))
    : Boolean(P.detect?.isChrome?.(el));
  const hasLiveMatch = sel => [...document.querySelectorAll(sel)].some(el => !isControlChrome(el) && !(P.detect?.isHiddenCopy?.(el)));

  function settle(root, quietMs, maxMs, signal) {
    if (signal?.aborted) return Promise.resolve();
    return new Promise(resolve => {
      const t0 = performance.now();
      let last = t0, done = false;
      const bump = () => { last = performance.now(); };
      const mo = new MutationObserver(bump);
      mo.observe(root, { childList: true, subtree: true, characterData: true });
      let po = null;
      try { po = new PerformanceObserver(list => { if (list.getEntries().length) bump(); }); po.observe({ type: 'resource' }); } catch { po = null; }
      let iv = 0;
      const finish = () => {
        if (done) return; done = true;
        clearInterval(iv); mo.disconnect(); po?.disconnect();
        signal?.removeEventListener('abort', finish);
        resolve();
      };
      signal?.addEventListener('abort', finish, { once: true });
      iv = setInterval(() => {
        const now = performance.now();
        const busy = [...root.querySelectorAll(BUSY_SEL)].some(isShown);
        if (signal?.aborted || (!busy && now - last >= quietMs) || now - t0 >= maxMs) finish();
      }, 50);
    });
  }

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
    if (!r.width && !r.height) return true;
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

  async function checkpoint(info, timeoutMs, signal) {
    if (signal?.aborted) return 'stop';
    P.decision = null;
    progress({ phase: 'checkpoint', ...info }, true);
    const until = Date.now() + timeoutMs;
    while (!P.decision && !P.abort && !signal?.aborted && Date.now() < until) await sleep(50);
    const choice = (P.abort || signal?.aborted) ? 'stop' : (P.decision || 'stop');
    P.decision = null;
    return choice;
  }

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

  function turnIdOfEl(el) {
    const scope = P.extract.scopeOf(el);
    const th = el.closest('[data-transcript-key],[data-testid^="conversation-turn-"],[data-chatgpt-search-unit-key]');
    return th ? (th.getAttribute('data-transcript-key') || th.getAttribute('data-testid') || th.getAttribute('data-chatgpt-search-unit-key') || '') : (scope.getAttribute('data-message-id') || '');
  }

  async function fullLoad(req) {
    const L = { ...DEFAULTS, ...(req.limits || {}) };
    const loadId = ++activeLoadId;
    P.abort = false;
    const startHref = location.href, startPath = location.pathname, startEpoch = P.navEpoch || 0;
    const ac = new AbortController();
    let didSwitch = false;
    const switched = () => didSwitch || location.href !== startHref || location.pathname !== startPath || (P.navEpoch || 0) !== startEpoch || loadId !== activeLoadId;
    const checkSwitch = () => {
      if (!didSwitch && (location.href !== startHref || location.pathname !== startPath || (P.navEpoch || 0) !== startEpoch || loadId !== activeLoadId)) {
        didSwitch = true; P.abort = true; P.cache = null;
        if (!ac.signal.aborted) ac.abort();
      }
    };
    P._navListeners = P._navListeners || new Set();
    P._navListeners.add(checkSwitch);
    if (!P._historyHooked && history?.pushState) {
      P._historyHooked = true;
      const op = history.pushState, orp = history.replaceState;
      history.pushState = function (...args) { const r = op.apply(this, args); for (const fn of (P._navListeners || [])) { try { fn(); } catch {} } return r; };
      history.replaceState = function (...args) { const r = orp.apply(this, args); for (const fn of (P._navListeners || [])) { try { fn(); } catch {} } return r; };
    }
    const onStop = () => { P.abort = true; if (!ac.signal.aborted) ac.abort(); };
    activeNavCb = checkSwitch;
    activeStopCb = onStop;
    addEventListener('popstate', checkSwitch);
    addEventListener('hashchange', checkSwitch);
    const navPoll = setInterval(checkSwitch, 50);

    try {
      const t0 = Date.now();
      const opts = { ...req.opts, mediaInText: true, merge: false };
      const chosen = P.detect.choose(P.detect.evaluate(), req.strategy);
      if (!chosen || !chosen.count) return { ok: false, error: 'No messages detected to start from.' };
      const current = () => P.detect.runOne(chosen.id);
      const sc = scrollerFor(chosen.items[0].el);
      const root = sc === document.scrollingElement || sc === document.documentElement ? document.body : sc;

      let topReached = false, timedOut = false, streak = 0, lastSig = '';
      while (!P.abort && !switched() && Date.now() - t0 < L.olderMs) {
        nudgeTop(sc, current()[0]?.el);
        await settle(root, L.quietMs, L.roundMaxMs, ac.signal);
        checkSwitch();
        if (switched()) break;
        const items = current();
        const sig = `${items.length}|${(items[0]?.el.textContent || '').slice(0, 120)}|${sc.scrollHeight}`;
        progress({ phase: 'older', count: items.length });
        if (sc.scrollTop <= 2 && sig === lastSig) {
          if (++streak >= L.topRounds) { topReached = true; break; }
        } else { streak = 0; lastSig = sig; }
      }
      checkSwitch();
      if (switched()) { P.cache = null; if (loadId === activeLoadId) progress({ phase: 'done', count: 0 }, true); return { ok: false, aborted: true, switched: true, error: 'Conversation changed while loading.' }; }
      if (!topReached && !P.abort && Date.now() - t0 >= L.olderMs) timedOut = true;

      const harvestList = []; // { el, m, prevKey, tidx }
      const elToSlot = new WeakMap();
      const uniqueTurnSlot = new Map();
      const seen = new WeakMap();
      const sawElements = new Set();
      let chars = 0;
      const take = () => {
        checkSwitch();
        if (switched()) return;
        const allLive = current();
        const tidCounts = new Map();
        const liveIndexMap = new Map();
        allLive.forEach((item, idx) => {
          liveIndexMap.set(item.el, idx);
          const tid = turnIdOfEl(item.el);
          if (tid) tidCounts.set(tid, (tidCounts.get(tid) || 0) + 1);
        });
        const fresh = allLive.filter(({ el }) => {
          sawElements.add(el);
          const len = el.textContent.length;
          if (seen.get(el) === len) return false;
          seen.set(el, len);
          return true;
        });
        if (!fresh.length) return;
        if (req.expand !== false) expand(fresh);
        const fEls = [];
        const extracted = P.extract.extract(fresh, opts, fEls);
        const matchedThisPass = new Set();
        let lastMatchedIdx = -1;
        for (let i = 0; i < extracted.length; i++) {
          const m = extracted[i];
          const el = fEls[i];
          const liveIdx = liveIndexMap.get(el) ?? -1;
          const prevLiveEl = liveIdx > 0 ? allLive[liveIdx - 1].el : null;
          const prevSlot = prevLiveEl && elToSlot.has(prevLiveEl) ? elToSlot.get(prevLiveEl) : -1;
          const prevKey = prevSlot >= 0 ? harvestList[prevSlot].m.key : '';
          const tid = m.turnId || '';
          const isUniqueTid = Boolean(tid && tidCounts.get(tid) === 1);
          const tidx = turnIndexOf(el);
          let slotIdx = -1;
          if (elToSlot.has(el)) {
            slotIdx = elToSlot.get(el);
            chars += m.text.length - harvestList[slotIdx].m.text.length;
            harvestList[slotIdx].m = m;
            if (tidx != null) harvestList[slotIdx].tidx = tidx;
          } else if (isUniqueTid && uniqueTurnSlot.has(tid)) {
            slotIdx = uniqueTurnSlot.get(tid);
            chars += m.text.length - harvestList[slotIdx].m.text.length;
            harvestList[slotIdx] = { el, m, prevKey, tidx: tidx ?? harvestList[slotIdx].tidx };
            elToSlot.set(el, slotIdx);
          } else {
            const relinkIdx = harvestList.findIndex((slot, idx) =>
              idx > lastMatchedIdx && !matchedThisPass.has(idx) && !slot.el.isConnected && slot.m.key === m.key && slot.prevKey === prevKey
            );
            if (relinkIdx !== -1) {
              slotIdx = relinkIdx;
              harvestList[slotIdx].el = el;
              harvestList[slotIdx].m = m;
              if (tidx != null) harvestList[slotIdx].tidx = tidx;
              elToSlot.set(el, slotIdx);
            } else {
              harvestList.push({ el, m, prevKey, tidx });
              slotIdx = harvestList.length - 1;
              chars += m.text.length;
              elToSlot.set(el, slotIdx);
              if (isUniqueTid) uniqueTurnSlot.set(tid, slotIdx);
            }
          }
          matchedThisPass.add(slotIdx);
          if (slotIdx > lastMatchedIdx) lastMatchedIdx = slotIdx;
        }
      };

      sc.scrollTop = 0;
      await settle(root, L.stepQuietMs, L.stepMaxMs, ac.signal);
      checkSwitch();
      let nextAskAt = Date.now() + L.checkpointMs, nextAskCount = L.checkpointEvery, stoppedAtCheckpoint = false, reachedBottom = false, hitStepLimit = false;
      for (let step = 0; step < L.maxSteps && !P.abort && !switched(); step++) {
        take();
        if (switched()) break;
        const pct = Math.min(99, Math.round(100 * (sc.scrollTop + sc.clientHeight) / Math.max(1, sc.scrollHeight)));
        progress({ phase: 'capture', count: harvestList.length, pct });
        if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4) { reachedBottom = true; break; }

        if (Date.now() >= nextAskAt || harvestList.length >= nextAskCount) {
          const choice = await checkpoint({ count: harvestList.length, tokens: Math.ceil(chars / 4), seconds: Math.round((Date.now() - t0) / 1000), pct }, L.decideTimeoutMs, ac.signal);
          checkSwitch();
          if (switched()) break;
          if (choice !== 'continue') { stoppedAtCheckpoint = true; break; }
          nextAskAt = Date.now() + L.checkpointMs;
          nextAskCount = harvestList.length + L.checkpointEvery;
        }
        sc.scrollTop += Math.max(120, sc.clientHeight * L.stepFraction);
        await settle(root, L.stepQuietMs, L.stepMaxMs, ac.signal);
        checkSwitch();
      }
      checkSwitch();
      if (switched()) { P.cache = null; if (loadId === activeLoadId) progress({ phase: 'done', count: 0 }, true); return { ok: false, aborted: true, switched: true, error: 'Conversation changed while loading.' }; }
      if (!stoppedAtCheckpoint && !P.abort && !reachedBottom) hitStepLimit = true;
      if (!stoppedAtCheckpoint && !P.abort) { await settle(root, L.stepQuietMs, L.stepMaxMs, ac.signal); checkSwitch(); if (!switched()) take(); sc.scrollTop = sc.scrollHeight; }
      checkSwitch();
      if (switched()) { P.cache = null; if (loadId === activeLoadId) progress({ phase: 'done', count: 0 }, true); return { ok: false, aborted: true, switched: true, error: 'Conversation changed while loading.' }; }

      const parts = harvestList.map(s => s.m);
      const messages = P.extract.mergeRuns(parts);
      const unmountedAny = [...sawElements].some(el => !el.isConnected);
      const virtualized = unmountedAny || harvestList.length > current().length;
      const rawIndices = harvestList.map(s => s.tidx).filter(v => v != null);
      const uniqIndices = [];
      for (const idx of rawIndices) if (uniqIndices[uniqIndices.length - 1] !== idx) uniqIndices.push(idx);
      let hasIndexGap = false;
      for (let i = 1; i < uniqIndices.length; i++) {
        if (uniqIndices[i] !== uniqIndices[i - 1] + 1) { hasIndexGap = true; break; }
      }
      const hasStartGap = uniqIndices.length > 0 && uniqIndices[0] > 1;
      const hasMonotonicIndices = uniqIndices.length >= 2 && rawIndices.length >= parts.length && !hasIndexGap && !hasStartGap;
      const hasStreaming = hasLiveMatch(STREAMING_SEL);
      const hasCollapsed = hasLiveMatch(COLLAPSED_SEL);
      let coverage = 'confirmed_complete';
      if (P.abort || stoppedAtCheckpoint || timedOut || hitStepLimit || !topReached || hasIndexGap || hasStartGap) {
        coverage = 'partial';
      } else if (hasStreaming || hasCollapsed || !(hasMonotonicIndices || (!virtualized && parts.length > 0))) {
        coverage = 'top_reached_unconfirmed';
      }
      if (switched()) { P.cache = null; return { ok: false, aborted: true, switched: true, error: 'Conversation changed while loading.' }; }
      const complete = coverage === 'confirmed_complete';
      const last = parts[parts.length - 1];
      P.cache = {
        source: 'scroll', href: location.href, path: location.pathname, strategy: chosen.id, thinking: Boolean(opts.thinking),
        messages, at: new Date().toISOString(), complete, coverage, topReached, timedOut, hitStepLimit,
        partKeys: new Set(parts.map(m => m.key)),
        lastPart: last ? { key: last.key, len: last.text.length } : null
      };
      progress({ phase: 'done', count: messages.length }, true);
      const stopReason = P.abort ? 'stopped_by_user' : stoppedAtCheckpoint ? 'checkpoint' : timedOut ? 'older_timeout' : hitStepLimit ? 'step_limit' : 'completed';
      return { ok: true, count: messages.length, observedParts: parts.length, topReached, reachedBottom, coverage, complete, stopReason, hasIndexGap, hasStartGap, virtualized, aborted: !!P.abort, stoppedAtCheckpoint, timedOut, hitStepLimit, seconds: Math.round((Date.now() - t0) / 1000) };
    } finally {
      clearInterval(navPoll);
      removeEventListener('popstate', checkSwitch);
      removeEventListener('hashchange', checkSwitch);
      P._navListeners?.delete(checkSwitch);
      if (activeNavCb === checkSwitch) activeNavCb = null;
      if (activeStopCb === onStop) activeStopCb = null;
    }
  }

  P.loader = Object.freeze({
    fullLoad,
    scrollerFor,
    nudgeTop,
    onNavChange: () => activeNavCb?.(),
    stop: () => { P.abort = true; try { activeStopCb?.(); } catch { /* ignore */ } },
    decide: choice => { P.decision = choice === 'continue' ? 'continue' : 'stop'; },
    limits: DEFAULTS
  });
})();
