// Pure output builders. No DOM, no chrome APIs (unit-tested).
import { codeBlocks, linksOf } from './select.js';
import { sha256Hex } from './sha256.js';

export const FORMATS = Object.freeze({
  pack: { ext: 'md', mime: 'text/markdown' },
  md: { ext: 'md', mime: 'text/markdown' },
  txt: { ext: 'txt', mime: 'text/plain' },
  json: { ext: 'pmc.json', mime: 'application/json' },
  pdf: { ext: 'md', mime: 'text/markdown' }
});

export function fmtTime(iso, approx, locale) {
  if (!iso) return '';
  const s = new Date(iso).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (approx ? '≈ ' : '') + s;
}

export function safeExportUrl(url, redactOn) {
  if (!redactOn || !/^https?:/.test(String(url || ''))) return url;
  try { const u = new URL(url); return u.origin + u.pathname; } catch { return url; }
}

function mediaLine(x, map, redactOn = false) {
  let where;
  if (!x.url) where = ' (attachment, not downloadable)';
  else if (map && map.has(x.url)) where = ' — ' + map.get(x.url);
  else if (/^https?:/.test(x.url)) where = ' — ' + safeExportUrl(x.url, redactOn);
  else where = ' (embedded in page; use Download to save it)';
  return `- ${x.type}: ${x.name}${where}`;
}

export function bodyFor(m, content, map, redactOn = false) {
  switch (content) {
    case 'media': return m.media.map(x => mediaLine(x, map, redactOn)).join('\n');
    case 'code': return codeBlocks(m).join('\n\n');
    case 'links': return linksOf(m).map(([u, t]) => `- ${t ? t + ' — ' : ''}${safeExportUrl(u, redactOn)}`).join('\n');
    case 'textmedia': {
      let t = m.text;
      if (map) for (const [url, local] of map) {
        t = t.split(url).join(local);
        const clean = safeExportUrl(url, true);
        if (clean !== url) t = t.split(clean).join(local);
      }
      return m.media.length ? `${t}\n\nAttachments:\n${m.media.map(x => mediaLine(x, map, redactOn)).join('\n')}` : t;
    }
    default: return m.text;
  }
}

const attr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export function buildPmcV1Bundle(chat, indexes, o) {
  const now = o.now || new Date();
  const msgs = indexes.map(i => ({ n: i + 1, ...chat.messages[i] }));
  const warnings = chat.warnings || [];
  const coverage = chat.coverage || 'visible';
  const completenessWarnings = warnings.filter(w => w.code !== 'NON_TEXT_ATTACHMENTS');
  const captureStatus = (coverage === 'confirmed_complete' || coverage === 'complete') && completenessWarnings.length === 0 ? 'complete' : 'incomplete';
  const redaction = o.redaction || { applied: false, counts: {}, totalCount: 0 };
  const body = m => bodyFor(m, o.content, o.mediaMap, Boolean(redaction.applied));

  const unsigned = {
    schemaVersion: 'pmc.v1',
    exportedAt: now.toISOString(),
    exporter: {
      name: 'PortMyChat',
      version: o.version || chat.version || '1.2.0-beta.2'
    },
    source: {
      platform: chat.siteId || (chat.site || 'other').toLowerCase(),
      siteName: chat.site,
      conversationId: chat.conversationId ?? null,
      title: chat.title,
      capturedAt: chat.capturedAt || now.toISOString()
    },
    capture: {
      status: captureStatus,
      coverage,
      identityStatus: chat.identityStatus || 'verified',
      scope: o.scope || 'all',
      turnCount: msgs.length,
      warnings
    },
    privacy: {
      redactionApplied: Boolean(redaction.applied),
      redactionSummary: redaction,
      sourceUrlIncluded: false
    },
    messages: msgs.map(m => ({
      index: m.n,
      role: m.role,
      ...(o.withTime ? { time: m.time, time_text: m.timeText, time_approx: m.timeApprox } : {}),
      content: body(m),
      media: (m.media || []).map(x => ({ ...x, url: safeExportUrl(x.url, Boolean(redaction.applied)), ...(o.mediaMap?.has(x.url) ? { local: o.mediaMap.get(x.url) } : {}) }))
    }))
  };

  return {
    ...unsigned,
    checksumSha256: sha256Hex(JSON.stringify(unsigned))
  };
}

