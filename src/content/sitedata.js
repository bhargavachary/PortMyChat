// "Exact" loading: read the whole chat from the site's own data instead of scrolling.
// Runs in the page, with the page's own session. Nothing is sent anywhere except back
// to the site the chat already lives on, and the token is never stored.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { hash } = P.core;

  const TIMEOUT_MS = 20000;
  const CITE = /[^]*/g;         // ChatGPT's inline citation markers
  const TEXT_TYPES = new Set(['text', 'multimodal_text']);

  async function getJson(url, headers = {}) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(url, { credentials: 'include', headers, signal: ctl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  const chatgptId = () => (location.pathname.match(/\/c\/([0-9a-f-]{16,})/i) || [])[1] || null;

  /** One node's visible text and attachments, or null when it isn't part of the readable chat. */
  function chatgptPart(msg) {
    const role = msg?.author?.role;
    if (role !== 'user' && role !== 'assistant') return null;
    const md = msg.metadata || {};
    if (md.is_visually_hidden_from_conversation || md.is_user_system_message) return null;
    if (msg.recipient && msg.recipient !== 'all') return null;   // tool calls
    const c = msg.content || {};
    if (!TEXT_TYPES.has(c.content_type)) return null;            // thoughts, code runs, browsing
    const media = [];
    const bits = [];
    for (const p of c.parts || []) {
      if (typeof p === 'string') { if (p.trim()) bits.push(p.replace(CITE, '')); continue; }
      if (p && typeof p === 'object' && /image/.test(p.content_type || '')) {
        const att = (md.attachments || []).find(a => p.asset_pointer && p.asset_pointer.endsWith(a.id));
        const name = att?.name || 'image';
        media.push({ type: 'image', name, url: null });
        bits.push(`[Image: ${name}]`);
      }
    }
    for (const a of md.attachments || []) {
      if (!media.some(m => m.name === a.name) && a.name) { media.push({ type: 'file', name: a.name, url: null }); bits.push(`[File: ${a.name}]`); }
    }
    const text = bits.join('\n').trim();
    if (!text) return null;
    const time = msg.create_time ? new Date(msg.create_time * 1000).toISOString() : null;
    return { role, text, media, time, timeText: '', timeApprox: false, key: `site|${msg.id}|${hash(text.slice(0, 400))}`, lastPartLen: text.length };
  }

  /** The branch on screen: from current_node back to the root. Edited-away branches are skipped, like on the page. */
  function chatgptMessages(conv) {
    const map = conv.mapping || {};
    const chain = [];
    const seen = new Set();
    for (let id = conv.current_node; id && map[id] && !seen.has(id); id = map[id].parent) { seen.add(id); chain.push(map[id]); }
    chain.reverse();
    const out = [];
    for (const node of chain) {
      const m = chatgptPart(node.message);
      if (m) out.push({ ...m, parts: [m.key] });
    }
    return P.extract.mergeRuns(out);
  }

  async function chatgpt() {
    const id = chatgptId();
    if (!id) return { ok: false, error: 'Open a saved chat first (its address has /c/…).' };
    const session = await getJson('/api/auth/session');
    if (!session?.accessToken) return { ok: false, error: 'Not signed in to ChatGPT.' };
    const conv = await getJson(`/backend-api/conversation/${id}`, { Authorization: `Bearer ${session.accessToken}` });
    const messages = chatgptMessages(conv);
    if (!messages.length) return { ok: false, error: 'The chat data was empty.' };
    return { ok: true, messages, title: conv.title || '' };
  }

  const READERS = { chatgpt };

  /** Comparable text: letters and digits only, so page markdown and raw markdown match. */
  const sig = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

  P.sitedata = Object.freeze({
    supported: () => Boolean(READERS[P.sites.current().id]),
    async read() {
      const reader = READERS[P.sites.current().id];
      if (!reader) return { ok: false, error: 'Not supported on this site.' };
      try { return await reader(); } catch (e) { return { ok: false, error: e.name === 'AbortError' ? 'The site took too long to answer.' : String(e.message || e) }; }
    },
    /** Is a site-data capture still the chat on the page? The page's last message must be the capture's last one. */
    stillMatches(cache, pageMessages) {
      const tail = pageMessages[pageMessages.length - 1];
      const last = cache.messages[cache.messages.length - 1];
      if (!tail || !last) return true;
      const a = sig(tail.text), b = sig(last.text);
      if (tail.role !== last.role) return false;
      if (!b.includes(a.slice(0, 40))) return false;
      return a.length <= b.length + 20;             // the page's reply hasn't grown past the capture
    },
    _test: { chatgptMessages, sig }
  });
})();
