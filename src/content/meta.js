// Timestamps and media for a message.
(() => {
  'use strict';
  const P = globalThis.__PMC__;

  const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
  const DATE_RE = new RegExp(
    '(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2})' +
    '|(\\d{1,2}/\\d{1,2}/\\d{2,4},?\\s+\\d{1,2}:\\d{2})' +
    `|((${MONTHS})[a-z]*\\.?\\s+\\d{1,2}\\b.*\\d{1,2}:\\d{2})` +
    `|(\\d{1,2}\\s+(${MONTHS})[a-z]*\\.?(\\s+\\d{4})?.*\\d{1,2}:\\d{2})` +
    '|((today|yesterday)\\b.*\\d{1,2}:\\d{2})', 'i');

  function parseClock(s) {
    const m = String(s || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
    if (!m) return null;
    let h = +m[1];
    const ap = (m[4] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return [h, +m[2], +(m[3] || 0)];
  }

  /** Parse the date formats chat sites display. Returns an ISO string or null. */
  function parseStamp(raw, now = new Date()) {
    const s = String(raw).trim().replace(/[  ]/g, ' ').replace(/\s+at\s+/i, ' ').replace(/(\d)(am|pm)\b/i, '$1 $2');
    if (!DATE_RE.test(s)) return null;
    const rel = s.match(/^(today|yesterday)\b,?\s*(.*)$/i);
    if (rel) {
      const t = parseClock(rel[2]);
      if (!t) return null;
      const d = new Date(now);
      if (/yesterday/i.test(rel[1])) d.setDate(d.getDate() - 1);
      d.setHours(t[0], t[1], t[2], 0);
      return d.toISOString();
    }
    let d = new Date(s);
    if (isNaN(d) || d.getFullYear() < 2015) {
      const noWeekday = s.replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s*/i, '');
      const t = parseClock(noWeekday);
      const datePart = noWeekday.replace(/,?\s*\d{1,2}:\d{2}.*$/, '').trim();
      d = new Date(`${datePart} ${now.getFullYear()}`);
      if (!isNaN(d) && t) d.setHours(t[0], t[1], t[2], 0);
      if (!isNaN(d) && d > now) d.setFullYear(d.getFullYear() - 1);
    }
    return isNaN(d) ? null : d.toISOString();
  }

  const TIME_CANDIDATES = '[title],[aria-label],[data-tooltip],[data-time],[role="toolbar"] *,[data-markdown-copy="exclude"] *';

  /** A message's own timestamp: <time datetime>, then tooltips/labels, then leaf text in its action bar. */
  function findTime(scope) {
    const t = scope.querySelector('time[datetime]');
    if (t) {
      const d = new Date(t.getAttribute('datetime'));
      if (!isNaN(d)) return { iso: d.toISOString(), raw: (t.textContent || '').trim() || t.getAttribute('datetime') };
    }
    for (const e of scope.querySelectorAll(TIME_CANDIDATES)) {
      if (e.closest('pre,code')) continue;
      for (const v of [e.getAttribute('title'), e.getAttribute('aria-label'), e.getAttribute('data-tooltip'), e.getAttribute('data-time'), e.children.length ? null : e.textContent]) {
        if (v && v.length < 70 && DATE_RE.test(v)) {
          const iso = parseStamp(v);
          if (iso) return { iso, raw: v.trim() };
        }
      }
    }
    return null;
  }

  /** Date dividers in the thread (e.g. ChatGPT's "Fri, Dec 4 at 8:37 PM"), in page order. */
  function dividers() {
    const out = [];
    for (const el of document.querySelectorAll('[role="separator"][aria-label],[data-date-separator],.date-separator')) {
      const raw = (el.getAttribute('aria-label') || el.textContent || '').trim();
      if (raw && raw.length < 70 && DATE_RE.test(raw)) {
        const iso = parseStamp(raw);
        if (iso) out.push({ el, raw, iso });
      }
    }
    return out;
  }

  const FILE_RE = /\.(pdf|docx?|xlsx?|csv|pptx?|zip|rar|7z|png|jpe?g|webp|gif|svg|heic|mp4|mov|webm|mp3|wav|m4a|txt|md|json|py|js|ts|html?)$/i;
  const SKIP_IMG = /favicon|s2\/favicons|avatar|profile_pic|gravatar/i;
  const fileName = u => { try { return decodeURIComponent(new URL(u).pathname.split('/').pop() || ''); } catch { return ''; } };

  /** Images, video/audio, file links and attachment chips inside a message. */
  function findMedia(scope) {
    const out = [], seen = new Set();
    const add = m => { const k = m.url || 'name:' + m.name; if (!seen.has(k)) { seen.add(k); out.push(m); } };

    for (const img of scope.querySelectorAll('img')) {
      const src = img.currentSrc || img.src;
      const alt = (img.alt || '').toLowerCase();
      const cls = (img.className || '').toLowerCase();
      if (!src || SKIP_IMG.test(src) || /^data:image\/svg\+xml/i.test(src)) continue;
      if (/avatar|profile|favicon|icon/.test(alt) || /avatar|icon/.test(cls) || alt === 'user' || alt === 'chatgpt' || alt === 'claude' || alt === 'gemini') continue;
      const attrW = parseInt(img.getAttribute('width') || '0', 10);
      const attrH = parseInt(img.getAttribute('height') || '0', 10);
      const w = img.naturalWidth || img.width || attrW || 0, h = img.naturalHeight || img.height || attrH || 0;
      if (w && h && w <= 48 && h <= 48) continue;
      add({ type: 'image', name: (img.alt || '').trim() || fileName(src) || 'image', url: src });
    }
    for (const v of scope.querySelectorAll('video,audio')) {
      const src = v.currentSrc || v.src || v.querySelector('source')?.src;
      if (src) add({ type: v.tagName.toLowerCase(), name: fileName(src) || v.tagName.toLowerCase(), url: src });
    }
    for (const a of scope.querySelectorAll('a[href]')) {
      const h = a.href;
      if (!/^(https?|blob):/.test(h)) continue;
      const path = h.split(/[?#]/)[0];
      if (a.hasAttribute('download') || FILE_RE.test(path) || /\/files?\/|attachment|download/i.test(path)) {
        add({ type: 'file', name: a.getAttribute('download') || a.textContent.trim().slice(0, 80) || fileName(h) || 'file', url: h });
      }
    }
    for (const c of scope.querySelectorAll('[data-testid*="file" i],[data-testid*="attachment" i],[aria-label*="attachment" i]')) {
      if (c.querySelector('[data-testid*="file" i],[data-testid*="attachment" i]')) continue;
      const n = (c.getAttribute('aria-label') || c.textContent || '').trim().split('\n')[0].slice(0, 80);
      if (n && !out.some(o => o.name === n)) add({ type: 'attachment', name: n, url: null });
    }
    return out;
  }

  P.meta = Object.freeze({ parseStamp, findTime, dividers, findMedia, DATE_RE });
})();
