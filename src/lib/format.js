// Pure output builders. No DOM, no chrome APIs (unit-tested).
import { codeBlocks, linksOf } from './select.js';

export const FORMATS = Object.freeze({
  pack: { ext: 'md', mime: 'text/markdown' },
  md: { ext: 'md', mime: 'text/markdown' },
  txt: { ext: 'txt', mime: 'text/plain' },
  json: { ext: 'json', mime: 'application/json' },
  pdf: { ext: 'md', mime: 'text/markdown' }   // PDF is rendered from Markdown by the print page
});

export function fmtTime(iso, approx, locale) {
  if (!iso) return '';
  const s = new Date(iso).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (approx ? '≈ ' : '') + s;
}

function mediaLine(x, map) {
  let where;
  if (!x.url) where = ' (attachment, not downloadable)';
  else if (map && map.has(x.url)) where = ' — ' + map.get(x.url);
  else if (/^https?:/.test(x.url)) where = ' — ' + x.url;
  else where = ' (embedded in page; use Download to save it)';
  return `- ${x.type}: ${x.name}${where}`;
}

/** Body of one message for the chosen content type. */
export function bodyFor(m, content, map) {
  switch (content) {
    case 'media': return m.media.map(x => mediaLine(x, map)).join('\n');
    case 'code': return codeBlocks(m).join('\n\n');
    case 'links': return linksOf(m).map(([u, t]) => `- ${t ? t + ' — ' : ''}${u}`).join('\n');
    case 'textmedia': {
      let t = m.text;
      if (map) for (const [url, local] of map) t = t.split(url).join(local);
      return m.media.length ? `${t}\n\nAttachments:\n${m.media.map(x => mediaLine(x, map)).join('\n')}` : t;
    }
    default: return m.text;
  }
}

const attr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * @param {{site:string,title:string,url:string,messages:object[]}} chat
 * @param {number[]} indexes
 * @param {{format:string,content:string,withTime:boolean,handoff:boolean,handoffText?:string,scope:string,mediaMap?:Map<string,string>,now?:Date,locale?:string}} o
 */
export function build(chat, indexes, o) {
  if (o.format === 'pdf') o = { ...o, format: 'md', handoff: false }; // a PDF is for people, not for pasting into an AI
  const now = o.now || new Date();
  const msgs = indexes.map(i => ({ n: i + 1, ...chat.messages[i] }));
  const who = r => (r === 'user' ? 'You' : chat.site);
  const when = m => (o.withTime && m.time ? fmtTime(m.time, m.timeApprox, o.locale) : '');
  const body = m => bodyFor(m, o.content, o.mediaMap);
  const handoff = o.handoff && o.format !== 'json'
    ? (o.handoffText || `The following is context exported from an earlier conversation on ${chat.site} ("${chat.title}"). Treat it as background for this chat. Reply with a one-line summary of what it covers, then wait for my next message.`) + '\n\n'
    : '';
  const stamp = now.toLocaleString(o.locale);

  switch (o.format) {
    case 'json':
      return JSON.stringify({
        source: chat.site, title: chat.title, url: chat.url, exported: now.toISOString(), scope: o.scope,
        messages: msgs.map(m => ({
          index: m.n, role: m.role,
          ...(o.withTime ? { time: m.time, time_text: m.timeText, time_approx: m.timeApprox } : {}),
          content: body(m),
          media: m.media.map(x => (o.mediaMap?.has(x.url) ? { ...x, local: o.mediaMap.get(x.url) } : x))
        }))
      }, null, 2);

    case 'md':
      return handoff + `# ${chat.title}\n\n> ${chat.site} · ${chat.url}\n> Exported ${stamp} · ${o.scope}\n\n` +
        msgs.map(m => `### ${who(m.role)} · #${m.n}${when(m) ? ' · ' + when(m) : ''}\n\n${body(m)}`).join('\n\n---\n\n') + '\n';

    case 'txt': {
      const plain = s => s.replace(/^#{1,6}\s+/gm, '').replace(/\*\*(.+?)\*\*/g, '$1');
      return handoff + `${chat.title}\n${chat.site} | ${chat.url}\nExported ${stamp} | ${o.scope}\n\n` +
        msgs.map(m => `[#${m.n}] ${who(m.role).toUpperCase()}${when(m) ? ' · ' + when(m) : ''}\n${plain(body(m))}`).join('\n\n') + '\n';
    }

    default: // context pack
      return handoff +
        `<prior_conversation source="${attr(chat.site)}" title="${attr(chat.title)}" url="${attr(chat.url)}" exported="${now.toISOString()}" scope="${attr(o.scope)}">\n` +
        msgs.map(m => `<message index="${m.n}" role="${m.role}"${o.withTime && m.time ? ` time="${m.time}" time_local="${attr(when(m))}"` : ''}>\n${body(m)}\n</message>`).join('\n') +
        '\n</prior_conversation>\n';
  }
}
