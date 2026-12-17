// Default-ON 7-category secret & PII redaction for preview, clipboard, exports, print, and stash.
const EMPTY_COUNTS = () => ({
  private_key: 0,
  api_key: 0,
  jwt: 0,
  bearer_token: 0,
  generic_secret: 0,
  email: 0,
  phone: 0
});

const RULES = [
  {
    category: 'private_key',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => '[REDACTED:PRIVATE_KEY]'
  },
  {
    category: 'api_key',
    pattern: /\b(?:sk-proj-[A-Za-z0-9_-]{12,}|sk-ant-[A-Za-z0-9_-]{12,}|sk-or-v1-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{12,})\b/g,
    replace: () => '[REDACTED:API_KEY]'
  },
  {
    category: 'jwt',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    replace: () => '[REDACTED:JWT]'
  },
  {
    category: 'bearer_token',
    pattern: /\b(Bearer)\s+[A-Za-z0-9._~+/-]{12,}=*/gi,
    replace: (_match, scheme) => `${scheme} [REDACTED:TOKEN]`
  },
  {
    category: 'generic_secret',
    pattern: /(['"]?)\b(api_?key|secret(?:_?key)?|password|passwd|access_?token|refresh_?token|client_?secret|auth_?token)\1(\s*[:=]\s*)(['"]?)([^\s'",;}\]]{8,})\4/gi,
    replace: (match, kq, key, sep, quote, value) => {
      if (value.startsWith('[REDACTED:')) return match;
      return `${kq}${key}${kq}${sep}${quote}[REDACTED:SECRET]${quote}`;
    }
  },
  {
    category: 'email',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replace: () => '[REDACTED:EMAIL]'
  },
  {
    category: 'phone',
    pattern: /(?<!\w)(?:\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)|\d{1,4})(?:[\s.-]?\d{2,5}){2,3}|\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{3}-\d{3}-\d{4}\b)(?!\w)/g,
    replace: () => '[REDACTED:PHONE]'
  }
];

export function stripUrlQuery(text) {
  let stripped = 0;
  const out = String(text ?? '').replace(/https?:\/\/[^\s<>"\')\]]+/gi, url => {
    const q = url.search(/[?#]/);
    if (q === -1) return url;
    stripped += 1;
    return url.slice(0, q);
  });
  return { text: out, stripped };
}

export function redactText(input, opts = {}) {
  const counts = EMPTY_COUNTS();
  let text = String(input ?? '');
  let totalCount = 0;

  for (const rule of RULES) {
    text = text.replace(rule.pattern, (...args) => {
      const fullMatch = args[0];
      const groups = args.slice(1, -2);
      const replacement = rule.replace(fullMatch, ...groups);
      if (replacement !== fullMatch) {
        counts[rule.category] += 1;
        totalCount += 1;
      }
      return replacement;
    });
  }
  if (opts.stripUrls) {
    const u = stripUrlQuery(text);
    text = u.text;
    if (u.stripped) { counts.generic_secret += u.stripped; totalCount += u.stripped; }
  }
  return { text, counts, totalCount };
}

export function redactChat(chat, enabled = true) {
  const counts = EMPTY_COUNTS();
  if (!chat || !enabled) {
    return {
      chat,
      redaction: { applied: false, counts, totalCount: 0 }
    };
  }

  let totalCount = 0;
  const addCounts = (part, total) => {
    for (const k of Object.keys(counts)) counts[k] += part[k];
    totalCount += total;
  };

  const titleRes = redactText(chat.title || '', { stripUrls: true });
  addCounts(titleRes.counts, titleRes.totalCount);

  const messages = (chat.messages || []).map(m => {
    const textRes = redactText(m.text || '', { stripUrls: true });
    addCounts(textRes.counts, textRes.totalCount);
    const media = (m.media || []).map(x => {
      const nameRes = redactText(x.name || '', { stripUrls: true });
      addCounts(nameRes.counts, nameRes.totalCount);
      return { ...x, name: nameRes.text };
    });
    return { ...m, text: textRes.text, media };
  });

  const warnings = (chat.warnings || []).map(w => {
    const wRes = redactText(w.message || '', { stripUrls: true });
    addCounts(wRes.counts, wRes.totalCount);
    return { ...w, message: wRes.text };
  });

  return {
    chat: { ...chat, title: titleRes.text, messages, warnings },
    redaction: { applied: true, counts, totalCount }
  };
}
