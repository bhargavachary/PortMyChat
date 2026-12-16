// Site adapters. The only file that knows each site's private markup.
// If a site changes its layout, the generic detection methods keep working; update selectors here when convenient.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { normRole } = P.core;

  const SITES = [
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      host: /(^|\.)(chatgpt\.com|chat\.openai\.com)$/,
      native() {
        const legacy = [...document.querySelectorAll('[data-message-author-role]')]
          .map(el => ({ el, role: normRole(el.getAttribute('data-message-author-role')) }))
          .filter(m => m.role);
        if (legacy.length) return legacy;
        // 2026 layout: one [data-transcript-key] block per message, each with a hidden "You said:" / "ChatGPT said:" h4.
        const out = [];
        for (const el of document.querySelectorAll('[data-transcript-key]')) {
          const r = el.querySelector('[data-conversation-role]');
          const role = r && normRole(r.getAttribute('data-conversation-role'));
          if (role) out.push({ el, role });
        }
        return out;
      },
      composer: '#prompt-textarea, form [contenteditable="true"], form textarea'
    },
    {
      id: 'claude',
      name: 'Claude',
      host: /(^|\.)claude\.ai$/,
      native: () => [...document.querySelectorAll(
        '[data-testid="user-message"], .font-claude-response, .font-claude-message, [data-testid="assistant-message"]'
      )].map(el => ({ el, role: el.matches('[data-testid="user-message"]') ? 'user' : 'assistant' })),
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

  // Any other site: generic detection methods and "Teach it" still apply.
  const fallback = () => ({
    id: 'other', name: location.hostname.replace(/^www\./, '') || 'Chat',
    native: () => [], composer: 'textarea, [contenteditable="true"]'
  });

  P.sites = Object.freeze({
    current: () => SITES.find(s => s.host.test(location.hostname)) || fallback()
  });
})();
