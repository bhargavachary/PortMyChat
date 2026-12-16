// Five independent ways to find messages. Auto picks the most complete result.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { LABEL_SEL, USER_RE, isLabelText, btnText, byDocOrder, topLevel, containersFor, inferRole } = P.core;

  const STRATEGIES = [
    {
      id: 'native', label: 'Site markup', hint: "The site's own message tags",
      run: () => P.sites.current().native()
    },
    {
      id: 'labels', label: 'Speaker labels', hint: '"You said:" / "… said:" headings',
      run() {
        const anchors = [...document.querySelectorAll(LABEL_SEL)].filter(h => isLabelText(h.textContent.trim()));
        const boxes = containersFor(anchors);
        return anchors.map((a, i) => ({ el: boxes[i], role: USER_RE.test(a.textContent.trim()) ? 'user' : 'assistant' }));
      }
    },
    {
      id: 'landmarks', label: 'Message landmarks', hint: 'One accessibility article per message',
      run: () => [...document.querySelectorAll('article,[role="article"],[aria-roledescription*="message" i]')]
        .filter(el => !el.closest('nav,aside,header,footer'))
        .map(el => ({ el, role: inferRole(el) }))
    },
    {
      id: 'actions', label: 'Action buttons', hint: 'Edit (you) and feedback (AI) buttons',
      run() {
        const buttons = [...document.querySelectorAll('button')].filter(b => !b.closest('pre,nav,aside,form'));
        const user = buttons.filter(b => /^edit( message| prompt)?$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
        const ai = buttons.filter(b => /good response|thumbs up|^like$/i.test(btnText(b)));
        const anchors = [...user, ...ai];
        const isUser = new Set(user);
        const boxes = containersFor(anchors);
        return anchors.map((a, i) => ({ el: boxes[i], role: isUser.has(a) ? 'user' : 'assistant' }));
      }
    },
    {
      id: 'learned', label: 'Taught by you', hint: 'The pattern you picked with "Teach it"',
      run() {
        const L = P.learned; const out = [];
        if (!L) return out;
        for (const role of ['user', 'assistant']) {
          if (!L[role]) continue;
          try { document.querySelectorAll(L[role]).forEach(el => out.push({ el, role })); } catch { /* invalid stored selector */ }
        }
        return out;
      }
    }
  ];

  /** Clean a raw result: connected, non-empty, unique, outermost, in page order, every item with a role. */
  /**
   * Sites can keep invisible duplicates of the thread (ChatGPT renders a
   * measurement copy inside a visibility:hidden wrapper). Counting those
   * doubles messages and points the loader at a box that never scrolls.
   * visibility is inherited, so one computed-style read covers ancestors.
   */
  function isHiddenCopy(el) {
    if (el.closest('[hidden],[aria-hidden="true"],[inert]')) return true;
    try { return getComputedStyle(el).visibility === 'hidden'; } catch { return false; }
  }

  function normalize(raw) {
    const seen = new Map();
    for (const i of raw) {
      if (!i || !i.el || !i.el.isConnected || seen.has(i.el)) continue;
      if (!(i.el.textContent || '').trim() && !i.el.querySelector('img')) continue;
      if (isHiddenCopy(i.el)) continue;
      seen.set(i.el, i);
    }
    const keep = new Set(topLevel([...seen.keys()]));
    const list = [...seen.values()].filter(i => keep.has(i.el)).sort((a, b) => byDocOrder(a.el, b.el));
    let prev = null;
    for (const i of list) {
      i.role = i.role || inferRole(i.el) || (prev === 'user' ? 'assistant' : 'user');
      prev = i.role;
    }
    return list;
  }

  function evaluate() {
    return STRATEGIES.map(s => {
      let items = [];
      try { items = normalize(s.run()); } catch { items = []; }
      const users = items.reduce((n, i) => n + (i.role === 'user'), 0);
      return { id: s.id, label: s.label, hint: s.hint, items, count: items.length, users, ais: items.length - users };
    });
  }

  /** Prefer the site's own markup when it is as complete as the best generic method; otherwise the best-scoring one. */
  function choose(results, requested) {
    if (requested && requested !== 'auto') {
      const r = results.find(x => x.id === requested);
      if (r && r.count) return r;
    }
    const both = r => (r.users && r.ais ? 1 : 0.3);
    const max = Math.max(0, ...results.map(r => r.count * both(r)));
    const native = results.find(r => r.id === 'native');
    if (native && native.count && native.users && native.ais && native.count >= 0.9 * max) return native;
    const bonus = { learned: 0.7, native: 0.5 };
    return [...results].sort((a, b) => (b.count * both(b) + (bonus[b.id] || 0)) - (a.count * both(a) + (bonus[a.id] || 0)))[0];
  }

  /** Run one method only: used by "Load full chat" on every scroll step. */
  function runOne(id) {
    const s = STRATEGIES.find(x => x.id === id);
    try { return s ? normalize(s.run()) : []; } catch { return []; }
  }

  const summary = results => results.map(({ id, label, hint, count, users, ais }) => ({ id, label, hint, count, users, ais }));

  P.detect = Object.freeze({ evaluate, choose, runOne, summary, normalize, STRATEGY_IDS: STRATEGIES.map(s => s.id) });
})();
