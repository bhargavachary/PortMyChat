// Site adapters. Combines 482eaaa multi-strategy base with hardened 2026 ChatGPT & Claude selectors.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { normRole, topLevel, byDocOrder, inferRole } = P.core;

  function cleanCandidate(raw) {
    const seen = new Map();
    const hiddenFn = P.detect?.isHiddenCopy;
    const chromeFn = P.detect?.isChrome || (el => Boolean(!el || el.closest('nav,aside,header,footer,form,[role="navigation"],[role="dialog"]')));
    for (const item of raw) {
      const el = item && item.el;
      if (!el || !el.isConnected || seen.has(el)) continue;
      if (!(el.textContent || '').trim() && !el.querySelector('img')) continue;
      if (chromeFn(el)) continue;
      if (hiddenFn ? hiddenFn(el) : el.closest('[hidden],[aria-hidden="true"],[inert]')) continue;
      seen.set(el, item);
    }
    const keep = new Set(topLevel([...seen.keys()]));
    return [...seen.values()].filter(item => keep.has(item.el)).sort((a, b) => byDocOrder(a.el, b.el));
  }

  function scoreCandidate(items) {
    if (!items.length) return 0;
    const users = items.filter(i => i.role === 'user').length;
    const ais = items.filter(i => i.role === 'assistant').length;
    return items.length * (users && ais ? 1 : 0.35);
  }

  const SITES = [
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      host: /(^|\.)(chatgpt\.com|chat\.openai\.com)$/,
      native() {
        const pools = [];

        // Pool A: Classic [data-message-author-role]
        const legacy = [...document.querySelectorAll('[data-message-author-role]')]
          .map(el => ({ el, role: normRole(el.getAttribute('data-message-author-role')) }))
          .filter(m => m.role);
        if (legacy.length) pools.push(cleanCandidate(legacy));

        // Pool B: [data-transcript-key] 2026 blocks
        const tk = [];
        for (const el of document.querySelectorAll('[data-transcript-key]')) {
          const key = el.getAttribute('data-transcript-key') || '';
          if (/reasoning|thought/i.test(key)) continue;
          const r = el.querySelector('[data-conversation-role]');
          let role = r ? normRole(r.getAttribute('data-conversation-role')) : null;
          if (!role) {
            if (/^user/i.test(key) || el.querySelector('[data-user-message-bubble]')) role = 'user';
            else if (/^assistant/i.test(key) || el.querySelector('[data-response-body],[data-chatgpt-assistant-response],[data-final-response]')) role = 'assistant';
            else role = inferRole(el);
          }
          if (role) tk.push({ el, role });
        }
        if (tk.length) pools.push(cleanCandidate(tk));

        // Pool C: Standard conversation-turn containers
        const turns = [];
        for (const el of topLevel([...document.querySelectorAll('[data-testid^="conversation-turn-"]')])) {
          const roleNode = el.querySelector('[data-message-author-role],[data-conversation-role]');
          let role = roleNode ? normRole(roleNode.getAttribute('data-message-author-role') || roleNode.getAttribute('data-conversation-role')) : null;
          if (!role && el.querySelector('[data-user-message-bubble]')) role = 'user';
          if (!role && el.querySelector('[data-chatgpt-assistant-response],[data-final-response],[data-response-body]')) role = 'assistant';
          if (!role) role = inferRole(el);
          turns.push({ el, role });
        }
        if (turns.length) pools.push(cleanCandidate(turns));

        // Pool D: 2026 live bubble / response / orphan search-unit markers
        const userBubbles = topLevel([...document.querySelectorAll('[data-user-message-bubble]')]);
        const rawAssist = topLevel([...document.querySelectorAll('[data-chatgpt-assistant-response], [data-final-response], [data-response-body]')])
          .filter(el => !userBubbles.some(u => u.contains(el) || el.contains(u)));
        const orphanUnits = topLevel([...document.querySelectorAll('[data-chatgpt-search-unit-key]')])
          .filter(u => !userBubbles.some(x => u.contains(x) || x.contains(u)) && !rawAssist.some(x => u.contains(x) || x.contains(u)))
          .filter(u => !u.closest('[data-transcript-key*="reasoning"],[data-transcript-key*="thought"]') && !/reasoning|thought/i.test(u.getAttribute('data-chatgpt-search-unit-key') || ''));
        if (userBubbles.length || rawAssist.length || orphanUnits.length) {
          const rawD = [];
          for (const el of userBubbles) rawD.push({ el, role: 'user' });
          for (const el of rawAssist) rawD.push({ el, role: 'assistant' });
          for (const el of orphanUnits) rawD.push({ el, role: inferRole(el) });
          pools.push(cleanCandidate(rawD));
        }

        const nonEmpty = pools.filter(p => p.length > 0);
        if (!nonEmpty.length) return [];
        nonEmpty.sort((a, b) => scoreCandidate(b) - scoreCandidate(a) || b.length - a.length);
        return nonEmpty[0];
      },
      composer: '#prompt-textarea, form [contenteditable="true"], form textarea'
    },
    {
      id: 'claude',
      name: 'Claude',
      host: /(^|\.)claude\.ai$/,
      native() {
        const users = topLevel([...document.querySelectorAll('[data-testid="user-message"], .font-user-message')]);
        const assists = topLevel([...document.querySelectorAll(
          '[data-testid="assistant-message"], .font-claude-response, .font-claude-message, .standard-markdown, .progressive-markdown, [data-testid="chat-message-text"]'
        )]).filter(el => !users.some(u => u.contains(el) || el.contains(u)));
        const raw = [];
        for (const el of users) raw.push({ el, role: 'user' });
        for (const el of assists) raw.push({ el, role: 'assistant' });
        return cleanCandidate(raw);
      },
      composer: 'div.ProseMirror[contenteditable="true"], [contenteditable="true"], textarea'
    },
    {
      id: 'gemini',
      name: 'Gemini',
      host: /(^|\.)gemini\.google\.com$/,
      native: () => cleanCandidate([...document.querySelectorAll('user-query, model-response')]
        .map(el => ({ el, role: el.tagName.toLowerCase() === 'user-query' ? 'user' : 'assistant' }))),
      composer: 'rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"], [contenteditable="true"]'
    }
  ];

  const fallback = () => ({
    id: 'other', name: location.hostname.replace(/^www\./, '') || 'Chat',
    native: () => [], composer: 'textarea, [contenteditable="true"]'
  });

  P.sites = Object.freeze({
    current: () => SITES.find(s => s.host.test(location.hostname)) || fallback()
  });
})();
