// Pure selection logic: which messages are exported. No DOM, no chrome APIs (unit-tested).

/** @returns {{scope:string,lastN:number,lastUnit:'turns'|'messages',from:number|null,to:number|null,keywords:string,kwMode:'any'|'all',pair:boolean,dateFrom:string|null,dateTo:string|null,picked:Set<number>,sender:'all'|'user'|'assistant',content:'text'|'textmedia'|'media'|'code'|'links'}} */
export const defaultFilter = () => ({
  scope: 'all', lastN: 20, lastUnit: 'turns', from: null, to: null,
  keywords: '', kwMode: 'any', pair: true,
  dateFrom: null, dateTo: null, picked: new Set(),
  sender: 'all', content: 'text'
});

export function parseTerms(input) {
  const raw = String(input || '').split(',').map(t => t.trim().replace(/^["“”']|["“”']$/g, '').toLowerCase()).filter(Boolean);
  return {
    inc: raw.filter(t => !t.startsWith('-')),
    exc: raw.filter(t => t.startsWith('-')).map(t => t.slice(1)).filter(Boolean)
  };
}

export const codeBlocks = m => m.text.match(/```[\s\S]*?```/g) || [];

/** @returns {[string, string][]} [url, label] pairs, markdown links first, de-duplicated. */
export function linksOf(m) {
  const out = new Map();
  for (const x of m.text.matchAll(/\[([^\]]*)\]\((https?:[^)\s]+)\)/g)) out.set(x[2], x[1]);
  for (const x of m.text.matchAll(/(?<![(\[])\bhttps?:\/\/[^\s)<>\]]+/g)) if (!out.has(x[0])) out.set(x[0], '');
  return [...out];
}

export function contentOk(m, content) {
  switch (content) {
    case 'media': return m.media.length > 0;
    case 'code': return codeBlocks(m).length > 0;
    case 'links': return linksOf(m).length > 0;
    default: return true;
  }
}

const haystack = m => (m.text + ' ' + m.media.map(x => x.name).join(' ')).toLowerCase();

/**
 * The last N exchanges (a prompt plus everything until the next prompt) or the last N messages.
 * A chat that opens with an AI message keeps it inside the first exchange.
 */
export function recent(messages, n, unit = 'turns') {
  const all = messages.map((_, i) => i);
  if (unit === 'messages') return all.slice(-n);
  const starts = all.filter(i => messages[i].role === 'user');
  if (!starts.length) return all.slice(-n);
  return starts.length > n ? all.slice(starts[starts.length - n]) : all;
}

/** Indexes chosen by the "Messages" control (before sender/content filters). */
export function scopeIndexes(messages, f) {
  const n = messages.length;
  const all = messages.map((_, i) => i);
  switch (f.scope) {
    case 'last': return recent(messages, Math.max(1, f.lastN || 20), f.lastUnit);
    case 'range': {
      let a = Math.max(1, f.from || 1), b = Math.min(n, f.to || n);
      if (a > b) [a, b] = [b, a];
      return all.slice(a - 1, b);
    }
    case 'keywords': {
      const { inc, exc } = parseTerms(f.keywords);
      if (!inc.length && !exc.length) return all;
      const excluded = i => exc.some(t => haystack(messages[i]).includes(t));
      const hit = new Set();
      messages.forEach((m, i) => {
        if (excluded(i)) return;
        const s = haystack(m);
        const ok = !inc.length || (f.kwMode === 'all' ? inc.every(t => s.includes(t)) : inc.some(t => s.includes(t)));
        if (!ok) return;
        hit.add(i);
        if (f.pair) {
          if (m.role === 'user' && messages[i + 1]?.role === 'assistant' && !excluded(i + 1)) hit.add(i + 1);
          if (m.role === 'assistant' && messages[i - 1]?.role === 'user' && !excluded(i - 1)) hit.add(i - 1);
        }
      });
      return [...hit].sort((a, b) => a - b);
    }
    case 'dates': {
      const from = f.dateFrom ? new Date(f.dateFrom) : null, to = f.dateTo ? new Date(f.dateTo) : null;
      return all.filter(i => {
        const t = messages[i].time ? new Date(messages[i].time) : null;
        if (!t) return !from && !to;
        return (!from || t >= from) && (!to || t <= to);
      });
    }
    case 'picked': return all.filter(i => f.picked.has(i));
    default: return all;
  }
}

/** Final export set: scope ∩ sender ∩ content. */
export function selectIndexes(messages, f) {
  return scopeIndexes(messages, f).filter(i => {
    const m = messages[i];
    return (f.sender === 'all' || m.role === f.sender) && contentOk(m, f.content);
  });
}

/** Human summary of the selection, embedded in exports. */
export function describe(f, final, total) {
  const parts = [final.length === total ? `all ${total} messages` : `${final.length} of ${total} messages`];
  if (f.scope === 'keywords' && f.keywords.trim()) parts.push(`keywords: ${f.keywords.trim()}`);
  if (f.scope === 'range' && final.length) parts.push(`#${final[0] + 1}–#${final[final.length - 1] + 1}`);
  if (f.scope === 'last') parts.push(`last ${f.lastN} ${f.lastUnit === 'messages' ? 'messages' : 'exchanges'}`);
  if (f.scope === 'dates') parts.push(`dates ${f.dateFrom || '…'} → ${f.dateTo || '…'}`);
  if (f.scope === 'picked') parts.push('hand-picked');
  if (f.sender !== 'all') parts.push(f.sender === 'user' ? 'my messages only' : 'AI replies only');
  const c = { textmedia: 'with media', media: 'media only', code: 'code only', links: 'links only' }[f.content];
  if (c) parts.push(c);
  return parts.join(', ');
}