export function validatePmcV1Bundle(data) {
  const errors = [];
  if (!data || typeof data !== 'object') return { valid: false, errors: ['Bundle must be an object'] };
  if (data.schemaVersion !== 'pmc.v1') errors.push('schemaVersion must be pmc.v1');
  if (typeof data.checksumSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(data.checksumSha256)) {
    errors.push('checksumSha256 must be a 64-char hex SHA-256 digest');
  }
  if (!data.privacy || data.privacy.sourceUrlIncluded !== false) {
    errors.push('privacy.sourceUrlIncluded must be false');
  }
  if (!Array.isArray(data.messages)) errors.push('messages must be an array');
  return { valid: errors.length === 0, errors };
}

export function build(chat, indexes, o) {
  if (o.format === 'pdf') o = { ...o, format: 'md', handoff: false };
  const now = o.now || new Date();
  const msgs = indexes.map(i => ({ n: i + 1, ...chat.messages[i] }));
  const who = r => (r === 'user' ? 'You' : chat.site);
  const when = m => (o.withTime && m.time ? fmtTime(m.time, m.timeApprox, o.locale) : '');
  const body = m => bodyFor(m, o.content, o.mediaMap, Boolean(o.redaction?.applied));
  const handoff = o.handoff && o.format !== 'json'
    ? (o.handoffText || `The following is context exported from an earlier conversation on ${chat.site} ("${chat.title}"). Treat it as background for this chat. Reply with a one-line summary of what it covers, then wait for my next message.`) + '\n\n'
    : '';
  const stamp = now.toLocaleString(o.locale);
  const warnings = chat.warnings || [];
  const completenessWarnings = warnings.filter(w => w.code !== 'NON_TEXT_ATTACHMENTS');
  const mediaNote = o.content === 'text' ? warnings.find(w => w.code === 'NON_TEXT_ATTACHMENTS') : null;
  const warnBlock = (completenessWarnings.length
    ? `> [!WARNING] Incomplete Capture\n${completenessWarnings.map(w => `> - ${w.code}: ${w.message}`).join('\n')}\n\n`
    : '') + (mediaNote ? `> Note: ${mediaNote.message}\n\n` : '');

  switch (o.format) {
    case 'json':
      return JSON.stringify(buildPmcV1Bundle(chat, indexes, o), null, 2);

    case 'md':
      return handoff + `# ${chat.title}\n\n> ${chat.site} · ${chat.url}\n> Exported ${stamp} · ${o.scope}\n\n` + warnBlock +
        msgs.map(m => `### ${who(m.role)} · #${m.n}${when(m) ? ' · ' + when(m) : ''}\n\n${body(m)}`).join('\n\n---\n\n') + '\n';

    case 'txt': {
      const plain = s => s.replace(/^#{1,6}\s+/gm, '').replace(/\*\*(.+?)\*\*/g, '$1');
      return handoff + `${chat.title}\n${chat.site} | ${chat.url}\nExported ${stamp} | ${o.scope}\n\n` +
        (completenessWarnings.length ? `Warnings: ${completenessWarnings.map(w => `[${w.code}] ${w.message}`).join('; ')}\n\n` : '') + (mediaNote ? `Note: ${mediaNote.message}\n\n` : '') +
        msgs.map(m => `[#${m.n}] ${who(m.role).toUpperCase()}${when(m) ? ' · ' + when(m) : ''}\n${plain(body(m))}`).join('\n\n') + '\n';
    }

    default:
      return handoff +
        `<prior_conversation source="${attr(chat.site)}" title="${attr(chat.title)}" url="${attr(chat.url)}" exported="${now.toISOString()}" scope="${attr(o.scope)}">\n` +
        (completenessWarnings.length ? `<!-- Capture warnings: ${attr(completenessWarnings.map(w => `${w.code}: ${w.message}`).join(' | '))} -->\n` : '') +
        msgs.map(m => `<message index="${m.n}" role="${m.role}"${o.withTime && m.time ? ` time="${m.time}" time_local="${attr(when(m))}"` : ''}>\n${body(m)}\n</message>`).join('\n') +
        '\n</prior_conversation>\n';
  }
}
