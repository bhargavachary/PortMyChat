// Insert a stashed export into the current chat's input box, preserving existing draft text and never submitting.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const MAX_FETCH_BYTES = 50 * 1024 * 1024;

  function insert(text) {
    const sel = P.sites.current().composer;
    const box = [...document.querySelectorAll(sel)].find(b => b.offsetParent !== null) || document.querySelector(sel);
    if (!box) return { ok: false, error: 'Chat input box not found on this page.' };
    box.focus();
    if (box.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      const prefix = box.value ? box.value + '\n\n' : '';
      setter.call(box, prefix + text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return { ok: true };
    }
    const existing = (box.textContent || '').trim();
    const payload = existing ? `\n\n${text}` : text;
    try {
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(box);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    } catch { /* ignore selection error */ }
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', payload);
      const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      box.dispatchEvent(ev);
      if (ev.defaultPrevented) return { ok: true };
    } catch { /* try execCommand */ }
    if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, payload)) {
      return { ok: true };
    }
    if (existing) {
      box.textContent = (box.textContent || '') + payload;
    } else {
      box.textContent = payload;
    }
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true };
  }

  async function fetchDataUrl(url) {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (blob.size > MAX_FETCH_BYTES) throw new Error('File larger than 50 MB');
    const dataUrl = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
    return { ok: true, dataUrl, mime: blob.type, size: blob.size };
  }

  P.composer = Object.freeze({ insert, fetchDataUrl });
})();
