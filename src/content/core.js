// Core helpers shared by every content module. All modules hang off one namespace: globalThis.__PMC__.
(() => {
  'use strict';
  const P = (globalThis.__PMC__ ??= {});

  const USER_RE = /^\s*(you said|you wrote|you asked|your (message|prompt))\b/i;
  const AI_RE = /^\s*(chatgpt|claude|gemini|copilot|perplexity|deepseek|grok|assistant|ai|model)\s+(said|responded|replied|wrote|answered)\b/i;
  const LABEL_SEL = 'h1,h2,h3,h4,h5,h6,[role="heading"],[data-conversation-role],.sr-only,.visually-hidden,.cdk-visually-hidden';
  const SCOPE_SEL = 'article,[role="article"],[data-transcript-key],[data-chatgpt-search-unit-key],[data-user-message-bubble],[data-chatgpt-assistant-response],[data-final-response],[data-test-render-count],user-query,model-response,[data-testid^="conversation-turn"],[data-message-author-role]';

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function alive() {
    try { return !!(globalThis.chrome && chrome.runtime && chrome.runtime.id); } catch { return false; }
  }

  function normRole(v) {
    v = String(v || '').toLowerCase();
    if (/user|human|\byou\b/.test(v)) return 'user';
    if (/assistant|model|bot|\bai\b|chatgpt|claude|gemini/.test(v)) return 'assistant';
    return null;
  }

  function parseConversationId(siteId, pathname = location.pathname) {
    const p = String(pathname || '');
    if (siteId === 'chatgpt') return (p.match(/\/c\/([a-zA-Z0-9_-]+)/) || [])[1] || null;
    if (siteId === 'claude') return (p.match(/\/chat\/([a-zA-Z0-9_-]+)/) || [])[1] || null;
    if (siteId === 'gemini') return (p.match(/(?:\/u\/\d+)?\/(?:app|gem\/[^/]+)\/([a-zA-Z0-9_-]+)/) || [])[1] || null;
    return null;
  }

  const isLabelText = s => s.length < 80 && (USER_RE.test(s) || AI_RE.test(s));
  const btnText = b => `${b.getAttribute('aria-label') || ''} ${b.getAttribute('data-testid') || ''} ${b.textContent || ''}`.trim();

  function byDocOrder(a, b) {
    if (a === b) return 0;
    return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  }

  function topLevel(els) {
    const set = new Set(els);
    return els.filter(el => { for (let p = el.parentElement; p; p = p.parentElement) if (set.has(p)) return false; return true; });
  }

  function containersFor(anchors) {
    if (anchors.length < 2) return anchors.map(a => a.closest(SCOPE_SEL) || a.parentElement || a);
    const counts = new Map();
    for (const a of anchors) for (let p = a; p; p = p.parentElement) counts.set(p, (counts.get(p) || 0) + 1);
    const stop = document.body;
    return anchors.map(a => {
      let el = a;
      while (el.parentElement && el.parentElement !== stop && counts.get(el.parentElement) === 1) el = el.parentElement;
      return el;
    });
  }

  function inferRole(el) {
    if (el.matches('[data-user-message-bubble],.font-user-message,[data-testid="user-message"]')) return 'user';
    if (el.matches('[data-chatgpt-assistant-response],[data-final-response],[data-testid="assistant-message"],.font-claude-response,.font-claude-message,.standard-markdown,.progressive-markdown')) return 'assistant';
    const own = el.getAttribute('data-message-author-role') || el.getAttribute('data-conversation-role');
    if (own) return normRole(own);
    const unitKey = el.getAttribute('data-chatgpt-search-unit-key') || '';
    if (/user/i.test(unitKey)) return 'user';
    if (/assistant|model/i.test(unitKey)) return 'assistant';
    const tagged = el.querySelector('[data-message-author-role],[data-conversation-role]');
    if (tagged) return normRole(tagged.getAttribute('data-message-author-role') || tagged.getAttribute('data-conversation-role'));
    const key = el.getAttribute('data-transcript-key') || '';
    if (/^user/.test(key)) return 'user';
    if (/assistant/.test(key)) return 'assistant';
    const tag = el.tagName.toLowerCase();
    if (tag === 'user-query' || el.querySelector('[data-testid="user-message"],[data-user-message-bubble]')) return 'user';
    if (tag === 'model-response' || el.querySelector('.font-claude-response,.font-claude-message,[data-chatgpt-assistant-response],[data-final-response]')) return 'assistant';
    for (const h of el.querySelectorAll(LABEL_SEL)) {
      const s = h.textContent.trim();
      if (USER_RE.test(s)) return 'user';
      if (AI_RE.test(s)) return 'assistant';
    }
    const aria = el.getAttribute('aria-label') || '';
    if (USER_RE.test(aria)) return 'user';
    if (AI_RE.test(aria)) return 'assistant';
    const buttons = [...el.querySelectorAll('button')].map(btnText).join(' | ');
    if (/good response|bad response|thumbs|regenerate|retry|read aloud/i.test(buttons)) return 'assistant';
    if (/(^|\| )edit( message| prompt)?\b/i.test(buttons)) return 'user';
    return null;
  }

  function hash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  P.core = Object.freeze({
    USER_RE, AI_RE, LABEL_SEL, SCOPE_SEL,
    sleep, alive, normRole, parseConversationId, isLabelText, btnText, byDocOrder, topLevel, containersFor, inferRole, hash
  });
})();
