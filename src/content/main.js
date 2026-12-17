// Message router between the overlay panel and the active page. Safe to inject more than once.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { VERSION, MSG } = globalThis.PMC_PROTOCOL;
  const { alive, parseConversationId } = P.core;

  function collectIdentitySignals(items) {
    const explicitConvIds = new Set();
    const mainRoots = new Set();
    const unitKeys = new Set();
    const indices = [];
    for (const { el } of items) {
      const convHost = el.matches('[data-conversation-id]') ? el : el.closest('[data-conversation-id]');
      const cid = convHost?.getAttribute('data-conversation-id');
      if (cid) explicitConvIds.add(cid);

      const mainHost = el.closest('main');
      if (mainHost) mainRoots.add(mainHost);

      const uEl = el.matches('[data-chatgpt-search-unit-key]') ? el : el.closest('[data-chatgpt-search-unit-key]');
      const uk = uEl?.getAttribute('data-chatgpt-search-unit-key') || '';
      if (uk) {
        unitKeys.add(uk);
        const idxMatch = uk.match(/:(\d+):(?:user|assistant|model)$/i);
        if (idxMatch) {
          const n = Number(idxMatch[1]);
          if (n < 10000) indices.push(n);
        }
      }

      const turnEl = el.matches('[data-testid^="conversation-turn-"]') ? el : el.closest('[data-testid^="conversation-turn-"]');
      const tid = turnEl?.getAttribute('data-testid') || '';
      const m = tid.match(/conversation-turn-(\d+)/);
      if (m) indices.push(Number(m[1]));
    }
    return { explicitConvIds, mainRoots, unitKeys, indices };
  }

  function evaluateIdentity(site, path, conversationId, messages, items) {
    const { explicitConvIds, mainRoots, unitKeys, indices } = collectIdentitySignals(items);
    const uniqIndices = [];
    for (const idx of indices) if (uniqIndices[uniqIndices.length - 1] !== idx) uniqIndices.push(idx);
    let identityStatus = 'verified';
    let identityReason = '';
    P.knownThreads = P.knownThreads || new Map();

    if (messages.length > 0) {
      if (explicitConvIds.size > 1) {
        identityStatus = 'ambiguous';
        identityReason = 'Visible messages belong to multiple conversation IDs. Wait for the page to settle and click Rescan.';
      } else if (conversationId && explicitConvIds.size === 1 && [...explicitConvIds][0] !== conversationId) {
        identityStatus = 'ambiguous';
        identityReason = 'Visible messages do not match the active conversation URL. Wait for the new chat to load and click Rescan.';
      } else if (mainRoots.size > 1) {
        identityStatus = 'ambiguous';
        identityReason = 'Visible messages span multiple conversation containers. Wait for the page to settle and click Rescan.';
      }

      const keysSig = messages.map(m => m.key).join('|');
      if (identityStatus === 'verified' && P.lastIdentity && P.lastIdentity.path !== path) {
        const sameFirst = Boolean(messages[0]?.key && messages[0].key === P.lastIdentity.firstKey);
        const allPrevUnitKeys =
          unitKeys.size > 0 &&
          P.lastIdentity.unitKeys?.size > 0 &&
          [...unitKeys].every(k => P.lastIdentity.unitKeys.has(k));
        if (allPrevUnitKeys || keysSig === P.lastIdentity.keysSig || sameFirst) {
          identityStatus = 'stale';
          identityReason = 'Switched to a new conversation URL, but the previous chat is still visible. Wait for the new chat to finish rendering and click Rescan.';
        }
      }

      if (identityStatus === 'verified') {
        for (const [otherPath, info] of P.knownThreads.entries()) {
          if (otherPath === path) continue;
          const allOtherUnits = unitKeys.size > 0 && info.unitKeys.size > 0 && [...unitKeys].every(k => info.unitKeys.has(k));
          if (keysSig === info.keysSig || allOtherUnits) {
            identityStatus = 'stale';
            identityReason = 'Visible messages match another recently visited conversation. Wait for the active chat to finish rendering and click Rescan.';
            break;
          }
        }
      }

      if (identityStatus === 'verified' && P.navAwayPaths?.has(path) && P.knownThreads.has(path)) {
        const known = P.knownThreads.get(path);
        const hasOverlap = messages.some(m => known.keysSet.has(m.key));
        if (!hasOverlap) {
          identityStatus = 'stale';
          identityReason = 'Returned to this conversation URL, but another chat is still visible. Wait for the active chat to finish rendering and click Rescan.';
        }
      }
    }

    if (identityStatus === 'verified' && messages.length > 0) {
      const keysSet = new Set(messages.map(m => m.key));
      const rec = {
        path,
        conversationId,
        unitKeys,
        firstKey: messages[0]?.key || null,
        keysSig: messages.map(m => m.key).join('|'),
        keysSet,
        title: P.extract.title(messages)
      };
      P.lastIdentity = rec;
      P.knownThreads.set(path, rec);
      if (P.navAwayPaths?.has(path)) P.sawNavAwayFrom = null;
    }

    return { identityStatus, identityReason, indices: uniqIndices };
  }

  function collectWarnings(site, items, messages, indices, coverage) {
    const warnings = [];
    const isControlChrome = el => el.matches?.('button[data-testid="stop-button"],button[aria-label*="Stop"]')
      ? Boolean(el.closest('nav,aside,header,[role="navigation"],[role="dialog"]'))
      : Boolean(P.detect?.isChrome?.(el));
    const hasLive = sel => [...document.querySelectorAll(sel)].some(el => !isControlChrome(el) && !(P.detect?.isHiddenCopy?.(el)));
    if (hasLive('button[data-testid="stop-button"],button[aria-label*="Stop generating"],button[aria-label*="Stop response"],button[aria-label*="Stop streaming"],[data-is-streaming="true"],model-response[aria-busy="true"],.result-streaming')) {
      warnings.push({ code: 'STREAMING_IN_PROGRESS', message: 'Reply appears to still be streaming; the latest turn may be partial.' });
    }
    if (hasLive('details:not([open]),[aria-expanded="false"][data-testid*="thought"],model-thoughts button[aria-expanded="false"],[data-testid*="artifact"],.artifact-block-cell,immersive-entry-chip,deep-research-confirmation-widget')) {
      warnings.push({ code: 'COLLAPSED_OR_ARTIFACT_CONTENT', message: 'Collapsed thinking or interactive artifact/canvas cards detected; unexpanded panels are not included in DOM text.' });
    }
    if (indices.length > 1) {
      for (let i = 1; i < indices.length; i++) {
        if (indices[i] !== indices[i - 1] + 1) {
          warnings.push({ code: 'TURN_INDEX_GAP', message: 'Detected a gap in DOM turn indices; use Load full chat to capture unmounted turns.' });
          break;
        }
      }
    }
    const mediaTurns = messages.filter(m => (m.media || []).length > 0).length;
    if (mediaTurns > 0) {
      warnings.push({ code: 'NON_TEXT_ATTACHMENTS', message: `${mediaTurns} turn(s) include non-text attachments (use Chat + media for ZIP/PDF packaging).` });
    }
    if (coverage === 'visible' && hasLive('[data-testid*="load-earlier"],[data-testid*="show-more"],[data-test-id*="load-more"],button[aria-label*="Load earlier"]')) {
      warnings.push({ code: 'SCROLLED_OR_VIRTUALIZED', message: 'Earlier turns may be collapsed above the current viewport.' });
    }
    void site; void items;
    return warnings;
  }

  async function scan({ strategy = 'auto', opts = {} }) {
    await P.teach.loadLearned();
    const href = location.href, path = location.pathname;
    if (P.lastSeenPath && P.lastSeenPath !== path) {
      P.navAwayPaths = P.navAwayPaths || new Set();
      P.navAwayPaths.add(P.lastSeenPath);
      if (P.lastIdentity?.path) P.navAwayPaths.add(P.lastIdentity.path);
    }
    P.lastSeenPath = path;
    const thinking = Boolean(opts.thinking);
    if (P.cache && (P.cache.path !== path || (P.cache.href && P.cache.href !== href) || (P.cache.thinking !== undefined && Boolean(P.cache.thinking) !== thinking))) P.cache = null;
    const site = P.sites.current();
    const conversationId = parseConversationId(site.id, path);

    const results = P.detect.evaluate();
    const chosen = P.detect.choose(results, strategy);
    P.lastUsed = chosen ? chosen.id : null;
    if (P.cache && P.cache.strategy && chosen && chosen.id !== P.cache.strategy && strategy !== 'auto') P.cache = null;
    const chosenItems = chosen ? chosen.items : [];
    const els = [];
    let messages = chosen ? P.extract.extract(chosenItems, { mediaInText: true, merge: true, ...opts }, els) : [];
    P.lastEls = els;

    const { identityStatus, identityReason, indices } = evaluateIdentity(site, path, conversationId, messages, chosenItems);
    if (identityStatus !== 'verified') {
      P.cache = null;
    }

    let fromCache = false, cacheAt = null;
    if (identityStatus === 'verified' && P.cache && messages.length) {
      const c = P.cache;
      const unseen = messages.some(m => m.parts.some(k => !c.partKeys.has(k)));
      const tail = messages[messages.length - 1];
      const grew = c.lastPart && tail.parts[tail.parts.length - 1] === c.lastPart.key && tail.lastPartLen !== c.lastPart.len;
      if (unseen || grew) P.cache = null;
    }
    if (identityStatus === 'verified' && P.cache && P.cache.messages.length >= messages.length) {
      messages = P.cache.messages;
      fromCache = true;
      cacheAt = P.cache.at;
    }

    let coverage = fromCache ? (P.cache.coverage || (P.cache.complete ? 'confirmed_complete' : 'partial')) : 'visible';
    const warnings = identityStatus === 'verified' ? collectWarnings(site, chosenItems, messages, indices, coverage) : [];
    if (warnings.some(w => w.code === 'TURN_INDEX_GAP') && coverage !== 'visible') {
      coverage = 'partial';
    } else if (coverage === 'confirmed_complete' && warnings.some(w => w.code === 'STREAMING_IN_PROGRESS' || w.code === 'COLLAPSED_OR_ARTIFACT_CONTENT')) {
      coverage = 'top_reached_unconfirmed';
    }
    const title = identityStatus === 'verified'
      ? P.extract.title(messages)
      : (P.lastIdentity?.title || 'Previous conversation (stale)');

    return {
      ok: true, version: VERSION, site: site.name, siteId: site.id,
      url: location.origin + path, conversationId, title,
      capturedAt: new Date().toISOString(),
      identityStatus, identityReason,
      used: chosen ? chosen.id : null, strategies: P.detect.summary(results),
      fromCache, cacheAt, coverage, warnings, messages
    };
  }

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
    const list = P.lastEls || [];
    const first = list.find(n => n && n.isConnected) || document.body;
    const sc = P.loader.scrollerFor(first);
    if (which === 'last') sc.scrollTop = sc.scrollHeight;
    else if (which === 'first') P.loader.nudgeTop(sc, first !== document.body ? first : null);
    else {
      const total = Math.max(1, (list.length || 1) - 1);
      const ratio = Math.min(1, Math.max(0, (Number(index) || 0) / total));
      sc.scrollTop = Math.round(ratio * Math.max(0, sc.scrollHeight - sc.clientHeight));
      return { ok: true, exact: false, unmounted: true, index };
    }
    return { ok: true, exact: false };
  }

  function diagnose() {
    const attrs = {};
    const hiddenFn = P.detect?.isHiddenCopy;
    const mains = [...document.querySelectorAll('main,[role="main"]')];
    const visibleMains = mains.filter(m => !(hiddenFn ? hiddenFn(m) : m.closest('[hidden],[aria-hidden="true"],[inert]'))).length;
    const root = mains.find(m => !(hiddenFn ? hiddenFn(m) : false)) || document.body;
    for (const el of (root ? root.querySelectorAll('*') : [])) {
      for (const a of el.attributes) if (a.name.startsWith('data-') || a.name === 'role') attrs[a.name] = (attrs[a.name] || 0) + 1;
    }
    const firstEl = (P.lastEls || []).find(n => n && n.isConnected) || root || document.body;
    const sc = P.loader?.scrollerFor ? P.loader.scrollerFor(firstEl) : null;
    const evals = P.detect.evaluate();
    return {
      ok: true, version: VERSION, site: P.sites.current().id, host: location.hostname,
      browser: navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] || 'unknown',
      visibleMains,
      strategies: evals.map(s => ({ id: s.id, visible: s.count, users: s.users, ais: s.ais })),
      scroller: sc ? { scrollHeight: sc.scrollHeight, clientHeight: sc.clientHeight, scrollTop: sc.scrollTop } : null,
      articles: document.querySelectorAll('article').length,
      topAttributes: Object.entries(attrs).sort((a, b) => b[1] - a[1]).slice(0, 30)
    };
  }

  const ROUTES = {
    [MSG.TOGGLE]: req => (P.overlay.toggle(req.tabId), { ok: true, open: P.overlay.isOpen() }),
    [MSG.PING]: () => ({ ok: true, version: VERSION }),
    [MSG.SCAN]: scan,
    [MSG.LOAD]: async req => {
      P.loading = true;
      try {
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
    return true;
  };
  if (alive()) chrome.runtime.onMessage.addListener(P.handler);
})();
