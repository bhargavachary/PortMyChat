// Message router between the side panel and this page. Safe to inject more than once.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { VERSION, MSG } = globalThis.PMC_PROTOCOL;
  const { alive } = P.core;

  async function scan({ strategy = 'auto', opts = {} }) {
    await P.teach.loadLearned();
    if (P.cache && P.cache.path !== location.pathname) P.cache = null; // navigated to another chat
    const results = P.detect.evaluate();
    const chosen = P.detect.choose(results, strategy);
    P.lastUsed = chosen ? chosen.id : null;
    const els = [];
    let messages = chosen ? P.extract.extract(chosen.items, { mediaInText: true, merge: true, ...opts }, els) : [];
    P.lastEls = els;
    let fromCache = false, cacheAt = null;
    // A full capture stays valid while everything on the page is already in it. It goes stale when a message
    // appears that it never saw (new message, another chat) or when its last message is still growing.
    if (P.cache && messages.length && P.cache.source === 'site') {
      if (!P.sitedata.stillMatches(P.cache, messages)) P.cache = null;
    } else if (P.cache && messages.length) {
      const c = P.cache;
      const unseen = messages.some(m => m.parts.some(k => !c.partKeys.has(k)));
      const tail = messages[messages.length - 1];
      const grew = c.lastPart && tail.parts[tail.parts.length - 1] === c.lastPart.key && tail.lastPartLen !== c.lastPart.len;
      if (unseen || grew) P.cache = null;
    }
    if (P.cache && P.cache.messages.length >= messages.length) {
      messages = P.cache.messages;
      fromCache = true;
      cacheAt = P.cache.at;
    }
    // How sure are we that this is the whole chat?
    const coverage = fromCache ? (P.cache.complete ? 'complete' : 'partial') : 'visible';
    const site = P.sites.current();
    return {
      ok: true, version: VERSION, site: site.name, siteId: site.id,
      url: location.origin + location.pathname, title: P.extract.title(messages),
      used: chosen ? chosen.id : null, strategies: P.detect.summary(results),
      fromCache, cacheAt, coverage, messages
    };
  }

  /** Scroll the page to a message and flash it. From a full capture the element may be gone: go to the top or bottom instead. */
  function jump({ index, which }) {
    const els = P.lastEls || [];
    const i = which === 'first' ? 0 : which === 'last' ? els.length - 1 : index;
    const el = els[i];
    if (el && el.isConnected && !(P.cache && which)) {
      el.scrollIntoView({ block: which === 'last' ? 'end' : 'start', behavior: 'smooth' });
      const r = () => el.getBoundingClientRect();
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483645;border:3px solid #0b57d0;border-radius:12px;transition:opacity .6s;opacity:1';
      document.body.append(box);
      const place = () => { const b = r(); Object.assign(box.style, { top: b.top - 4 + 'px', left: b.left - 4 + 'px', width: b.width + 8 + 'px', height: Math.min(b.height + 8, innerHeight) + 'px' }); };
      const iv = setInterval(place, 50); place();
      setTimeout(() => { box.style.opacity = '0'; }, 1600);
      setTimeout(() => { clearInterval(iv); box.remove(); }, 2300);
      return { ok: true, exact: true };
    }
    const first = (P.lastEls || [])[0] || document.body;
    const sc = P.loader.scrollerFor(first);
    if (which === 'last') sc.scrollTop = sc.scrollHeight; else P.loader.nudgeTop(sc, first.isConnected ? first : null);
    return { ok: true, exact: false };
  }

  /** Structure-only report for bug reports: no message text, no titles, no ids. */
  function diagnose() {
    const attrs = {};
    for (const el of document.querySelectorAll('main *')) {
      for (const a of el.attributes) if (a.name.startsWith('data-') || a.name === 'role') attrs[a.name] = (attrs[a.name] || 0) + 1;
    }
    return {
      ok: true, version: VERSION, site: P.sites.current().id, host: location.hostname,
      browser: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] || 'unknown',
      strategies: P.detect.summary(P.detect.evaluate()).map(s => `${s.id}:${s.count}(${s.users}u/${s.ais}a)`),
      articles: document.querySelectorAll('article').length,
      topAttributes: Object.entries(attrs).sort((a, b) => b[1] - a[1]).slice(0, 25)
    };
  }

  const ROUTES = {
    [MSG.TOGGLE]: req => (P.overlay.toggle(req.tabId), { ok: true, open: P.overlay.isOpen() }),
    [MSG.PING]: () => ({ ok: true, version: VERSION }),
    [MSG.SCAN]: scan,
    [MSG.LOAD]: async req => {
      P.loading = true;
      try {
        // Exact loading first where the site allows it; scrolling is the fallback.
        if (req.siteData !== false && P.sitedata.supported()) {
          const t0 = Date.now();
          const r = await P.sitedata.read();
          if (r.ok) {
            P.cache = { source: 'site', path: location.pathname, messages: r.messages, at: new Date().toISOString(), complete: true, topReached: true };
            return { ok: true, method: 'site', count: r.messages.length, complete: true, seconds: Math.round((Date.now() - t0) / 1000) };
          }
          const s = await P.loader.fullLoad(req);
          return { ...s, method: 'scroll', siteDataError: r.error };
        }
        return { ...(await P.loader.fullLoad(req)), method: 'scroll' };
      } finally { P.loading = false; }
    },
    [MSG.STOP]: () => (P.loader.stop(), { ok: true }),
    [MSG.DECIDE]: req => (P.loader.decide(req.choice), { ok: true }),
    [MSG.CLEAR_CACHE]: () => ((P.cache = null), { ok: true }),
    [MSG.TEACH]: req => P.teach.teach(req.role),
    [MSG.FORGET]: () => P.teach.forget(),
    [MSG.INSERT]: req => P.composer.insert(String(req.text || '')),
    [MSG.FETCH]: req => P.composer.fetchDataUrl(req.url),
    [MSG.DIAGNOSE]: diagnose,
    [MSG.JUMP]: jump
  };

  if (P.handler) { try { chrome.runtime.onMessage.removeListener(P.handler); } catch { /* old context */ } }
  P.handler = (msg, _sender, reply) => {
    const route = msg && ROUTES[msg.type];
    if (!route || !alive()) return false;
    Promise.resolve()
      .then(() => route(msg))
      .then(reply, err => reply({ ok: false, error: String((err && err.message) || err) }));
    return true; // async reply
  };
  if (alive()) chrome.runtime.onMessage.addListener(P.handler);
})();
