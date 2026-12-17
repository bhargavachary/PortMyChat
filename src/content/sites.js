// Site adapters. Combines 482eaaa multi-strategy base with v0.2.1 live ChatGPT & Claude selectors.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { normRole, topLevel, byDocOrder } = P.core;

  const SITES = [
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      host: /(^|\.)(chatgpt\.com|chat\.openai\.com)$/,
      native() {
        const candidates = [];
        // Candidate A: 2026 live bubble/response/search-unit-key markers
        const userBubbles = topLevel([...document.querySelectorAll('[data-user-message-bubble]')]);
        const rawAssist = topLevel([...document.querySelectorAll('[data-chatgpt-assistant-response], [data-final-response]')])
          .filter(el => !userBubbles.some(u => u.contains(el) || el.contains(u)));
        const orphanUnits = topLevel([...document.querySelectorAll('[data-chatgpt-search-unit-key]')])
          .filter(u => !userBubbles.some(x => u.contains(x) || x.contains(u)) && !rawAssist.some(x => u.contains(x) || x.contains(u)));
        if (userBubbles.length || rawAssist.length || orphanUnits.length) {
          const map = new Map();
          for (const el of userBubbles) map.set(el, 'user');
          for (const el of rawAssist) if (!map.has(el)) map.set(el, 'assistant');
          for (const el of orphanUnits) {
            if (map.has(el)) continue;
            const k = (el.getAttribute('data-chatgpt-search-unit-key') || '').toLowerCase();
            map.set(el, k.includes('user') ? 'user' : 'assistant');
          }
          candidates.push(topLevel([...map.keys()]).sort(byDocOrder).map(el => ({ el, role: map.get(el) })));
        }
        // Candidate B: [data-transcript-key] + [data-conversation-role]
        const tk = [];
        for (const el of document.querySelectorAll('[data-transcript-key]')) {
          const r = el.querySelector('[data-conversation-role]');
          const role = r && normRole(r.getAttribute('data-conversation-role'));
          if (role) tk.push({ el, role });
        }
        if (tk.length) candidates.push(tk);
        // Candidate C: Classic [data-message-author-role]
        const legacy = [...document.querySelectorAll('[data-message-author-role]')]
          .map(el => ({ el, role: normRole(el.getAttribute('data-message-author-role')) }))
          .filter(m => m.role);
        if (legacy.length) candidates.push(legacy);
        if (!candidates.length) return [];
        return candidates.sort((a, b) => b.length - a.length)[0];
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
        const map = new Map();
        for (const el of users) map.set(el, 'user');
        for (const el of assists) if (!map.has(el)) map.set(el, 'assistant');
        return topLevel([...map.keys()]).sort(byDocOrder).map(el => ({ el, role: map.get(el) }));
      },
      composer: 'div.ProseMirror[contenteditable="true"], [contenteditable="true"], textarea'
    },
    {
      id: 'gemini',
      name: 'Gemini',
      host: /(^|\.)gemini\.google\.com$/,
      native: () => [...document.querySelectorAll('user-query, model-response')]
        .map(el => ({ el, role: el.tagName.toLowerCase() === 'user-query' ? 'user' : 'assistant' })),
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
