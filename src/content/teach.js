// "Teach it": the user clicks one example message; we learn a reusable selector for that site.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { topLevel } = P.core;
  const { LEARNED_KEY_PREFIX } = globalThis.PMC_PROTOCOL;
  const key = () => LEARNED_KEY_PREFIX + location.hostname;

  const UTILITY_CLASS = /^(flex|grid|block|inline|hidden|relative|absolute|group|peer|w-|h-|p[xytrbl]?-|m[xytrbl]?-|text-|bg-|gap-|min-|max-)/;

  /** A selector describing an element by stable traits (tag, data- and role attributes, semantic classes). */
  function signature(el) {
    const tag = el.tagName.toLowerCase();
    const attrs = [];
    for (const a of el.attributes) {
      if (!/^data-|^role$/.test(a.name) || /style|state|selected|index|key$|id$|ids$/.test(a.name)) continue;
      attrs.push(a.value && a.value.length < 30 && !/\d/.test(a.value) ? `[${a.name}="${CSS.escape(a.value)}"]` : `[${a.name}]`);
      if (attrs.length >= 2) break;
    }
    const classes = [...el.classList].filter(c => /^[a-z][a-z-]{2,28}[a-z]$/.test(c) && !UTILITY_CLASS.test(c)).slice(0, 2);
    const sel = tag + attrs.join('') + classes.map(c => '.' + CSS.escape(c)).join('');
    if (sel === tag && !tag.includes('-') && tag !== 'article') return null;
    return sel;
  }

  function learnFrom(target) {
    for (let a = target; a && a !== document.body; a = a.parentElement) {
      const sel = signature(a);
      if (!sel) continue;
      let list;
      try { list = [...document.querySelectorAll(sel)]; } catch { continue; }
      if (!list.includes(a) || list.length > 400) continue;
      if (topLevel(list).length !== list.length) continue;
      if ((a.textContent || '').trim().length < 2) continue;
      return { selector: sel, count: list.length };
    }
    return null;
  }

  async function loadLearned() {
    try { P.learned = (await chrome.storage.local.get(key()))[key()] || null; } catch { P.learned = null; }
  }

  function teach(role) {
    return new Promise(resolve => {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #0b57d0;background:rgba(11,87,208,.08);border-radius:8px';
      const tip = document.createElement('div');
      tip.textContent = role === 'user' ? 'PortMyChat: click one of YOUR messages · Esc to cancel' : 'PortMyChat: click one AI reply · Esc to cancel';
      tip.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#0b57d0;color:#fff;font:500 13px system-ui,sans-serif;padding:8px 16px;border-radius:20px;box-shadow:0 2px 8px rgba(0,0,0,.25)';
      document.body.append(box, tip);
      P.overlay?.setHidden(true);

      const move = e => {
        const r = e.target.getBoundingClientRect();
        Object.assign(box.style, { top: r.top + 'px', left: r.left + 'px', width: r.width + 'px', height: r.height + 'px' });
      };
      const finish = res => {
        removeEventListener('mousemove', move, true); removeEventListener('click', click, true); removeEventListener('keydown', esc, true);
        box.remove(); tip.remove(); P.overlay?.setHidden(false); resolve(res);
      };
      const click = async e => {
        e.preventDefault(); e.stopPropagation();
        const r = learnFrom(e.target);
        if (!r) return finish({ ok: false, error: 'No repeatable pattern there. Click nearer the edge of the message.' });
        const saved = { ...(P.learned || {}), [role]: r.selector };
        try { await chrome.storage.local.set({ [key()]: saved }); } catch { /* still use it this session */ }
        P.learned = saved;
        finish({ ok: true, ...r });
      };
      const esc = e => { if (e.key === 'Escape') finish({ ok: false, error: 'Cancelled.' }); };
      addEventListener('mousemove', move, true); addEventListener('click', click, true); addEventListener('keydown', esc, true);
    });
  }

  async function forget() {
    try { await chrome.storage.local.remove(key()); } catch { /* ignore */ }
    P.learned = null;
    return { ok: true };
  }

  P.teach = Object.freeze({ teach, forget, loadLearned, signature });
})();
