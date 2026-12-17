// Print view for "PDF": receives the export from the panel that opened it, renders it, opens Chrome's Save-as-PDF.
import { markdownToHtml } from '../lib/markdown.js';
import { esc } from '../lib/util.js';

const { MSG } = globalThis.PMC_PROTOCOL;
const job = new URLSearchParams(location.search).get('job');
const $ = s => document.querySelector(s);

function render(data) {
  const img = url => (data.images?.[url] ? data.images[url] : (/^(data:image\/|blob:)/i.test(url) ? url : ''));
  const parts = [`<header class="cover"><h1>${esc(data.title)}</h1>
    <div class="meta">${esc(data.site)}${data.url ? ' · ' + esc(data.url) : ''}${data.coverage ? ' · Coverage: ' + esc(data.coverage) : ''}</div>
    <div class="meta">Exported ${esc(data.exported)} · ${esc(data.scope)}</div></header>`];
  for (const m of data.messages) {
    const attachments = m.media.filter(x => !data.images?.[x.url] || (!m.text.includes(x.url) && !m.text.includes(x.url.split(/[?#]/)[0])));
    parts.push(`<section class="msg ${m.role === 'user' ? 'user' : 'assistant'}">
      <div class="who"><b>${esc(m.who)}</b><span>#${m.n}</span>${m.when ? `<span>${esc(m.when)}</span>` : ''}</div>
      ${markdownToHtml(m.text, img)}
      ${attachments.map(x => (x.type === 'image' && data.images?.[x.url]) ? `<img alt="${esc(x.name)}" src="${data.images[x.url]}">` : `<div class="attach">📎 ${esc(x.name)}</div>`).join('')}
    </section>`);
  }
  parts.push(`<footer>Exported with PortMyChat</footer>`);
  $('#doc').innerHTML = parts.join('\n');
  document.title = `${data.title} · ${data.site}`;
}

async function whenImagesLoaded() {
  await Promise.all([...document.images].map(i => (i.complete ? null : new Promise(r => { i.onload = i.onerror = r; }))));
}

(async () => {
  let data = null;
  try { data = await chrome.runtime.sendMessage({ type: MSG.PRINT_READY, job }); } catch { data = null; }
  if (!data || !data.messages) {
    $('#status').innerHTML = '<span class="error">This export is no longer available. Go back to the chat and choose PDF again.</span>';
    return;
  }
  render(data);
  await whenImagesLoaded();
  $('#status').textContent = `${data.messages.length} messages · in the print dialog, choose “Save as PDF”.`;
  const btn = $('#print');
  btn.disabled = false;
  btn.addEventListener('click', () => print());
  setTimeout(() => print(), 300);
})();
