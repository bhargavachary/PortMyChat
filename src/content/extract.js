// Turn detected message elements into plain message records.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { SCOPE_SEL, hash } = P.core;
  const { toMarkdown } = P.markdown;
  const { findTime, findMedia, dividers } = P.meta;

  const LEAD_LABEL = /^(you said|(chatgpt|claude|gemini|copilot|assistant) (said|responded))\s*:?\s*/i;
  const scopeOf = el => el.closest(SCOPE_SEL) || el;

  /**
   * @typedef {{role:'user'|'assistant', text:string, media:object[], time:string|null, timeText:string, timeApprox:boolean, key:string}} Message
   * @param {{el:Element, role:string}[]} items
   * @param {{thinking?:boolean, mediaInText?:boolean, merge?:boolean}} opts
   * @param {Element[]} [els]  if given, receives the first element of each returned message (same order)
   * @returns {Message[]}
   */
  function extract(items, opts = {}, els) {
    const divs = dividers();
    const out = [];
    for (const { el, role } of items) {
      const scope = scopeOf(el);
      let text = '';
      try { text = toMarkdown(el, opts); } catch { /* fall back below */ }
      if (!text) text = (el.innerText || el.textContent || '').trim();
      text = text.replace(LEAD_LABEL, '').trim();
      const media = findMedia(scope);
      if (!text && !media.length) continue;

      let stamp = findTime(scope), approx = false;
      if (!stamp && divs.length) {
        let last = null;
        for (const d of divs) if (d.el.compareDocumentPosition(scope) & Node.DOCUMENT_POSITION_FOLLOWING) last = d;
        if (last) { stamp = { iso: last.iso, raw: last.raw }; approx = true; }
      }
      const turnHost = el.closest('[data-transcript-key],[data-testid^="conversation-turn-"],[data-chatgpt-search-unit-key]');
      const turnId = turnHost ? (turnHost.getAttribute('data-transcript-key') || turnHost.getAttribute('data-testid') || turnHost.getAttribute('data-chatgpt-search-unit-key') || '') : (scope.getAttribute('data-message-id') || '');
      const idKey = scope.getAttribute('data-chatgpt-search-unit-key') || scope.getAttribute('data-transcript-key') || scope.getAttribute('data-message-id') || scope.getAttribute('aria-label') || '';
      const msg = {
        turnId,
        role, text, media,
        time: stamp ? stamp.iso : null, timeText: stamp ? stamp.raw : '', timeApprox: approx,
        key: `${idKey}|${role}|${hash(text.slice(0, 400))}`,
        parts: [], lastPartLen: text.length
      };
      msg.parts.push(msg.key);
      const prev = out[out.length - 1];
      const sameTurn = prev && (!prev.turnId || !msg.turnId || prev.turnId === msg.turnId);
      if (opts.merge && prev && prev.role === role && sameTurn) mergeInto(prev, msg);
      else { out.push(msg); els?.push(el); }
    }
    return out;
  }

  /** Join consecutive same-speaker parts (e.g. a reply split by tool calls). */
  function mergeInto(prev, msg) {
    prev.text = prev.text ? `${prev.text}\n\n${msg.text}` : msg.text;
    prev.media = prev.media.concat(msg.media);
    prev.parts = prev.parts.concat(msg.parts);
    prev.lastPartLen = msg.lastPartLen;
    if (!prev.time && msg.time) Object.assign(prev, { time: msg.time, timeText: msg.timeText, timeApprox: msg.timeApprox });
  }
  function mergeRuns(list) {
    const out = [];
    for (const m of list) {
      const prev = out[out.length - 1];
      const sameTurn = prev && (!prev.turnId || !m.turnId || prev.turnId === m.turnId);
      if (prev && prev.role === m.role && sameTurn) mergeInto(prev, m);
      else out.push({ ...m, media: [...m.media], parts: [...m.parts] });
    }
    return out;
  }

  function title(messages) {
    let t = (document.title || '').replace(/\s*[-|–]\s*(Claude|ChatGPT|Gemini|Google Gemini)\s*$/i, '').trim();
    if (!t || /^(Claude|ChatGPT|Gemini|Google Gemini|New chat)$/i.test(t)) {
      const first = messages.find(m => m.role === 'user');
      t = first ? first.text.replace(/\s+/g, ' ').slice(0, 60) : `${P.sites.current().name} chat`;
    }
    return t;
  }

  P.extract = Object.freeze({ extract, mergeRuns, title, scopeOf });
})();
