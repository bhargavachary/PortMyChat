// Insert text into the chat box, and fetch page media (blob:/data:/cookie-protected) for downloading.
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
      setter.call(box, (box.value ? box.value + '\n\n' : '') + text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return { ok: true };
    }
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      box.dispatchEvent(ev);
      if (ev.defaultPrevented) return { ok: true };
    } catch { /* try execCommand */ }
    return document.execCommand('insertText', false, text)
      ? { ok: true }
      : { ok: false, error: 'This site blocked insertion. Use Copy, then paste.' };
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
