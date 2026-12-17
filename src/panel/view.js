// Rendering only. Reads nothing from chrome APIs; receives plain data.
import { $, $$, esc, fmtK } from '../lib/util.js';
import { fmtTime } from '../lib/format.js';
import { codeBlocks } from '../lib/select.js';

const ICON_COPY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>';
const ICON_DELETE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>';
const CHAT_CARDS = ['#cardDetect', '#cardWhat', '#cardFormat'];

export function setOn(groupSel, value) {
  for (const b of $$(groupSel + ' [data-v]')) {
    const on = b.dataset.v === value;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
    b.setAttribute('role', 'radio');
  }
}

/** No chat to show: explain why; keep the stash usable. */
export function showEmpty(title, text) {
  $('#empty').hidden = false;
  $('#emptyTitle').textContent = title;
  $('#emptyText').textContent = text;
  for (const s of CHAT_CARDS) $(s).hidden = true;
  $('#actionbar').hidden = true;
}
/** Chat found, but nothing detected: keep detection tools visible. */
export function showDetectOnly(title, text) {
  showEmpty(title, text);
  $('#cardDetect').hidden = false;
}
export function showChat() {
  $('#empty').hidden = true;
  for (const s of CHAT_CARDS) $(s).hidden = false;
  $('#actionbar').hidden = false;
}

export function renderSite(name) {
  $('#siteChip').hidden = !name;
  $('#siteName').textContent = name || '';
}

export function renderDetection(chat, strategy) {
  const M = chat.messages;
  const users = M.filter(m => m.role === 'user').length;
  const media = M.reduce((a, m) => a + m.media.length, 0);
  const timed = M.filter(m => m.time).length;
  $('#count').textContent = M.length;
  const ai = chat.siteId === 'other' ? 'AI' : chat.site;
  $('#summary').textContent = `${users} you · ${M.length - users} ${ai} · ${media} media · ${timed ? `${timed} timestamped` : 'no timestamps'}`;
  const used = chat.strategies.find(s => s.id === chat.used);
  const chip = (id, label, extra = '', disabled = false, title = '') =>
    `<button class="filter-chip ${strategy === id ? 'on' : ''}" role="radio" aria-checked="${strategy === id}" data-s="${id}" ${disabled ? 'disabled' : ''} title="${esc(title)}">${label}${extra}</button>`;
  $('#methods').innerHTML =
    chip('auto', 'Auto' + (strategy === 'auto' && used ? ` · ${esc(used.label)}` : ''), '', false, 'Uses the method that finds the most messages') +
    chat.strategies.map(s => chip(s.id, esc(s.label), `<span class="badge">${s.count}</span>`, !s.count, s.hint)).join('');
  renderCoverage(chat.coverage || 'visible');
  $('#cacheNote').hidden = !chat.fromCache;
  if (chat.fromCache) $('#cacheText').textContent = `Showing the full capture from ${new Date(chat.cacheAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  $('#dateHint').textContent = timed ? 'Times marked ≈ come from the date divider above the message.' : 'This chat shows no timestamps.';
}

/** Full list render: only when the chat or the highlighted keywords change. */
export function renderList(messages, highlight) {
  const re = highlight.length ? new RegExp(highlight.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi') : null;
  const html = [];
  messages.forEach((m, i) => {
    let snip = m.text.replace(/[#*`>|]/g, '').replace(/\s+/g, ' ').trim() || m.media.map(x => x.name).join(', ');
    if (re) {
      re.lastIndex = 0;
      const hit = re.exec(snip);
      if (hit && hit.index > 40) snip = '…' + snip.slice(hit.index - 30);
    }
    snip = esc(snip.slice(0, 220));
    if (re) snip = snip.replace(re, x => `<mark>${x}</mark>`);
    const meta = [m.time ? fmtTime(m.time, m.timeApprox) : '', m.media.length ? `🖼 ${m.media.length}` : '', codeBlocks(m).length ? '‹/› code' : '']
      .filter(Boolean).join(' · ');
    html.push(`<label class="msg" data-i="${i}" role="listitem"><input type="checkbox" aria-label="Include message ${i + 1}">` +
      `<span class="avatar ${m.role}">${m.role === 'user' ? 'You' : 'AI'}</span>` +
      `<span><span class="meta"><span class="num" data-jump="${i}" title="Show this message in the chat">#${i + 1}</span>${meta ? ' · ' + esc(meta) : ''}</span><span class="snip">${snip}</span></span></label>`);
  });
  $('#list').innerHTML = html.join('');
}

/** Cheap update: tick/untick and dim rows to match the selection. */
export function updateList(selected) {
  for (const row of $('#list').children) {
    const on = selected.has(+row.dataset.i);
    row.classList.toggle('off', !on);
    row.firstElementChild.checked = on;
  }
}

export function setMode(mode) {
  const adv = mode === 'advanced';
  document.body.classList.toggle('simple', !adv);
  const cb = $('#advToggle');
  if (cb) {
    cb.checked = adv;
    cb.setAttribute('aria-checked', String(adv));
  }
}

