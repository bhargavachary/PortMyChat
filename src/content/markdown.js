// HTML → Markdown for a message element. Keeps code, tables, lists, links, math; drops UI chrome.
(() => {
  'use strict';
  const P = globalThis.__PMC__;
  const { isLabelText } = P.core;

  const SKIP_TAGS = new Set(['BUTTON', 'SVG', 'STYLE', 'SCRIPT', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'NAV', 'TEMPLATE', 'IFRAME', 'CANVAS', 'MODEL-THOUGHTS']);
  const SKIP_ROLES = new Set(['status', 'toolbar', 'tooltip', 'dialog', 'menu', 'separator']);
  const HIDDEN_CLASSES = ['sr-only', 'visually-hidden', 'cdk-visually-hidden'];
  const BLOCKY = new Set(['DIV', 'UL', 'OL', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'MAIN', 'BODY', 'FIGURE', 'DETAILS']);
  const CODE_MARK = '\u0000C';

  function isSkipped(el, opts) {
    const tag = el.tagName.toUpperCase();
    if (SKIP_TAGS.has(tag)) return true;
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return true;
    for (const c of HIDDEN_CLASSES) if (el.classList.contains(c)) return true;
    const role = el.getAttribute('role');
    if (role && SKIP_ROLES.has(role)) return true;
    if (el.getAttribute('data-markdown-copy') === 'exclude' || el.hasAttribute('data-conversation-role')) return true;
    if ((/^H[1-6]$/.test(tag) || role === 'heading') && isLabelText(el.textContent.trim())) return true;
    if (!opts.thinking) {
      if (role === 'group') return true;
      if (/^chatgpt-reasoning/.test(el.getAttribute('data-transcript-key') || '')) return true;
      if (tag === 'DETAILS' && /thought|thinking|reasoning/i.test(el.querySelector('summary')?.textContent || '')) return true;
    }
    return false;
  }

  /**
   * @param {Element} root
   * @param {{thinking?:boolean, mediaInText?:boolean}} opts
   */
  function toMarkdown(root, opts = {}) {
    const ctx = { codes: [], opts, preCache: new WeakMap() };
    let s = walk(root, ctx);
    s = s.replace(/[ \t]+\n/g, '\n').replace(/\n (?=\S)/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    // Restore code blocks (kept out of whitespace clean-up), indented to match list nesting.
    return s
      .replace(/^([ ]*)\u0000C(\d+)\u0000/gm, (_, ind, i) => ctx.codes[+i].split('\n').map(l => ind + l).join('\n'))
      .replace(/\u0000C(\d+)\u0000/g, (_, i) => ctx.codes[+i]);
  }

  // Only text that actually contains a newline can be affected by white-space: pre*, so style is read lazily.
  function keepsNewlines(el, ctx) {
    if (!el) return false;
    let v = ctx.preCache.get(el);
    if (v === undefined) {
      const ws = getComputedStyle(el).whiteSpace || '';
      v = ws.startsWith('pre') || ws === 'break-spaces';
      ctx.preCache.set(el, v);
    }
    return v;
  }

  function walk(node, ctx) {
    if (node.nodeType === 3) {
      const v = node.nodeValue;
      if (v.includes('\n') && v.trim() && keepsNewlines(node.parentElement, ctx)) return v;
      if (!v.trim()) return node.parentElement && BLOCKY.has(node.parentElement.tagName.toUpperCase()) ? '' : ' ';
      return v.replace(/\s+/g, ' ');
    }
    if (node.nodeType !== 1) return '';
    const el = node;
    const tag = el.tagName.toUpperCase();

    if (el.classList.contains('katex')) {
      const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
      if (tex) return el.closest('.katex-display') ? `\n\n$$${tex}$$\n\n` : `$${tex}$`;
    }
    if (el.dataset && el.dataset.math) return el.classList.contains('math-block') ? `\n\n$$${el.dataset.math}$$\n\n` : `$${el.dataset.math}$`;
    if (isSkipped(el, ctx.opts)) return '';

    const kids = () => { let out = ''; for (const n of el.childNodes) out += walk(n, ctx); return out; };
    const wrap = (mark, t = kids().trim()) => (t ? mark + t + mark : '');

    switch (tag) {
      case 'PRE': {
        const code = el.querySelector('code') || el;
        const lang = ((code.className || '').match(/language-([\w+#.-]+)/) || [])[1] || '';
        ctx.codes.push('```' + lang + '\n' + code.textContent.replace(/\n$/, '') + '\n```');
        return `\n\n${CODE_MARK}${ctx.codes.length - 1}\u0000\n\n`;
      }
      case 'CODE': return '`' + el.textContent + '`';
      case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6':
        return `\n\n${'#'.repeat(+tag[1])} ${kids().trim()}\n\n`;
      case 'P': return `\n\n${kids().trim()}\n\n`;
      case 'BR': return '\n';
      case 'HR': return '\n\n---\n\n';
      case 'STRONG': case 'B': return wrap('**');
      case 'EM': case 'I': return wrap('*');
      case 'DEL': case 'S': return wrap('~~');
      case 'A': {
        const t = kids().trim(), href = el.href || '';
        if (!/^https?:/.test(href)) return t;
        return !t || t === href ? href : `[${t}](${href})`;
      }
      case 'IMG': {
        if (ctx.opts.mediaInText === false) return '';
        const src = el.currentSrc || el.src || '';
        const w = el.naturalWidth || el.width || 99;
        if ((w && w < 48) || /favicon/i.test(src)) return '';
        const alt = (el.getAttribute('alt') || '').trim() || 'image';
        return /^https?:/.test(src) ? `![${alt}](${src})` : `[Image: ${alt}]`;
      }
      case 'UL': case 'OL': {
        let n = parseInt(el.getAttribute('start') || '1', 10);
        const items = [];
        for (const li of el.children) {
          if (li.tagName.toUpperCase() !== 'LI') continue;
          const marker = tag === 'OL' ? `${n++}.` : '-';
          let body = '';
          for (const x of li.childNodes) body += walk(x, ctx);
          body = body.replace(/\n{2,}/g, '\n').trim();
          items.push(`${marker} ${body.split('\n').join('\n   ')}`);
        }
        return `\n\n${items.join('\n')}\n\n`;
      }
      case 'BLOCKQUOTE': return '\n\n' + kids().trim().split('\n').map(l => '> ' + l).join('\n') + '\n\n';
      case 'TABLE': {
        const rows = [...el.querySelectorAll('tr')].map(tr =>
          [...tr.children].map(td => walk(td, ctx).replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim()));
        if (!rows.length) return '';
        const w = Math.max(...rows.map(r => r.length));
        for (const r of rows) while (r.length < w) r.push('');
        const line = r => '| ' + r.join(' | ') + ' |';
        return '\n\n' + [line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n') + '\n\n';
      }
      case 'DIV': case 'SECTION': case 'ARTICLE': case 'FIGURE': case 'DETAILS':
        return `\n${kids()}\n`;
      default: return kids();
    }
  }

  P.markdown = Object.freeze({ toMarkdown });
})();
