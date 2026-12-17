// Insert a stashed export into the current chat's input box, preserving existing draft text and never submitting.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const MAX_FETCH_BYTES = 50 * 1024 * 1024;
  const EXCLUDED_PARENT_SEL = 'nav,aside,header,footer,[aria-hidden="true"],[inert],.cm-editor,.cm-content,[data-testid*="artifact"]';

  function findTargetBoxes(sel) {
    const selectors = String(sel || '').split(',').map(s => s.trim()).filter(Boolean);
    for (const s of selectors) {
      let matches = [];
      try { matches = [...document.querySelectorAll(s)]; } catch { continue; }
      const eligible = matches.filter(b => b.isConnected && !b.closest(EXCLUDED_PARENT_SEL) && !(P.detect?.isHiddenCopy ? P.detect.isHiddenCopy(b) : false));
      if (!eligible.length) continue;
      const visible = eligible.filter(b => b.offsetParent !== null);
      return visible.length ? visible : eligible;
    }
    return [];
  }

  function insert(text) {
    const sel = P.sites.current().composer;
    const candidates = findTargetBoxes(sel);
    if (!candidates.length) return { ok: false, error: 'Chat input box not found on this page.' };
    if (candidates.length > 1) return { ok: false, error: 'Multiple editable boxes matched; click directly in the chat composer or paste from clipboard.' };
    const box = candidates[0];
    box.focus();
    if (box.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      const existingTa = (box.value || '').replace(/[\u200B-\u200D\uFEFF]/g, '');
      const prefix = existingTa.trim() ? box.value + '\n\n' : '';
      setter.call(box, prefix + text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return { ok: true };
    }
    const existing = (box.textContent || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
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
    const prevText = box.textContent || '';
    box.textContent = existing ? prevText + payload : payload;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true };
  }

  async function readCappedBlob(res) {
    const cl = Number(res.headers?.get?.('content-length') || 0);
    if (cl > MAX_FETCH_BYTES) throw new Error('File larger than 50 MB');
    if (res.body?.getReader) {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_FETCH_BYTES) {
          try { await reader.cancel(); } catch { /* ignore */ }
          throw new Error('File larger than 50 MB');
        }
        chunks.push(value);
      }
      return new Blob(chunks, { type: res.headers?.get?.('content-type') || 'application/octet-stream' });
    }
    const blob = await res.blob();
    if (blob.size > MAX_FETCH_BYTES) throw new Error('File larger than 50 MB');
    return blob;
  }

  async function fetchDataUrl(url) {
    if (!/^(https?:|blob:|data:)/i.test(String(url || ''))) throw new Error('Unsupported media URL scheme');
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await readCappedBlob(res);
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
