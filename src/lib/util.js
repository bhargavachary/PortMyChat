export const $ = s => document.querySelector(s);
export const $$ = s => [...document.querySelectorAll(s)];

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const tokens = s => Math.ceil(s.length / 4);
export const fmtK = n => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n));
export const today = () => new Date().toISOString().slice(0, 10);

/** Letters of any language, digits, space and . _ - only (safe on every OS and in the downloads API). */
export const safeName = s => String(s || '').replace(/[^\p{L}\p{N} ._-]+/gu, '_').replace(/\s+/g, ' ').replace(/^[ ._]+|[ ._]+$/g, '').slice(0, 60) || 'file';
export const slug = s => safeName(s).replace(/ /g, '_').slice(0, 48);

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Debounce that still fires at least every `maxWait` ms during a continuous burst (e.g. a streaming reply). */
export function debounceMax(fn, wait, maxWait) {
  let t, first = 0;
  return (...a) => {
    const now = Date.now();
    if (!first) first = now;
    clearTimeout(t);
    const run = () => { first = 0; fn(...a); };
    if (now - first >= maxWait) run(); else t = setTimeout(run, wait);
  };
}

export function withTimeout(promise, ms, what = 'Request') {
  let t;
  return Promise.race([
    promise.finally(() => clearTimeout(t)),
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${what} timed out`)), ms); })
  ]);
}