export function setFormatLabels(format) {
  $('#download span').textContent = format === 'pdf' ? 'Save PDF' : 'Download';
  $('#copy span').textContent = format === 'pdf' ? 'Copy text' : 'Copy';
}

const COVERAGE_BADGE = {
  confirmed_complete: 'Confirmed complete',
  complete: 'Confirmed complete',
  top_reached_unconfirmed: 'Beginning reached (completeness unconfirmed)',
  partial: 'Partial capture',
  visible: 'Visible content only'
};

export function renderStats({ count, total, tokens, media, coverage }, warnAt, blocked = false) {
  $('#selInfo').textContent = `${count} of ${total} selected`;
  const countLabel = count !== total
    ? `${total} message${total === 1 ? '' : 's'} captured · ${count} selected`
    : `${total} message${total === 1 ? '' : 's'} captured`;
  const covLabel = coverage && COVERAGE_BADGE[coverage] ? ` · ${COVERAGE_BADGE[coverage]}` : '';
  $('#stats').innerHTML = `<b>${countLabel}</b> · ~${fmtK(tokens)} tokens${media ? ` · ${media} media` : ''}${covLabel}` +
    (tokens > warnAt ? '<br><span class="warn">Large: narrow it with Keywords or Range</span>' : '');
  for (const s of ['#copy', '#download', '#stashBtn']) $(s).disabled = blocked || !count;
}

export function renderIdentityBanner(blocked, reason = '') {
  const banner = $('#identityBanner');
  banner.hidden = !blocked;
  if (blocked) {
    $('#identityMsg').textContent = reason || 'Conversation changed or identity ambiguous. Click Rescan active chat before copying or exporting.';
    for (const s of ['#copy', '#download', '#stashBtn']) $(s).disabled = true;
  }
}

export function renderWarnings(warnings = []) {
  const box = $('#warningsBanner');
  if (!warnings.length) { box.hidden = true; box.textContent = ''; return; }
  box.hidden = false;
  box.innerHTML = warnings.map(w => `<div><b>${esc(w.code)}</b>: ${esc(w.message)}</div>`).join('');
}

export function renderRedaction(redaction, contentMode) {
  const badge = $('#redactBadge');
  if (badge) {
    badge.textContent = redaction?.applied ? `· ${redaction.totalCount} masked` : '· OFF (unmasked)';
  }
  const note = $('#mediaRedactNote');
  if (note) {
    note.hidden = !(contentMode === 'textmedia' || contentMode === 'media');
  }
}

export function renderStash(list, canInsert) {
  $('#stash').innerHTML = list.length ? list.map(s => `
    <div class="stash-item" data-id="${s.id}">
      <div class="t">${esc(s.title)}</div>
      <div class="s">${esc(s.site)} · ~${fmtK(s.tokens)} tokens · ${esc(s.scope)}</div>
      <div class="a">
        <button class="btn tonal sm" data-act="insert" ${canInsert ? '' : 'disabled'} title="Paste into this tab's chat box">Insert</button>
        <button class="icon-btn" data-act="copy" title="Copy" aria-label="Copy">${ICON_COPY}</button>
        <button class="icon-btn" data-act="del" title="Remove" aria-label="Remove">${ICON_DELETE}</button>
      </div>
    </div>`).join('') : '<div class="empty-sm">Nothing stashed yet. Use the bookmark button to save an export here.</div>';
}

export function showPanel(scope) { for (const p of $$('.panel')) p.hidden = p.dataset.panel !== scope; }

export function progress(on, pct) {
  const p = $('#progress'), bar = p.firstElementChild;
  p.hidden = !on;
  p.classList.toggle('det', pct != null);
  bar.style.width = pct != null ? pct + '%' : '';
}

export function loadButton(label) { $('#loadAll span').textContent = label; }

let snackTimer;
export function snack(msg, ms = 2800) {
  const el = $('#snackbar');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/** Show (info) or hide (null) the "keep going?" card during Load full chat. */
export function checkpoint(info) {
  const box = $('#checkpoint');
  box.hidden = !info;
  if (!info) return;
  const mins = Math.floor(info.seconds / 60), secs = String(info.seconds % 60).padStart(2, '0');
  $('#checkpointText').textContent = `Captured ${info.count} messages (~${fmtK(info.tokens)} tokens) in ${mins}:${secs}, about ${info.pct}% of the chat. Keep going?`;
  box.querySelector('[data-decide="continue"]').focus();
}

const COVERAGE = {
  confirmed_complete: 'Confirmed complete — captured from first to last message with no detected gaps.',
  complete: 'Confirmed complete — captured from first to last message with no detected gaps.',
  top_reached_unconfirmed: 'Beginning reached — completeness unconfirmed (virtualized, streaming, or collapsed content may affect count).',
  partial: 'Partial capture — stopped early, timed out, or detected missing turn indices.',
  visible: 'Visible content only — showing turns currently mounted on the page. Use Load full chat for long threads.'
};
export function renderCoverage(kind) {
  const el = $('#coverage');
  el.className = `coverage ${kind}`;
  el.textContent = COVERAGE[kind] || COVERAGE.visible;
}
